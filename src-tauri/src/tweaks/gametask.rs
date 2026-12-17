//! Réglages de priorité MMCSS (Tasks\Games) et accélération souris (HKCU\Control Panel\Mouse).

use crate::error::AppError;
use std::io;
use winreg::{RegKey, enums::*};

const GAMES_KEY: &str = r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Multimedia\SystemProfile\Tasks\Games";
const MOUSE_KEY: &str = r"Control Panel\Mouse";

pub fn read_mmcss_games() -> Result<bool, AppError> {
    let key = match RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey_with_flags(GAMES_KEY, KEY_READ) {
        Ok(k) => k,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(e.into()),
    };
    let gpu: u32 = key.get_value("GPU Priority").unwrap_or(0);
    let prio: u32 = key.get_value("Priority").unwrap_or(0);
    Ok(gpu >= 8 && prio >= 6)
}

pub fn write_mmcss_games(enabled: bool) -> Result<(), AppError> {
    let (key, _) = RegKey::predef(HKEY_LOCAL_MACHINE).create_subkey_with_flags(GAMES_KEY, KEY_SET_VALUE)?;
    if enabled {
        key.set_value("GPU Priority", &8u32)?;
        key.set_value("Priority", &6u32)?;
        key.set_value("Scheduling Category", &"High")?;
        key.set_value("SFIO Priority", &"High")?;
    } else {
        key.set_value("GPU Priority", &8u32)?;
        key.set_value("Priority", &2u32)?;
        key.set_value("Scheduling Category", &"Medium")?;
        key.set_value("SFIO Priority", &"Normal")?;
    }
    Ok(())
}

pub fn read_mouse_raw() -> Result<bool, AppError> {
    let key = match RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags(MOUSE_KEY, KEY_READ) {
        Ok(k) => k,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(e.into()),
    };
    let speed: String = key.get_value("MouseSpeed").unwrap_or_else(|_| "1".into());
    let t1: String = key.get_value("MouseThreshold1").unwrap_or_else(|_| "6".into());
    let t2: String = key.get_value("MouseThreshold2").unwrap_or_else(|_| "10".into());
    Ok(speed == "0" && t1 == "0" && t2 == "0")
}

pub fn write_mouse_raw(enabled: bool) -> Result<(), AppError> {
    let (key, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey_with_flags(MOUSE_KEY, KEY_SET_VALUE)?;
    if enabled {
        key.set_value("MouseSpeed", &"0")?;
        key.set_value("MouseThreshold1", &"0")?;
        key.set_value("MouseThreshold2", &"0")?;
    } else {
        key.set_value("MouseSpeed", &"1")?;
        key.set_value("MouseThreshold1", &"6")?;
        key.set_value("MouseThreshold2", &"10")?;
    }
    Ok(())
}
