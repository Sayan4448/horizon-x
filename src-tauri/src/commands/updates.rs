use super::blocking;
use crate::{error::AppError, sys, updates};
use std::path::PathBuf;
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

#[tauri::command]
pub async fn updates_list() -> Result<updates::UpgradeList, AppError> {
    blocking(updates::list).await?
}

/// Un paquet à la fois : le frontend enchaîne les appels pour suivre la progression.
#[tauri::command]
pub async fn updates_upgrade(id: String) -> Result<(), AppError> {
    blocking(move || updates::upgrade(&id)).await?
}

#[tauri::command]
pub fn updates_open_store() -> Result<(), AppError> {
    updates::open_store()
}

#[tauri::command]
pub async fn saves_scan() -> Result<updates::SavesScan, AppError> {
    blocking(updates::scan_saves).await
}

#[tauri::command]
pub async fn saves_export(path: PathBuf, game_name: String, dest: PathBuf) -> Result<PathBuf, AppError> {
    blocking(move || updates::export(&path, &game_name, &dest)).await?
}

/// Dialogue natif de choix de dossier ; `None` si l'utilisateur annule.
#[tauri::command]
pub async fn saves_pick_folder(app: AppHandle) -> Result<Option<PathBuf>, AppError> {
    blocking(move || app.dialog().file().blocking_pick_folder().and_then(|p| p.into_path().ok())).await
}

#[tauri::command]
pub fn saves_open_folder(path: PathBuf) -> Result<(), AppError> {
    // Dossier absolu existant uniquement : explorer.exe n'ouvre alors qu'une fenêtre.
    if !path.is_absolute() || !path.is_dir() {
        return Err(AppError::NotFound(path.display().to_string()));
    }
    sys::command("explorer.exe").arg(&path).spawn()?;
    Ok(())
}
