use super::blocking;
use crate::{error::AppError, hardware, monitor::SharedMonitor, settings, sys};
use std::collections::BTreeMap;
use tauri::{AppHandle, State};

/// Fournisseurs dont la clé API est gérée dans les paramètres.
const KEY_PROVIDERS: &[&str] = &["groq", "openrouter", "mistral", "deepseek", "xai"];

#[tauri::command]
pub async fn system_specs() -> Result<hardware::Specs, AppError> {
    blocking(hardware::specs).await?
}

#[tauri::command]
pub fn monitor_live(monitor: State<'_, SharedMonitor>, with_processes: bool) -> Result<crate::monitor::Live, AppError> {
    monitor.with(|m| Ok(m.sample(with_processes)))
}

#[tauri::command]
pub fn kill_process(monitor: State<'_, SharedMonitor>, pid: u32) -> Result<(), AppError> {
    monitor.with(|m| m.kill(pid))
}

#[tauri::command]
pub async fn is_elevated() -> Result<bool, AppError> {
    blocking(sys::is_elevated).await
}

#[tauri::command]
pub fn relaunch_as_admin(app: AppHandle) -> Result<(), AppError> {
    sys::relaunch_as_admin()?;
    app.exit(0);
    Ok(())
}

#[tauri::command]
pub fn get_settings() -> settings::Settings {
    settings::load()
}

#[tauri::command]
pub fn save_settings(settings: settings::Settings) -> Result<(), AppError> {
    settings::save(&settings)
}

#[tauri::command]
pub async fn secret_status() -> Result<BTreeMap<&'static str, bool>, AppError> {
    blocking(|| KEY_PROVIDERS.iter().map(|p| (*p, settings::secret(p).is_some())).collect()).await
}

#[tauri::command]
pub async fn set_secret(provider: String, value: String) -> Result<(), AppError> {
    if !KEY_PROVIDERS.contains(&provider.as_str()) {
        return Err(AppError::Invalid(format!("fournisseur inconnu : {provider}")));
    }
    blocking(move || settings::set_secret(&provider, &value)).await?
}
