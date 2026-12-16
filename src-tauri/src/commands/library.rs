use super::blocking;
use crate::{error::AppError, library_log, scanner, settings, sys, tweaks};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager};

/// Dossiers d'installation du dernier scan : seuls ceux-ci peuvent être ouverts ou mesurés.
static KNOWN_DIRS: OnceLock<Mutex<HashMap<String, PathBuf>>> = OnceLock::new();
/// Exe des jeux locaux du dernier scan : seuls ceux-ci peuvent être lancés directement.
static KNOWN_EXES: OnceLock<Mutex<HashMap<String, PathBuf>>> = OnceLock::new();

fn known_dir(game_id: &str) -> Result<PathBuf, AppError> {
    let map = KNOWN_DIRS.get_or_init(Default::default).lock().map_err(|e| AppError::Io(e.to_string()))?;
    map.get(game_id)
        .filter(|p| p.is_dir())
        .cloned()
        .ok_or_else(|| AppError::Invalid(format!("jeu inconnu ou dossier introuvable : {game_id}")))
}

/// Taille d'un dossier ; `None` si la mesure dépasse le budget de temps.
fn dir_size(root: &Path, deadline: Instant) -> Option<u64> {
    let mut total = 0u64;
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        for entry in std::fs::read_dir(&dir).ok()?.flatten() {
            if Instant::now() > deadline {
                return None;
            }
            let Ok(meta) = entry.metadata() else { continue };
            if meta.is_dir() {
                // Les liens symboliques ne sont pas suivis.
                if !entry.file_type().map(|t| t.is_symlink()).unwrap_or(true) {
                    stack.push(entry.path());
                }
            } else {
                total += meta.len();
            }
        }
    }
    Some(total)
}

/// Sites que l'app peut ouvrir dans le navigateur (liens générés par l'IA ou l'optimiseur).

#[tauri::command]
pub async fn scan_games(app: AppHandle) -> Result<Vec<scanner::Game>, AppError> {
    // Ouvre au protocole asset uniquement le cache d'images de Steam.
    for dir in scanner::art_dirs() {
        let _ = app.asset_protocol_scope().allow_directory(dir, true);
    }
    let games = blocking(scanner::scan_all).await?;
    if let Ok(mut map) = KNOWN_DIRS.get_or_init(Default::default).lock() {
        *map = games.iter().map(|g| (g.id.clone(), g.install_dir.clone())).collect();
    }
    if let Ok(mut map) = KNOWN_EXES.get_or_init(Default::default).lock() {
        *map = games
            .iter()
            .filter(|g| g.store == scanner::Store::Local)
            .map(|g| (g.id.clone(), PathBuf::from(&g.launch_uri)))
            .collect();
    }
    Ok(games)
}

/// Ouvre le dossier d'installation d'un jeu scanné (jamais un chemin fourni par le frontend).
#[tauri::command]
pub fn open_game_folder(game_id: String) -> Result<(), AppError> {
    let dir = known_dir(&game_id)?;
    sys::command("explorer.exe").arg(dir).spawn()?;
    Ok(())
}

/// Taille du dossier d'un jeu en octets, `None` si trop long à mesurer (> 4 s).
#[tauri::command]
pub async fn game_size(game_id: String) -> Result<Option<u64>, AppError> {
    let dir = known_dir(&game_id)?;
    blocking(move || dir_size(&dir, Instant::now() + Duration::from_secs(4))).await
}

/// Lance un jeu puis applique le mode Boost s'il est activé (le jeu démarre sans attendre le Boost).
/// Renvoie les étapes du Boost.
#[tauri::command]
pub async fn launch_game(game_id: String, launch_uri: String) -> Result<Vec<String>, AppError> {
    // Frontière de confiance : URI des stores connus, ou exe d'un jeu local trouvé par le scan.
    let local = KNOWN_EXES.get_or_init(Default::default).lock().ok().and_then(|m| m.get(&game_id).cloned());
    if local.is_none() && !scanner::LAUNCH_SCHEMES.iter().any(|s| launch_uri.starts_with(s)) {
        return Err(AppError::Invalid(format!("URI non autorisée : {launch_uri}")));
    }
    blocking(move || {
        let s = settings::load();
        library_log::record(&game_id);
        // explorer.exe et non `cmd /C start` : le `&` des URI Epic casserait la ligne de commande.
        match &local {
            Some(exe) => std::process::Command::new(exe).current_dir(exe.parent().unwrap_or(exe)).spawn()?,
            None => sys::command("explorer.exe").arg(&launch_uri).spawn()?,
        };
        Ok(if s.boost_on_launch { tweaks::boost::run(&s) } else { Vec::new() })
    })
    .await?
}

/// https seul, caractères d'URL ASCII sans virgule ni guillemet (explorer.exe lit `,` comme séparateur d'options).
fn safe_url(url: &str) -> bool {
    url.len() <= 2048
        && url.strip_prefix("https://").is_some_and(|rest| {
            rest.split(['/', '?', '#']).next().is_some_and(|host| !host.is_empty() && host.chars().all(|c| c.is_ascii_alphanumeric() || ".-:".contains(c)))
        })
        && url.chars().all(|c| c.is_ascii_alphanumeric() || "-._~:/?#[]@!$&'()*+;=%".contains(c))
}

#[cfg(test)]
#[test]
fn url_filter() {
    assert!(safe_url("https://www.amazon.fr/s?k=ssd&x=1"));
    for bad in ["http://a.com", "https://", "https://a.com/a,b", "https://a.com/\"x", "https://a.com/ a", "https://user@a.com", "file:///c:/x", "https://a.com/é"] {
        assert!(!safe_url(bad), "{bad}");
    }
}

#[tauri::command]
pub fn open_url(url: String) -> Result<(), AppError> {
    // Liens web cliqués par l'utilisateur (sources de l'IA) : https seul, sans espace ni guillemet.
    if !safe_url(&url) {
        return Err(AppError::Invalid(format!("lien non autorisé : {url}")));
    }
    sys::command("explorer.exe").arg(&url).spawn()?;
    Ok(())
}

/// Ajoute un exe choisi dans la boîte de dialogue ; `false` si annulé.
#[tauri::command]
pub async fn add_custom_game(app: AppHandle) -> Result<bool, AppError> {
    use tauri_plugin_dialog::DialogExt;
    let picked = blocking(move || {
        app.dialog().file().add_filter("Jeu", &["exe"]).blocking_pick_file().and_then(|p| p.into_path().ok())
    })
    .await?;
    let Some(exe) = picked else { return Ok(false) };
    let mut s = settings::load();
    let exe = exe.display().to_string();
    if !s.custom_games.contains(&exe) {
        s.custom_games.push(exe);
        settings::save(&s)?;
    }
    Ok(true)
}

/// Retire un jeu ajouté à la main (id `local:<chemin>`).
#[tauri::command]
pub fn remove_custom_game(game_id: String) -> Result<(), AppError> {
    let mut s = settings::load();
    s.custom_games.retain(|p| format!("local:{}", p.to_lowercase()) != game_id);
    settings::save(&s)
}
