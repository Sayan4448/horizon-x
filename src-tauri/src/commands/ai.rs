use super::blocking;
use crate::{
    ai::{self, context, skills},
    error::AppError,
};

#[tauri::command]
pub async fn ai_providers() -> Result<Vec<ai::ProviderInfo>, AppError> {
    blocking(ai::providers).await
}

#[tauri::command]
pub async fn ai_models(provider: String) -> Result<Vec<String>, AppError> {
    blocking(move || ai::models(&provider)).await?
}

#[tauri::command]
pub fn ai_skills() -> Vec<skills::Skill> {
    skills::all()
}

#[tauri::command]
pub async fn ai_ask(request: ai::AskRequest) -> Result<String, AppError> {
    blocking(move || ai::ask(request)).await?
}

#[tauri::command]
pub async fn ai_write_file(path: String, content: String) -> Result<String, AppError> {
    blocking(move || context::write_file(&path, &content)).await?
}
