//! Optimisations Wi-Fi réelles : mode performances maximales de la carte sans fil
//! (powercfg + PnPCapabilities) et coupure du scan automatique en arrière-plan.

use super::dns::powershell;
use crate::{error::AppError, sys};
use winreg::{RegKey, enums::*};

const WLAN_SUBGROUP: &str = "19cbb8fa-5279-450e-9fac-8a3d5fedd0c1";
const WLAN_POWER_SETTING: &str = "12bbebe6-58d6-4636-95bb-3217ef867c1a";
const NET_CLASS: &str = r"SYSTEM\CurrentControlSet\Control\Class\{4d36e972-e325-11ce-bfc1-08002be10318}";

/// Lit l'index AC courant du paramètre « Mode d'économie d'énergie » de la carte sans fil (0 = perf max).
pub fn read_power_saving() -> Result<bool, AppError> {
    let out = sys::run("powercfg", &["/query", "SCHEME_CURRENT", WLAN_SUBGROUP, WLAN_POWER_SETTING])?;
    let text = String::from_utf8_lossy(&out.stdout).to_lowercase();
    // Prend le premier index courant (AC), exprimé en hexadécimal (ex. 0x00000000).
    for line in text.lines() {
        if (line.contains("ac") || line.contains("secteur")) && line.contains("0x") {
            if let Some(hex) = line.split("0x").nth(1) {
                let digits: String = hex.chars().take_while(|c| c.is_ascii_hexdigit()).collect();
                if let Ok(val) = u32::from_str_radix(&digits, 16) {
                    return Ok(val == 0);
                }
            }
        }
    }
    Ok(false)
}

pub fn write_power_saving(enabled: bool) -> Result<(), AppError> {
    let val = if enabled { "0" } else { "2" };
    sys::run("powercfg", &["/setacvalueindex", "SCHEME_CURRENT", WLAN_SUBGROUP, WLAN_POWER_SETTING, val])?;
    sys::run("powercfg", &["/setdcvalueindex", "SCHEME_CURRENT", WLAN_SUBGROUP, WLAN_POWER_SETTING, val])?;
    let _ = sys::run("powercfg", &["/setactive", "SCHEME_CURRENT"]);

    // Si on est admin, empêche aussi Windows d'éteindre le périphérique Wi-Fi (PnPCapabilities = 24).
    if sys::is_elevated() {
        let _ = set_wifi_pnp_capabilities(if enabled { 24 } else { 0 });
    }
    Ok(())
}

fn set_wifi_pnp_capabilities(val: u32) -> Result<(), AppError> {
    let class = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(NET_CLASS)?;
    for sub in class.enum_keys().flatten() {
        if !sub.chars().all(|c| c.is_ascii_digit()) {
            continue;
        }
        let Ok(key) = class.open_subkey_with_flags(&sub, KEY_READ | KEY_SET_VALUE) else {
            continue;
        };
        let desc = key.get_value::<String, _>("DriverDesc").unwrap_or_default().to_lowercase();
        let if_type: u32 = key.get_value("*IfType").unwrap_or(0);
        // *IfType 71 = IEEE 802.11 Wireless.
        if if_type == 71 || desc.contains("wi-fi") || desc.contains("wireless") || desc.contains("wlan") {
            let _ = key.set_value("PnPCapabilities", &val);
        }
    }
    Ok(())
}

/// Nom de l'interface Wi-Fi active (ex. « Wi-Fi »).
pub fn active_wifi_interface() -> Option<String> {
    let out = powershell(
        "$a = Get-NetAdapter | Where-Object { $_.Status -eq 'Up' -and ($_.NdisPhysicalMedium -eq 9 -or $_.PhysicalMediaType -like '*802.11*' -or $_.InterfaceDescription -match 'Wi-Fi|Wireless|WLAN') } | Select-Object -First 1; \
         if ($a) { [string]$a.Name }",
    )
    .ok()?;
    let trimmed = out.trim();
    (!trimmed.is_empty()).then(|| trimmed.to_owned())
}

/// Vrai si la recherche automatique en arrière-plan (autoconfig) est coupée sur une interface Wi-Fi.
pub fn read_no_scan() -> Result<bool, AppError> {
    let Ok(out) = sys::run("netsh", &["wlan", "show", "autoconfig"]) else {
        return Ok(false);
    };
    let text = String::from_utf8_lossy(&out.stdout).to_lowercase();
    Ok(text.lines().any(|l| l.contains("désactiv") || l.contains("desactiv") || l.contains("disabled")))
}

pub fn write_no_scan(enabled: bool) -> Result<(), AppError> {
    if !sys::is_elevated() {
        return Err(AppError::NeedsAdmin("réglage scan Wi-Fi en arrière-plan".into()));
    }
    let iface = active_wifi_interface().ok_or_else(|| AppError::NotFound("aucune carte Wi-Fi connectée".into()))?;
    let flag = if enabled { "enabled=no" } else { "enabled=yes" };
    let iface_arg = format!("interface=\"{iface}\"");
    sys::run("netsh", &["wlan", "set", "autoconfig", flag, &iface_arg])?;
    Ok(())
}

/// Boost Wi-Fi ponctuel : passe en perf max Wi-Fi, purge le cache DNS et réinitialise le cache ARP si admin.
pub fn boost_wifi() -> Result<String, AppError> {
    let mut notes = Vec::new();
    if write_power_saving(true).is_ok() {
        notes.push("économie d'énergie Wi-Fi désactivée");
    }
    if sys::run("ipconfig", &["/flushdns"]).is_ok() {
        notes.push("cache DNS purgé");
    }
    if sys::is_elevated() && sys::run("netsh", &["interface", "ip", "delete", "arpcache"]).is_ok() {
        notes.push("cache ARP vidé");
    }
    if notes.is_empty() {
        Err(AppError::Io("impossible d'optimiser le Wi-Fi".into()))
    } else {
        Ok(format!("Wi-Fi optimisé : {}", notes.join(", ")))
    }
}
