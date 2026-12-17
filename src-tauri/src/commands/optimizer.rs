use super::blocking;
use crate::{
    error::AppError,
    settings,
    tweaks::{self, actions, boost, browser, dns, netdiag, wifi},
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

#[tauri::command]
pub async fn net_adapter() -> Result<Option<netdiag::Adapter>, AppError> {
    blocking(netdiag::adapter).await?
}

/// Un aller-retour vers la passerelle (graphique temps réel de l'onglet Réseau).
#[tauri::command]
pub async fn net_ping(ip: String, port: u16) -> Result<Option<f64>, AppError> {
    let addr = netdiag::parse_addr(&ip, port)?;
    blocking(move || netdiag::ping(addr)).await
}

#[tauri::command]
pub async fn net_diagnose(gateway: Option<String>, port: Option<u16>) -> Result<netdiag::Diagnosis, AppError> {
    let gateway = match (gateway, port) {
        (Some(ip), Some(port)) => Some(netdiag::parse_addr(&ip, port)?),
        _ => None,
    };
    blocking(move || netdiag::diagnose(gateway)).await
}

#[tauri::command]
pub async fn net_bufferbloat() -> Result<netdiag::Bufferbloat, AppError> {
    blocking(netdiag::bufferbloat).await?
}

#[tauri::command]
pub async fn wifi_boost() -> Result<String, AppError> {
    blocking(wifi::boost_wifi).await?
}

#[tauri::command]
pub async fn browser_list() -> Result<Vec<browser::BrowserInfo>, AppError> {
    blocking(browser::list).await
}

#[tauri::command]
pub async fn browser_set_policy(id: String, setting: String, enabled: bool) -> Result<browser::BrowserInfo, AppError> {
    blocking(move || browser::set_policy(&id, &setting, enabled)).await?
}

#[tauri::command]
pub async fn browser_optimize_safe(id: String) -> Result<browser::BrowserInfo, AppError> {
    blocking(move || browser::optimize_safe(&id)).await?
}

#[tauri::command]
pub async fn browser_trim_ram(id: String) -> Result<browser::TrimResult, AppError> {
    blocking(move || browser::trim_ram(&id)).await?
}

#[tauri::command]
pub async fn browser_clean_cache(id: String) -> Result<browser::BrowserCleanResult, AppError> {
    blocking(move || browser::clean_cache(&id)).await?
}
