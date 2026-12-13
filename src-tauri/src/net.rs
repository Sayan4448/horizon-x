//! Client HTTP partagé (méta Prism, fournisseurs IA, Ollama…).

use crate::error::AppError;
use std::time::Duration;

pub fn agent(timeout_secs: u64) -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(timeout_secs)))
        // Les erreurs HTTP (401, 429…) sont lues comme réponses pour remonter le message du serveur.
        .http_status_as_error(false)
        .build()
        .new_agent()
}

pub fn get_json<T: serde::de::DeserializeOwned>(url: &str) -> Result<T, AppError> {
    let mut resp = agent(15).get(url).call().map_err(|e| AppError::Io(format!("{url} : {e}")))?;
    if !resp.status().is_success() {
        return Err(AppError::Io(format!("{url} : HTTP {}", resp.status())));
    }
    resp.body_mut().read_json().map_err(|e| AppError::Io(format!("{url} : {e}")))
}
