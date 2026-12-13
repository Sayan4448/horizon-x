use serde::Serialize;
use std::{fmt, io};

/// Erreur renvoyée au frontend sous la forme `{ kind, message }`.
#[derive(Debug, Serialize)]
#[serde(tag = "kind", content = "message", rename_all = "camelCase")]
pub enum AppError {
    /// L'opération exige de relancer l'app en administrateur.
    NeedsAdmin(String),
    NotFound(String),
    Invalid(String),
    Io(String),
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NeedsAdmin(m) => write!(f, "droits administrateur requis : {m}"),
            Self::NotFound(m) => write!(f, "introuvable : {m}"),
            Self::Invalid(m) => write!(f, "requête invalide : {m}"),
            Self::Io(m) => write!(f, "erreur système : {m}"),
        }
    }
}

impl std::error::Error for AppError {}

impl From<io::Error> for AppError {
    fn from(e: io::Error) -> Self {
        match e.kind() {
            io::ErrorKind::PermissionDenied => Self::NeedsAdmin(e.to_string()),
            io::ErrorKind::NotFound => Self::NotFound(e.to_string()),
            _ => Self::Io(e.to_string()),
        }
    }
}
