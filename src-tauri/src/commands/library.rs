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
const ALLOWED_URLS: &[&str] = &["https://www.amazon.fr/", "https://modrinth.com/", "https://www.curseforge.com/", "https://nextdns.io/"];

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
    // Frontière de confiance : seules les URI des stores connus sont ouvertes.
    if !scanner::LAUNCH_SCHEMES.iter().any(|s| launch_uri.starts_with(s)) {
        return Err(AppError::Invalid(format!("URI non autorisée : {launch_uri}")));
    }
    blocking(move || {
        let s = settings::load();
        library_log::record(&game_id);
        // explorer.exe et non `cmd /C start` : le `&` des URI Epic casserait la ligne de commande.
        sys::command("explorer.exe").arg(&launch_uri).spawn()?;
        Ok(if s.boost_on_launch { tweaks::boost::run(&s) } else { Vec::new() })
    })
    .await?
}

#[tauri::command]
pub fn open_url(url: String) -> Result<(), AppError> {
    if !ALLOWED_URLS.iter().any(|p| url.starts_with(p)) {
        return Err(AppError::Invalid(format!("lien non autorisé : {url}")));
    }
    sys::command("explorer.exe").arg(&url).spawn()?;
    Ok(())
}
