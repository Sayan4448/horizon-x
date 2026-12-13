use super::blocking;
use crate::{error::AppError, library_log, scanner, settings, sys, tweaks};
use tauri::{AppHandle, Manager};

/// Sites que l'app peut ouvrir dans le navigateur (liens générés par l'IA ou l'optimiseur).
const ALLOWED_URLS: &[&str] = &["https://www.amazon.fr/", "https://modrinth.com/", "https://www.curseforge.com/", "https://nextdns.io/"];

#[tauri::command]
pub async fn scan_games(app: AppHandle) -> Result<Vec<scanner::Game>, AppError> {
    // Ouvre au protocole asset uniquement le cache d'images de Steam.
    for dir in scanner::art_dirs() {
        let _ = app.asset_protocol_scope().allow_directory(dir, true);
    }
    blocking(scanner::scan_all).await
}

/// Lance un jeu ; applique d'abord le mode Boost s'il est activé. Renvoie les étapes du Boost.
#[tauri::command]
pub async fn launch_game(game_id: String, launch_uri: String) -> Result<Vec<String>, AppError> {
    // Frontière de confiance : seules les URI des stores connus sont ouvertes.
    if !scanner::LAUNCH_SCHEMES.iter().any(|s| launch_uri.starts_with(s)) {
        return Err(AppError::Invalid(format!("URI non autorisée : {launch_uri}")));
    }
    blocking(move || {
        let s = settings::load();
        let steps = if s.boost_on_launch { tweaks::boost::run(&s) } else { Vec::new() };
        library_log::record(&game_id);
        // explorer.exe et non `cmd /C start` : le `&` des URI Epic casserait la ligne de commande.
        sys::command("explorer.exe").arg(&launch_uri).spawn()?;
        Ok(steps)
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
