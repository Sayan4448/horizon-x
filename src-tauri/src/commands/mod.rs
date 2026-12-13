//! Commandes Tauri : couche fine entre le frontend et les modules métier.
//! Tout travail bloquant (disque, registre, processus, réseau) passe hors du thread de l'UI.

pub mod ai;
pub mod library;
pub mod minecraft;
pub mod optimizer;
pub mod system;

use crate::error::AppError;

pub async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Result<T, AppError> {
    tokio::task::spawn_blocking(f).await.map_err(|e| AppError::Io(e.to_string()))
}
