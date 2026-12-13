use super::blocking;
use crate::{
    error::AppError,
    settings,
    tweaks::{self, actions, boost, dns},
};

#[tauri::command]
pub async fn list_tweaks() -> Result<Vec<tweaks::TweakState>, AppError> {
    blocking(tweaks::list).await
}

#[tauri::command]
pub async fn set_tweak(id: String, enabled: bool) -> Result<tweaks::TweakState, AppError> {
    blocking(move || tweaks::set(&id, enabled)).await?
}

#[tauri::command]
pub async fn list_actions() -> Result<Vec<actions::ActionInfo>, AppError> {
    blocking(actions::list).await
}

#[tauri::command]
pub async fn run_action(id: String) -> Result<actions::ActionResult, AppError> {
    blocking(move || actions::run(&id)).await?
}

#[tauri::command]
pub fn dns_providers() -> Vec<dns::DnsProvider> {
    dns::PROVIDERS.to_vec()
}

#[tauri::command]
pub async fn dns_status() -> Result<dns::DnsStatus, AppError> {
    blocking(dns::status).await?
}

#[tauri::command]
pub async fn dns_set(id: String) -> Result<dns::DnsStatus, AppError> {
    blocking(move || dns::set(&id)).await?
}

#[tauri::command]
pub async fn dns_latencies() -> Result<Vec<(&'static str, Option<u32>)>, AppError> {
    blocking(dns::latencies).await
}

#[tauri::command]
pub async fn run_boost() -> Result<Vec<String>, AppError> {
    blocking(|| boost::run(&settings::load())).await
}
