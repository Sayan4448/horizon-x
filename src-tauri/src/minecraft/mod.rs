//! Instances Minecraft des launchers installés : détection, lancement, création (Prism/MultiMC)
//! et optimisation par instance.

pub mod create;
mod launchers;
pub mod optimize;

use crate::{error::AppError, sys};
use serde::Serialize;
use std::path::PathBuf;

pub use launchers::LAUNCHERS;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherInfo {
    pub id: &'static str,
    pub name: &'static str,
    pub installed: bool,
    /// Dossier de données utilisé (détecté ou personnalisé).
    pub data_dir: Option<PathBuf>,
    pub exe: Option<PathBuf>,
    /// Peut créer une instance (format Prism/MultiMC).
    pub can_create: bool,
    /// Peut lancer directement une instance précise.
    pub can_launch_instance: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Instance {
    /// `<launcher>::<dossier>`.
    pub id: String,
    pub launcher: &'static str,
    /// Nom du dossier (ce qu'attendent les options `--launch` de Prism/ATLauncher).
    pub folder: String,
    pub name: String,
    pub mc_version: Option<String>,
    /// Ex. `Fabric 0.16.9`, `NeoForge 21.1.65`, `Vanilla`.
    pub loader: Option<String>,
    /// Dossier du jeu (options.txt, logs, saves…).
    pub game_dir: PathBuf,
    pub mods_dir: PathBuf,
    pub mods_count: usize,
    pub last_played: Option<u64>,
}

pub fn launchers() -> Vec<LauncherInfo> {
    LAUNCHERS.iter().map(|l| l.info()).collect()
}

pub fn instances() -> Vec<Instance> {
    let mut all: Vec<Instance> = LAUNCHERS.iter().flat_map(|l| l.instances()).collect();
    all.sort_by(|a, b| b.last_played.cmp(&a.last_played).then_with(|| a.name.cmp(&b.name)));
    all
}

pub fn find(id: &str) -> Result<Instance, AppError> {
    let launcher = id.split("::").next().unwrap_or_default();
    LAUNCHERS
        .iter()
        .filter(|l| l.id == launcher)
        .flat_map(|l| l.instances())
        .find(|i| i.id == id)
        .ok_or_else(|| AppError::NotFound(format!("instance « {id} »")))
}

fn launcher(id: &str) -> Result<&'static launchers::Launcher, AppError> {
    LAUNCHERS.iter().find(|l| l.id == id).ok_or_else(|| AppError::NotFound(format!("launcher « {id} »")))
}

/// Ouvre le launcher (sans instance précise).
pub fn open_launcher(id: &str) -> Result<(), AppError> {
    launcher(id)?.open(None)
}

/// Lance l'instance si le launcher le permet, sinon ouvre le launcher.
pub fn launch(instance_id: &str) -> Result<(), AppError> {
    let inst = find(instance_id)?;
    crate::library_log::record(&inst.id);
    launcher(inst.launcher)?.open(Some(&inst))
}

pub fn open_folder(instance_id: &str) -> Result<(), AppError> {
    let inst = find(instance_id)?;
    sys::command("explorer.exe").arg(&inst.game_dir).spawn()?;
    Ok(())
}

/// Nombre de `.jar` dans un dossier de mods (les `.disabled` ne comptent pas).
fn count_mods(dir: &std::path::Path) -> usize {
    std::fs::read_dir(dir)
        .map(|e| {
            e.flatten()
                .filter(|e| e.path().extension().is_some_and(|x| x.eq_ignore_ascii_case("jar")))
                .count()
        })
        .unwrap_or(0)
}

/// Résumé texte d'une instance pour l'assistant IA (@Instance).
pub fn context_summary(id: &str) -> Option<String> {
    let inst = find(id).ok()?;
    let report = optimize::analyze(&inst).ok()?;
    let mods: Vec<&str> = report.mods.iter().take(120).map(|m| m.file.as_str()).collect();
    Some(format!(
        "Instance Minecraft « {} » ({}), version {}, chargeur {}.\nDossier : {}\n{} mods : {}\nMods de performance présents : {}\nManquants conseillés : {}\nRéglages options.txt : {}\nMémoire : {}\nProblèmes détectés : {}\n",
        inst.name,
        inst.launcher,
        inst.mc_version.as_deref().unwrap_or("?"),
        inst.loader.as_deref().unwrap_or("?"),
        inst.game_dir.display(),
        report.mods.len(),
        mods.join(", "),
        report.perf_present.join(", "),
        report.perf_missing.iter().map(|m| m.name).collect::<Vec<_>>().join(", "),
        report.options.iter().map(|o| format!("{}={}", o.key, o.current.as_deref().unwrap_or("—"))).collect::<Vec<_>>().join(", "),
        report.memory_mb.map_or("inconnue".into(), |m| format!("{m} Mo")),
        if report.issues.is_empty() { "aucun".into() } else { report.issues.join(" ; ") },
    ))
}
