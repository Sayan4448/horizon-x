//! Actions ponctuelles : nettoyage, purge DNS, point de restauration.

use crate::{error::AppError, sys};
use serde::Serialize;
use std::{
    env, fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionInfo {
    pub id: &'static str,
    pub label: &'static str,
    pub description: &'static str,
    /// Explication détaillée de ce qui sera supprimé/modifié avant confirmation.
    pub details: &'static str,
    /// Ce qui reste intact (sessions, mots de passe, jeux…).
    pub preserves: &'static str,
    /// Avertissement éventuel avant d'exécuter.
    pub warning: Option<&'static str>,
    /// `cleanup`, `network` ou `system`.
    pub category: &'static str,
    pub needs_admin: bool,
    /// Espace récupérable, pour les nettoyages.
    pub size_bytes: Option<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionResult {
    pub message: String,
    pub freed_bytes: Option<u64>,
}

fn temp_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = env::var_os("TEMP").map(PathBuf::from).into_iter().collect();
    if let Some(root) = env::var_os("SystemRoot") {
        dirs.push(PathBuf::from(root).join("Temp"));
    }
    dirs
}

fn shader_dirs() -> Vec<PathBuf> {
    let Some(local) = env::var_os("LOCALAPPDATA").map(PathBuf::from) else {
        return Vec::new();
    };
    [
        r"D3DSCache",
        r"NVIDIA\DXCache",
        r"NVIDIA\GLCache",
        r"AMD\DxCache",
        r"AMD\DxcCache",
        r"AMD\VkCache",
        r"AMD\GLCache",
        r"Intel\ShaderCache",
    ]
    .iter()
    .map(|p| local.join(p))
    .filter(|p| p.is_dir())
    .collect()
}

/// Vidages mémoire de crash et rapports d'erreurs Windows (WER).
fn log_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(local) = env::var_os("LOCALAPPDATA").map(PathBuf::from) {
        dirs.push(local.join("CrashDumps"));
        dirs.push(local.join(r"Microsoft\Windows\WER\ReportArchive"));
    }
    if let Some(pd) = env::var_os("PROGRAMDATA").map(PathBuf::from) {
        dirs.push(pd.join(r"Microsoft\Windows\WER\ReportArchive"));
        dirs.push(pd.join(r"Microsoft\Windows\WER\ReportQueue"));
    }
    dirs.into_iter().filter(|d| d.is_dir()).collect()
}

fn wu_cache_dirs() -> Vec<PathBuf> {
    let Some(root) = env::var_os("SystemRoot").map(PathBuf::from) else {
        return Vec::new();
    };
    let p = root.join(r"SoftwareDistribution\Download");
    p.is_dir().then_some(p).into_iter().collect()
}

pub fn list() -> Vec<ActionInfo> {
    let size = |dirs: Vec<PathBuf>| Some(dirs.iter().map(|d| dir_size(d)).sum());
    vec![
        ActionInfo {
            id: "clean_temp",
            label: "Fichiers temporaires",
            description: "Vide %TEMP% et C:\\Windows\\Temp. Les fichiers en cours d'utilisation sont ignorés.",
            details: "Supprime les fichiers temporaires dans %TEMP% et C:\\Windows\\Temp (restes d'installateurs, caches temporaires d'applications).",
            preserves: "Vos cookies de navigateurs (Brave, Chrome, Edge…), mots de passe, jeux et documents personnels ne sont pas touchés.",
            warning: Some("Attention : certaines applications ouvertes stockent des jetons de session temporaires ou téléchargements en cours dans %TEMP% — elles peuvent vous demander de vous reconnecter. Fermez vos logiciels importants avant de nettoyer."),
            category: "cleanup",
            needs_admin: false,
            size_bytes: size(temp_dirs()),
        },
        ActionInfo {
            id: "clean_browser_cache",
            label: "Cache des navigateurs",
            description: "Vide uniquement le cache média/GPU de Brave, Chrome, Edge, Opera, Vivaldi et Firefox.",
            details: "Supprime uniquement les dossiers Cache, Code Cache, GPUCache et DawnCache de vos navigateurs.",
            preserves: "100 % préservés : vos comptes connectés (cookies), mots de passe enregistrés, favoris, historique, extensions et onglets ouverts.",
            warning: None,
            category: "cleanup",
            needs_admin: false,
            size_bytes: size(super::browser::all_cache_dirs()),
        },
        ActionInfo {
            id: "clean_shader",
            label: "Cache shader GPU",
            description: "DirectX, NVIDIA, AMD, Intel. À faire après une mise à jour pilote ; les jeux recompilent leurs shaders au lancement.",
            details: "Vide les caches de shaders compilés (D3DSCache, NVIDIA DXCache/GLCache, AMD DxCache/VkCache, Intel ShaderCache).",
            preserves: "Tous vos jeux, sauvegardes, comptes et réglages restent intacts.",
            warning: Some("Au prochain lancement de vos jeux, la recompilation des shaders peut prendre quelques secondes ou causer de brèves saccades."),
            category: "cleanup",
            needs_admin: false,
            size_bytes: size(shader_dirs()),
        },
        ActionInfo {
            id: "clean_logs",
            label: "Journaux et vidages de crash",
            description: "Rapports d'erreurs Windows (WER) et fichiers CrashDumps des applications.",
            details: "Supprime les rapports d'erreurs Windows (WER) et les fichiers .dmp générés lors d'anciens plantages.",
            preserves: "Système, sessions, applications et jeux intacts.",
            warning: None,
            category: "cleanup",
            needs_admin: false,
            size_bytes: size(log_dirs()),
        },
        ActionInfo {
            id: "clean_wu_cache",
            label: "Cache Windows Update",
            description: "Anciens paquets d'installation Windows Update déjà appliqués (SoftwareDistribution\\Download).",
            details: "Vide C:\\Windows\\SoftwareDistribution\\Download pour récupérer souvent plusieurs Go.",
            preserves: "Toutes les mises à jour déjà installées et vos fichiers personnels.",
            warning: Some("Les mises à jour Windows en attente (non installées) devront être retéléchargées si besoin."),
            category: "cleanup",
            needs_admin: true,
            size_bytes: size(wu_cache_dirs()),
        },
        ActionInfo {
            id: "clean_recycle_bin",
            label: "Vider la Corbeille",
            description: "Supprime définitivement les fichiers placés dans la Corbeille Windows.",
            details: "Vide la Corbeille de tous les lecteurs Windows.",
            preserves: "Tous les dossiers normaux, logiciels et sessions.",
            warning: Some("Suppression définitive : les fichiers actuellement dans la Corbeille ne pourront plus être restaurés."),
            category: "cleanup",
            needs_admin: false,
            size_bytes: None,
        },
        ActionInfo {
            id: "flush_dns",
            label: "Purger le cache DNS",
            description: "Corrige les connexions vers des serveurs de jeu qui ont changé d'adresse.",
            details: "Exécute ipconfig /flushdns pour renouveler la résolution des noms de domaine.",
            preserves: "Aucune coupure de connexion ni perte de session.",
            warning: None,
            category: "network",
            needs_admin: false,
            size_bytes: None,
        },
        ActionInfo {
            id: "restore_point",
            label: "Point de restauration",
            description: "Crée un point de restauration Windows. Créé aussi automatiquement avant le premier réglage système de la session.",
            details: "Enregistre un instantané système Windows avant toute modification.",
            preserves: "Aucun fichier supprimé.",
            warning: None,
            category: "system",
            needs_admin: true,
            size_bytes: None,
        },
    ]
}

pub fn run(id: &str) -> Result<ActionResult, AppError> {
    match id {
        "clean_temp" => Ok(clean(temp_dirs())),
        "clean_browser_cache" => Ok(clean(super::browser::all_cache_dirs())),
        "clean_shader" => Ok(clean(shader_dirs())),
        "clean_logs" => Ok(clean(log_dirs())),
        "clean_wu_cache" => {
            if !sys::is_elevated() {
                return Err(AppError::NeedsAdmin("nettoyage du cache Windows Update".into()));
            }
            Ok(clean(wu_cache_dirs()))
        }
        "clean_recycle_bin" => {
            sys::run("powershell", &["-NoProfile", "-Command", "Clear-RecycleBin -Force -ErrorAction SilentlyContinue"])?;
            Ok(ActionResult { message: "Corbeille vidée".into(), freed_bytes: None })
        }
        "flush_dns" => {
            sys::run("ipconfig", &["/flushdns"])?;
            Ok(ActionResult { message: "Cache DNS purgé".into(), freed_bytes: None })
        }
        "restore_point" => {
            create_restore_point()?;
            Ok(ActionResult { message: "Point de restauration créé".into(), freed_bytes: None })
        }
        _ => Err(AppError::NotFound(format!("action « {id} »"))),
    }
}

/// Vide le contenu des dossiers (pas les dossiers eux-mêmes). Les éléments verrouillés restent.
fn clean(dirs: Vec<PathBuf>) -> ActionResult {
    let before: u64 = dirs.iter().map(|d| dir_size(d)).sum();
    for dir in &dirs {
        let Ok(entries) = fs::read_dir(dir) else { continue };
        for entry in entries.flatten() {
            let path = entry.path();
            // symlink_metadata : un lien est supprimé lui-même, sa cible jamais.
            let _ = match entry.path().symlink_metadata() {
                Ok(m) if m.is_dir() => fs::remove_dir_all(&path),
                _ => fs::remove_file(&path),
            };
        }
    }
    let freed = before.saturating_sub(dirs.iter().map(|d| dir_size(d)).sum());
    ActionResult { message: format!("{} libérés", human(freed)), freed_bytes: Some(freed) }
}

fn dir_size(path: &Path) -> u64 {
    let Ok(entries) = fs::read_dir(path) else { return 0 };
    entries
        .flatten()
        .map(|e| match e.path().symlink_metadata() {
            Ok(m) if m.is_dir() => dir_size(&e.path()),
            Ok(m) => m.len(),
            Err(_) => 0,
        })
        .sum()
}

fn human(bytes: u64) -> String {
    match bytes {
        b if b >= 1 << 30 => format!("{:.1} Go", b as f64 / (1u64 << 30) as f64),
        b if b >= 1 << 20 => format!("{:.0} Mo", b as f64 / (1u64 << 20) as f64),
        b => format!("{} Ko", b / 1024),
    }
}

fn create_restore_point() -> Result<(), AppError> {
    if !sys::is_elevated() {
        return Err(AppError::NeedsAdmin("point de restauration".into()));
    }
    sys::run(
        "powershell",
        &[
            "-NoProfile",
            "-Command",
            "Enable-ComputerRestore -Drive \"$env:SystemDrive\\\" -ErrorAction SilentlyContinue; \
             Checkpoint-Computer -Description 'Launcher' -RestorePointType MODIFY_SETTINGS -ErrorAction Stop",
        ],
    )?;
    Ok(())
}

static RESTORE_POINT_DONE: AtomicBool = AtomicBool::new(false);

/// Un seul essai par session ; Windows en limite de toute façon la fréquence (24 h).
pub fn ensure_restore_point() {
    if !RESTORE_POINT_DONE.swap(true, Ordering::SeqCst) {
        let _ = create_restore_point();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clean_empties_dir_but_keeps_it() {
        let root = env::temp_dir().join("launcher_clean_test");
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("sub")).unwrap();
        fs::write(root.join("a.tmp"), [0u8; 2048]).unwrap();
        fs::write(root.join("sub").join("b.tmp"), [0u8; 1024]).unwrap();

        let res = clean(vec![root.clone()]);
        assert_eq!(res.freed_bytes, Some(3072));
        assert!(root.is_dir());
        assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn human_sizes() {
        assert_eq!(human(3 << 30), "3.0 Go");
        assert_eq!(human(5 << 20), "5 Mo");
        assert_eq!(human(2048), "2 Ko");
    }
}
