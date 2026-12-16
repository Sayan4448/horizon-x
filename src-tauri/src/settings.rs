//! Réglages de l'application : fichier JSON dans %APPDATA%\HorizonX, clés API dans le
//! Gestionnaire d'identification Windows (jamais en clair sur le disque ni renvoyées au frontend).

use crate::error::AppError;
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, env, fs, path::PathBuf};
use winreg::{RegKey, enums::HKEY_CURRENT_USER};

const KEYRING_SERVICE: &str = "HorizonX";
const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const RUN_VALUE: &str = "HorizonX";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Fermer la fenêtre la cache dans la zone de notification.
    pub minimize_to_tray: bool,
    /// Lancer Horizon X avec Windows (clé Run de HKCU).
    pub start_with_windows: bool,
    /// Mode Boost appliqué juste avant chaque lancement de jeu.
    pub boost_on_launch: bool,
    /// Processus fermés par le Boost (noms d'exécutables, ex. `OneDrive.exe`).
    pub boost_close_processes: Vec<String>,
    /// Point de restauration Windows avant le premier réglage système d'une session.
    pub restore_point_before_changes: bool,
    /// Copie `.horizon-bak` avant toute modification d'un fichier de jeu.
    pub backup_game_files: bool,
    /// Installe sans clic les mises à jour trouvées au démarrage (releases GitHub stables et signées).
    /// Désactivé par défaut : la mise à jour est proposée en haut et l'utilisateur choisit.
    /// Clé JSON renommée pour que l'ancien `autoInstallUpdates: true` des versions 1.0.x ne s'applique plus.
    #[serde(rename = "autoUpdateSilent")]
    pub auto_install_updates: bool,
    /// Dossiers personnalisés : id de launcher (`prism`, `curseforge`…, `steam`) -> chemin.
    pub custom_paths: BTreeMap<String, String>,
    /// Exécutables de jeux ajoutés à la main dans la Bibliothèque.
    pub custom_games: Vec<String>,
    pub ollama_url: String,
    pub lmstudio_url: String,
    /// Modèle choisi par fournisseur IA.
    pub ai_models: BTreeMap<String, String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            minimize_to_tray: false,
            start_with_windows: false,
            boost_on_launch: false,
            boost_close_processes: Vec::new(),
            restore_point_before_changes: true,
            backup_game_files: true,
            auto_install_updates: false,
            custom_paths: BTreeMap::new(),
            custom_games: Vec::new(),
            ollama_url: "http://localhost:11434".into(),
            lmstudio_url: "http://localhost:1234".into(),
            ai_models: BTreeMap::new(),
        }
    }
}

pub fn data_dir() -> PathBuf {
    let dir = PathBuf::from(env::var_os("APPDATA").unwrap_or_default()).join("HorizonX");
    let _ = fs::create_dir_all(&dir);
    dir
}

fn file() -> PathBuf {
    data_dir().join("settings.json")
}

/// Fichier absent ou illisible : réglages par défaut (jamais d'erreur au démarrage).
pub fn load() -> Settings {
    fs::read_to_string(file())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn save(settings: &Settings) -> Result<(), AppError> {
    let json = serde_json::to_string_pretty(settings).map_err(|e| AppError::Io(e.to_string()))?;
    // Écriture atomique : un crash pendant l'écriture ne corrompt pas les réglages.
    let tmp = file().with_extension("json.tmp");
    fs::write(&tmp, json)?;
    fs::rename(tmp, file())?;
    apply_autostart(settings.start_with_windows)
}

fn apply_autostart(enabled: bool) -> Result<(), AppError> {
    let (run, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(RUN_KEY)?;
    if enabled {
        let exe = env::current_exe()?;
        run.set_value(RUN_VALUE, &format!("\"{}\" --minimized", exe.display()))?;
    } else {
        let _ = run.delete_value(RUN_VALUE);
    }
    Ok(())
}

/// Chemin personnalisé d'un launcher, s'il est défini.
pub fn custom_path(id: &str) -> Option<PathBuf> {
    load().custom_paths.get(id).filter(|p| !p.trim().is_empty()).map(PathBuf::from)
}

fn entry(provider: &str) -> Result<keyring::Entry, AppError> {
    keyring::Entry::new(KEYRING_SERVICE, provider).map_err(|e| AppError::Io(e.to_string()))
}

pub fn secret(provider: &str) -> Option<String> {
    entry(provider).ok()?.get_password().ok().filter(|s| !s.is_empty())
}

pub fn set_secret(provider: &str, value: &str) -> Result<(), AppError> {
    let e = entry(provider)?;
    if value.trim().is_empty() {
        match e.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(AppError::Io(err.to_string())),
        }
    } else {
        e.set_password(value.trim()).map_err(|err| AppError::Io(err.to_string()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unknown_and_missing_fields_fall_back_to_defaults() {
        let s: Settings = serde_json::from_str(r#"{"boostOnLaunch":true,"inconnu":1}"#).unwrap();
        assert!(s.boost_on_launch);
        assert!(s.restore_point_before_changes);
        assert!(!s.auto_install_updates);
        assert_eq!(s.ollama_url, "http://localhost:11434");
    }

    #[test]
    fn secret_round_trip_in_credential_manager() {
        let p = "horizonx-test-provider";
        set_secret(p, "abc123").unwrap();
        assert_eq!(secret(p).as_deref(), Some("abc123"));
        set_secret(p, "").unwrap();
        assert_eq!(secret(p), None);
    }
}
