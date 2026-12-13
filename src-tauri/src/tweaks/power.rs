//! Plan d'alimentation « Performances optimales » (Ultimate Performance) via powercfg.

use crate::{error::AppError, sys};
use winreg::{RegKey, enums::HKEY_CURRENT_USER};

/// Plan de base fourni par Windows, caché par défaut.
const ULTIMATE_BASE: &str = "e9a42b02-d5df-448d-aa00-03f14749eb61";
/// GUID fixe de notre copie : on la retrouve d'un lancement à l'autre.
const OUR_SCHEME: &str = "6f1a3c2e-9b7d-4e2a-8c51-2d4f0b7a9e13";
const BALANCED: &str = "381b4222-f694-41f0-9685-ff5bb260df2e";
/// Où l'on mémorise le plan actif avant activation, pour le restaurer.
const STATE_KEY: &str = r"Software\LauncherI";

fn active_scheme() -> Result<String, AppError> {
    let out = sys::run("powercfg", &["/getactivescheme"])?;
    let text = String::from_utf8_lossy(&out.stdout).to_lowercase();
    // Sortie localisée, mais le GUID est toujours le premier motif 8-4-4-4-12.
    text.split(|c: char| !(c.is_ascii_hexdigit() || c == '-'))
        .find(|w| w.len() == 36 && w.matches('-').count() == 4)
        .map(str::to_owned)
        .ok_or_else(|| AppError::Io(format!("sortie powercfg inattendue : {text}")))
}

pub fn read() -> Result<bool, AppError> {
    let active = active_scheme()?;
    Ok(active == OUR_SCHEME || active == ULTIMATE_BASE)
}

pub fn write(enabled: bool) -> Result<(), AppError> {
    let state = RegKey::predef(HKEY_CURRENT_USER).create_subkey(STATE_KEY)?.0;
    if enabled {
        let previous = active_scheme()?;
        if previous != OUR_SCHEME {
            state.set_value("PreviousPowerScheme", &previous)?;
        }
        // Échoue si la copie existe déjà : sans importance, setactive tranche.
        let _ = sys::run("powercfg", &["/duplicatescheme", ULTIMATE_BASE, OUR_SCHEME]);
        sys::run("powercfg", &["/setactive", OUR_SCHEME])
            .map_err(|_| AppError::Io("plan Performances optimales indisponible sur ce PC".into()))?;
    } else {
        let previous: String = state.get_value("PreviousPowerScheme").unwrap_or_else(|_| BALANCED.into());
        sys::run("powercfg", &["/setactive", &previous])
            .or_else(|_| sys::run("powercfg", &["/setactive", BALANCED]))?;
    }
    Ok(())
}
