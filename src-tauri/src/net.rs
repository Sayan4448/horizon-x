//! Client HTTP partagé (fournisseurs IA, Ollama…).

use std::time::Duration;

pub fn agent(timeout_secs: u64) -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(timeout_secs)))
        // Les erreurs HTTP (401, 429…) sont lues comme réponses pour remonter le message du serveur.
        .http_status_as_error(false)
        .build()
        .new_agent()
}
