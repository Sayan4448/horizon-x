//! Optimiseur sûr pour les navigateurs (Brave, Chrome, Edge, Firefox, Opera, Vivaldi) :
//! - mesure la RAM consommée en temps réel ;
//! - allège la RAM physique sans fermer aucun onglet ni perdre aucune connexion (EmptyWorkingSet) ;
//! - applique des stratégies Chromium réversibles (Économiseur de mémoire, arrêt en arrière-plan, préchargement) ;
//! - nettoie uniquement les caches régénérables (jamais les cookies, sessions, mots de passe ni favoris).

use crate::error::AppError;
use serde::Serialize;
use std::{
    env, fs,
    path::{Path, PathBuf},
    thread,
    time::Duration,
};
use sysinfo::{ProcessesToUpdate, System};
use winreg::{RegKey, enums::{HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE}};
use windows::Win32::{
    Foundation::CloseHandle,
    System::{
        ProcessStatus::EmptyWorkingSet,
        Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_QUOTA},
    },
};

struct BrowserDef {
    id: &'static str,
    name: &'static str,
    exe_names: &'static [&'static str],
    /// Chemin relatif sous %LOCALAPPDATA% vers `User Data` (Chromium) ou `Profiles` (Firefox).
    local_data: &'static str,
    /// Clé de stratégie sous `HKCU\Software\Policies\...` (Chromium uniquement).
    policy_path: Option<&'static str>,
    is_firefox: bool,
}

const BROWSERS: &[BrowserDef] = &[
    BrowserDef {
        id: "brave",
        name: "Brave",
        exe_names: &["brave.exe"],
        local_data: r"BraveSoftware\Brave-Browser\User Data",
        policy_path: Some(r"Software\Policies\BraveSoftware\Brave"),
        is_firefox: false,
    },
    BrowserDef {
        id: "chrome",
        name: "Google Chrome",
        exe_names: &["chrome.exe"],
        local_data: r"Google\Chrome\User Data",
        policy_path: Some(r"Software\Policies\Google\Chrome"),
        is_firefox: false,
    },
    BrowserDef {
        id: "edge",
        name: "Microsoft Edge",
        exe_names: &["msedge.exe"],
        local_data: r"Microsoft\Edge\User Data",
        policy_path: Some(r"Software\Policies\Microsoft\Edge"),
        is_firefox: false,
    },
    BrowserDef {
        id: "opera",
        name: "Opera / GX",
        exe_names: &["opera.exe"],
        local_data: r"Opera Software",
        policy_path: Some(r"Software\Policies\Opera Software\Opera Stable"),
        is_firefox: false,
    },
    BrowserDef {
        id: "vivaldi",
        name: "Vivaldi",
        exe_names: &["vivaldi.exe"],
        local_data: r"Vivaldi\User Data",
        policy_path: Some(r"Software\Policies\Vivaldi"),
        is_firefox: false,
    },
    BrowserDef {
        id: "firefox",
        name: "Firefox",
        exe_names: &["firefox.exe"],
        local_data: r"Mozilla\Firefox\Profiles",
        policy_path: None,
        is_firefox: true,
    },
];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserInfo {
    pub id: &'static str,
    pub name: &'static str,
    pub installed: bool,
    pub running: bool,
    pub process_count: usize,
    pub ram_bytes: u64,
    pub cache_bytes: u64,
    pub supports_policies: bool,
    pub memory_saver: bool,
    pub background_off: bool,
    pub preload_off: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrimResult {
    pub id: String,
    pub name: String,
    pub before_bytes: u64,
    pub after_bytes: u64,
    pub freed_bytes: u64,
    pub trimmed_processes: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserCleanResult {
    pub id: String,
    pub freed_bytes: u64,
    pub message: String,
}

fn find_def(id: &str) -> Result<&'static BrowserDef, AppError> {
    BROWSERS.iter().find(|b| b.id == id).ok_or_else(|| AppError::NotFound(format!("navigateur « {id} »")))
}

fn data_root(def: &BrowserDef) -> Option<PathBuf> {
    let local = PathBuf::from(env::var_os("LOCALAPPDATA")?);
    let p = local.join(def.local_data);
    p.is_dir().then_some(p)
}

/// Dossiers de cache purement régénérables : jamais Cookies, Login Data, Sessions, Bookmarks ni History.
fn cache_dirs_for(def: &BrowserDef) -> Vec<PathBuf> {
    let Some(root) = data_root(def) else {
        return Vec::new();
    };
    let mut dirs = Vec::new();
    if def.is_firefox {
        if let Ok(entries) = fs::read_dir(&root) {
            for prof in entries.flatten().map(|e| e.path()).filter(|p| p.is_dir()) {
                for sub in ["cache2", "startupCache", "shader-cache"] {
                    let p = prof.join(sub);
                    if p.is_dir() {
                        dirs.push(p);
                    }
                }
            }
        }
        return dirs;
    }

    let chromium_subs = [
        "Cache",
        "Code Cache",
        "GPUCache",
        "DawnCache",
        "DawnGraphiteCache",
        "DawnWebGPUCache",
        "Service Worker\\CacheStorage",
    ];
    for root_sub in ["ShaderCache", "GrShaderCache"] {
        let p = root.join(root_sub);
        if p.is_dir() {
            dirs.push(p);
        }
    }
    let mut profile_roots = vec![root.clone()];
    // Opera stocke Opera Stable / Opera GX Stable sous Opera Software.
    if def.id == "opera" {
        if let Ok(entries) = fs::read_dir(&root) {
            for e in entries.flatten().map(|e| e.path()).filter(|p| p.is_dir()) {
                profile_roots.push(e);
            }
        }
    }
    for pr in profile_roots {
        if let Ok(entries) = fs::read_dir(&pr) {
            for e in entries.flatten() {
                let p = e.path();
                if !p.is_dir() {
                    continue;
                }
                let name = e.file_name().to_string_lossy().to_string();
                if name == "Default" || name.starts_with("Profile ") || name == "Guest Profile" || def.id == "opera" {
                    for sub in chromium_subs {
                        let c = p.join(sub);
                        if c.is_dir() {
                            dirs.push(c);
                        }
                    }
                }
            }
        }
    }
    dirs
}

pub fn all_cache_dirs() -> Vec<PathBuf> {
    BROWSERS.iter().flat_map(cache_dirs_for).collect()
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

fn read_policy_dword(path: &str, name: &str) -> Option<u32> {
    RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey_with_flags(path, KEY_READ)
        .and_then(|k| k.get_value::<u32, _>(name))
        .ok()
}

fn write_policy_dword(path: &str, name: &str, value: Option<u32>) -> Result<(), AppError> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    match value {
        Some(v) => {
            let (key, _) = hkcu.create_subkey_with_flags(path, KEY_SET_VALUE)?;
            key.set_value(name, &v)?;
        }
        None => {
            if let Ok(key) = hkcu.open_subkey_with_flags(path, KEY_SET_VALUE) {
                let _ = key.delete_value(name);
            }
        }
    }
    Ok(())
}

pub fn list() -> Vec<BrowserInfo> {
    let mut sys = System::new().ok();
    if let Some(s) = sys.as_mut() {
        s.refresh_processes(ProcessesToUpdate::All, true);
    }

    BROWSERS
        .iter()
        .map(|def| {
            let (process_count, ram_bytes) = sys.as_ref().map_or((0, 0), |s| {
                s.processes()
                    .values()
                    .filter(|p| {
                        let n = p.name().to_string_lossy().to_ascii_lowercase();
                        def.exe_names.contains(&n.as_str())
                    })
                    .fold((0usize, 0u64), |(c, r), p| (c + 1, r + p.memory()))
            });
            let cache_dirs = cache_dirs_for(def);
            let installed = process_count > 0 || data_root(def).is_some();
            let cache_bytes = if installed { cache_dirs.iter().map(|d| dir_size(d)).sum() } else { 0 };
            let (memory_saver, background_off, preload_off) = match def.policy_path {
                Some(path) => (
                    read_policy_dword(path, "HighEfficiencyModeEnabled") == Some(1),
                    read_policy_dword(path, "BackgroundModeEnabled") == Some(0),
                    read_policy_dword(path, "NetworkPredictionOptions") == Some(2),
                ),
                None => (false, false, false),
            };
            BrowserInfo {
                id: def.id,
                name: def.name,
                installed,
                running: process_count > 0,
                process_count,
                ram_bytes,
                cache_bytes,
                supports_policies: def.policy_path.is_some(),
                memory_saver,
                background_off,
                preload_off,
            }
        })
        .filter(|b| b.installed)
        .collect()
}

/// Applique ou retire une stratégie sûre pour un navigateur Chromium (`memory_saver`, `background_off`, `preload_off`).
pub fn set_policy(id: &str, setting: &str, enabled: bool) -> Result<BrowserInfo, AppError> {
    let def = find_def(id)?;
    let path = def.policy_path.ok_or_else(|| AppError::Invalid(format!("{} ne supporte pas ces stratégies", def.name)))?;
    match setting {
        "memory_saver" => {
            write_policy_dword(path, "HighEfficiencyModeEnabled", enabled.then_some(1))?;
            if def.id == "brave" || def.id == "chrome" {
                write_policy_dword(path, "HighEfficiencyModeState", enabled.then_some(2))?;
            }
        }
        "background_off" => write_policy_dword(path, "BackgroundModeEnabled", enabled.then_some(0))?,
        "preload_off" => write_policy_dword(path, "NetworkPredictionOptions", enabled.then_some(2))?,
        _ => return Err(AppError::Invalid(format!("option navigateur inconnue : {setting}"))),
    }
    list()
        .into_iter()
        .find(|b| b.id == id)
        .ok_or_else(|| AppError::NotFound(def.name.into()))
}

/// Active toutes les optimisations sûres d'un navigateur en un clic (sans toucher aux données utilisateur).
pub fn optimize_safe(id: &str) -> Result<BrowserInfo, AppError> {
    let def = find_def(id)?;
    if let Some(path) = def.policy_path {
        write_policy_dword(path, "HighEfficiencyModeEnabled", Some(1))?;
        if def.id == "brave" || def.id == "chrome" {
            write_policy_dword(path, "HighEfficiencyModeState", Some(2))?;
        }
        write_policy_dword(path, "BackgroundModeEnabled", Some(0))?;
        write_policy_dword(path, "NetworkPredictionOptions", Some(2))?;
    }
    let _ = trim_ram(id);
    list()
        .into_iter()
        .find(|b| b.id == id)
        .ok_or_else(|| AppError::NotFound(def.name.into()))
}

/// Réduit la RAM physique occupée par les processus du navigateur via Windows EmptyWorkingSet.
/// Ne ferme aucun onglet, ne déconnecte aucun site et préserve l'état complet du navigateur.
pub fn trim_ram(id: &str) -> Result<TrimResult, AppError> {
    let def = find_def(id)?;
    let mut sys = System::new().map_err(|e| AppError::Io(e.to_string()))?;
    sys.refresh_processes(ProcessesToUpdate::All, true);

    let pids: Vec<(u32, u64)> = sys
        .processes()
        .values()
        .filter(|p| def.exe_names.contains(&p.name().to_string_lossy().to_ascii_lowercase().as_str()))
        .map(|p| (p.pid().as_u32(), p.memory()))
        .collect();

    if pids.is_empty() {
        return Err(AppError::NotFound(format!("{} n'est pas lancé actuellement", def.name)));
    }

    let before_bytes: u64 = pids.iter().map(|(_, m)| *m).sum();
    let mut trimmed_processes = 0usize;

    for (pid, _) in &pids {
        unsafe {
            if let Ok(handle) = OpenProcess(PROCESS_SET_QUOTA | PROCESS_QUERY_LIMITED_INFORMATION, false, *pid) {
                if EmptyWorkingSet(handle).is_ok() {
                    trimmed_processes += 1;
                }
                let _ = CloseHandle(handle);
            }
        }
    }

    thread::sleep(Duration::from_millis(180));
    sys.refresh_processes(ProcessesToUpdate::All, true);
    let after_bytes: u64 = sys
        .processes()
        .values()
        .filter(|p| def.exe_names.contains(&p.name().to_string_lossy().to_ascii_lowercase().as_str()))
        .map(|p| p.memory())
        .sum();

    Ok(TrimResult {
        id: def.id.into(),
        name: def.name.into(),
        before_bytes,
        after_bytes,
        freed_bytes: before_bytes.saturating_sub(after_bytes),
        trimmed_processes,
    })
}

/// Lien symbolique ou point d'analyse (jonction) : on ne le suit jamais.
fn is_link(p: &Path) -> bool {
    use std::os::windows::fs::MetadataExt;
    fs::symlink_metadata(p).map_or(true, |m| m.file_type().is_symlink() || m.file_attributes() & 0x400 != 0)
}

/// Nettoie uniquement les caches régénérables d'un navigateur (jamais cookies, mots de passe ni sessions).
pub fn clean_cache(id: &str) -> Result<BrowserCleanResult, AppError> {
    let def = find_def(id)?;
    // Jamais au travers d'un lien (symlink, jonction) ni hors du dossier de données du navigateur.
    let root = data_root(def).and_then(|r| r.canonicalize().ok());
    let dirs: Vec<PathBuf> = cache_dirs_for(def)
        .into_iter()
        .filter(|d| !is_link(d))
        .filter(|d| match (&root, d.canonicalize()) {
            (Some(r), Ok(c)) => c.starts_with(r),
            _ => false,
        })
        .collect();
    let before: u64 = dirs.iter().map(|d| dir_size(d)).sum();
    for dir in &dirs {
        let Ok(entries) = fs::read_dir(dir) else { continue };
        for entry in entries.flatten() {
            let path = entry.path();
            let _ = match path.symlink_metadata() {
                Ok(_) if is_link(&path) => continue,
                Ok(m) if m.is_dir() => fs::remove_dir_all(&path),
                _ => fs::remove_file(&path),
            };
        }
    }
    let after: u64 = dirs.iter().map(|d| dir_size(d)).sum();
    let freed = before.saturating_sub(after);
    Ok(BrowserCleanResult {
        id: def.id.into(),
        freed_bytes: freed,
        message: format!("Cache {} nettoyé (cookies et connexions préservés)", def.name),
    })
}
