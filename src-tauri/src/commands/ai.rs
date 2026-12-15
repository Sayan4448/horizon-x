use super::blocking;
use crate::{
    ai::{self, context, setup, skills},
    error::AppError,
    gametune, modpack,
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

#[tauri::command]
pub async fn tune_parse(game_id: String, text: String) -> Result<gametune::Plan, AppError> {
    blocking(move || gametune::parse(&game_id, &text)).await?
}

#[tauri::command]
pub async fn tune_apply(game_id: String, changes: Vec<gametune::Change>) -> Result<Vec<gametune::Outcome>, AppError> {
    blocking(move || gametune::apply(&game_id, changes)).await?
}

#[tauri::command]
pub fn tune_can_undo() -> bool {
    gametune::can_undo()
}

#[tauri::command]
pub async fn tune_undo() -> Result<Vec<String>, AppError> {
    blocking(gametune::undo).await?
}

#[tauri::command]
pub async fn ai_install_plan(provider: String) -> Result<Option<setup::InstallPlan>, AppError> {
    blocking(move || setup::install_plan(&provider)).await
}

#[tauri::command]
pub async fn ai_install(provider: String) -> Result<setup::InstallResult, AppError> {
    blocking(move || setup::install(&provider)).await?
}

#[tauri::command]
pub async fn ai_cli_status(provider: String) -> Result<setup::CliStatus, AppError> {
    blocking(move || setup::cli_status(&provider)).await?
}

#[tauri::command]
pub async fn ai_login(provider: String) -> Result<(), AppError> {
    blocking(move || setup::login(&provider)).await?
}

#[tauri::command]
pub async fn ai_open_key_page(provider: String) -> Result<(), AppError> {
    blocking(move || setup::open_key_page(&provider)).await?
}

#[tauri::command]
pub async fn ai_test(provider: String) -> Result<setup::TestResult, AppError> {
    blocking(move || setup::test(&provider)).await?
}

#[tauri::command]
pub async fn ai_recommended_models(provider: String, vision: bool) -> Result<Vec<setup::Recommended>, AppError> {
    blocking(move || setup::recommended(&provider, vision)).await?
}

#[tauri::command]
pub async fn ai_pull_suggestion() -> Result<&'static str, AppError> {
    blocking(setup::pull_suggestion).await
}

#[tauri::command]
pub async fn ai_pull(model: String, on_progress: tauri::ipc::Channel<setup::PullProgress>) -> Result<(), AppError> {
    blocking(move || setup::pull(&model, |p| {
        let _ = on_progress.send(p);
    }))
    .await?
}

#[tauri::command]
pub fn modpack_parse(text: String) -> Result<modpack::Proposal, AppError> {
    modpack::parse(&text)
}

#[tauri::command]
pub async fn modpack_resolve(mc_version: String, loader: String, mods: Vec<modpack::ProposedMod>) -> Result<modpack::Plan, AppError> {
    blocking(move || modpack::resolve(&mc_version, &loader, &mods)).await?
}

#[tauri::command]
pub fn modpack_check(plan: modpack::Plan) -> Vec<String> {
    modpack::check(&plan)
}

#[tauri::command]
pub async fn modpack_install(
    plan: modpack::Plan,
    folder: std::path::PathBuf,
    on_progress: tauri::ipc::Channel<modpack::Progress>,
) -> Result<modpack::InstallReport, AppError> {
    blocking(move || {
        modpack::install(&plan, &folder, |p| {
            let _ = on_progress.send(p);
        })
    })
    .await?
}
