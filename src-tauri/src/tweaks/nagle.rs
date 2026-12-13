//! Algorithme de Nagle désactivé (TcpAckFrequency=1, TCPNoDelay=1) sur les interfaces réseau
//! actives : paquets envoyés sans attente, latence réduite en jeu en ligne.

use crate::error::AppError;
use std::io;
use winreg::{RegKey, enums::*};

const INTERFACES: &str = r"SYSTEM\CurrentControlSet\Services\Tcpip\Parameters\Interfaces";

/// Sous-clés des interfaces qui ont une adresse IPv4 (DHCP ou statique).
fn active_interfaces() -> Result<Vec<String>, AppError> {
    let root = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(INTERFACES)?;
    let has_ip = |key: &RegKey| {
        let usable = |ip: &str| !ip.is_empty() && ip != "0.0.0.0";
        key.get_value::<String, _>("DhcpIPAddress").is_ok_and(|ip| usable(&ip))
            || key.get_value::<Vec<String>, _>("IPAddress").is_ok_and(|ips| ips.iter().any(|ip| usable(ip)))
    };
    Ok(root
        .enum_keys()
        .flatten()
        .filter(|name| root.open_subkey(name).is_ok_and(|k| has_ip(&k)))
        .collect())
}

pub fn read() -> Result<bool, AppError> {
    let root = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(INTERFACES)?;
    let ifaces = active_interfaces()?;
    Ok(!ifaces.is_empty()
        && ifaces.iter().all(|name| {
            root.open_subkey(name).is_ok_and(|k| {
                k.get_value::<u32, _>("TcpAckFrequency").is_ok_and(|v| v == 1)
                    && k.get_value::<u32, _>("TCPNoDelay").is_ok_and(|v| v == 1)
            })
        }))
}

pub fn write(enabled: bool) -> Result<(), AppError> {
    let root = RegKey::predef(HKEY_LOCAL_MACHINE);
    for name in active_interfaces()? {
        let key = root.open_subkey_with_flags(format!(r"{INTERFACES}\{name}"), KEY_SET_VALUE)?;
        for value in ["TcpAckFrequency", "TCPNoDelay"] {
            if enabled {
                key.set_value(value, &1u32)?;
            } else if let Err(e) = key.delete_value(value) {
                // Revenir à l'état Windows d'origine = valeur absente.
                if e.kind() != io::ErrorKind::NotFound {
                    return Err(e.into());
                }
            }
        }
    }
    Ok(())
}
