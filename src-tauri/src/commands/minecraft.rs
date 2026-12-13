use super::blocking;
use crate::{
    error::AppError,
    minecraft::{self, create, optimize},
    settings, tweaks,
};

#[tauri::command]
pub async fn mc_launchers() -> Result<Vec<minecraft::LauncherInfo>, AppError> {
    blocking(minecraft::launchers).await
}

#[tauri::command]
pub async fn mc_instances() -> Result<Vec<minecraft::Instance>, AppError> {
    blocking(minecraft::instances).await
}

#[tauri::command]
pub async fn mc_launch(id: String) -> Result<Vec<String>, AppError> {
    blocking(move || {
        let s = settings::load();
        let steps = if s.boost_on_launch { tweaks::boost::run(&s) } else { Vec::new() };
        minecraft::launch(&id)?;
        Ok(steps)
    })
    .await?
}

#[tauri::command]
pub async fn mc_open_launcher(id: String) -> Result<(), AppError> {
    blocking(move || minecraft::open_launcher(&id)).await?
}

#[tauri::command]
pub async fn mc_open_folder(id: String) -> Result<(), AppError> {
    blocking(move || minecraft::open_folder(&id)).await?
}

#[tauri::command]
pub async fn mc_versions() -> Result<Vec<create::McVersion>, AppError> {
    blocking(create::minecraft_versions).await?
}

#[tauri::command]
pub async fn mc_create(launcher: String, name: String, version: String, loader: String) -> Result<String, AppError> {
    blocking(move || create::create(&launcher, &name, &version, &loader)).await?
}

#[tauri::command]
pub async fn mc_analyze(id: String) -> Result<optimize::Report, AppError> {
    blocking(move || optimize::analyze(&minecraft::find(&id)?)).await?
}

#[tauri::command]
pub async fn mc_apply(id: String, request: optimize::ApplyRequest) -> Result<Vec<String>, AppError> {
    blocking(move || optimize::apply(&minecraft::find(&id)?, &request)).await?
}
