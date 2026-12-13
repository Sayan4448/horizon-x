//! Changement de serveurs DNS en un clic sur la carte réseau active, avec mesure de latence.

use crate::{error::AppError, sys};
use serde::Serialize;
use std::{
    net::{SocketAddr, TcpStream},
    thread,
    time::{Duration, Instant},
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DnsProvider {
    pub id: &'static str,
    pub name: &'static str,
    pub description: &'static str,
    pub servers: &'static [&'static str],
}

pub const PROVIDERS: &[DnsProvider] = &[
    DnsProvider { id: "auto", name: "Automatique (FAI)", description: "DNS fournis par la box / le routeur.", servers: &[] },
    DnsProvider { id: "cloudflare", name: "Cloudflare", description: "Le plus rapide en moyenne, respect de la vie privée.", servers: &["1.1.1.1", "1.0.0.1"] },
    DnsProvider { id: "google", name: "Google", description: "Très fiable, présent partout.", servers: &["8.8.8.8", "8.8.4.4"] },
    DnsProvider { id: "adguard", name: "AdGuard DNS", description: "Bloque publicités et traqueurs pour tout le PC.", servers: &["94.140.14.14", "94.140.15.15"] },
    DnsProvider { id: "quad9", name: "Quad9", description: "Bloque les domaines malveillants connus.", servers: &["9.9.9.9", "149.112.112.112"] },
    DnsProvider { id: "nextdns", name: "NextDNS", description: "Filtrage personnalisable (profil sur nextdns.io).", servers: &["45.90.28.0", "45.90.30.0"] },
];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DnsStatus {
    pub adapter: Option<String>,
    pub servers: Vec<String>,
    /// Fournisseur reconnu d'après les serveurs actuels.
    pub active: Option<&'static str>,
}

/// Sortie forcée en UTF-8 : sinon les noms de carte accentués arrivent abîmés (page de code OEM).
pub(super) fn powershell(script: &str) -> Result<String, AppError> {
    let script = format!("[Console]::OutputEncoding = [Text.Encoding]::UTF8; {script}");
    let out = sys::run("powershell", &["-NoProfile", "-NonInteractive", "-Command", &script])?;
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_owned())
}

/// Chaîne PowerShell entre apostrophes.
fn ps_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

pub fn status() -> Result<DnsStatus, AppError> {
    // Carte qui porte la passerelle par défaut = celle qui sert à Internet.
    let out = powershell(
        "$c = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1; \
         if ($c) { $c.InterfaceAlias + '|' + ((Get-DnsClientServerAddress -InterfaceAlias $c.InterfaceAlias -AddressFamily IPv4).ServerAddresses -join ',') }",
    )?;
    let Some((adapter, servers)) = out.split_once('|') else {
        return Ok(DnsStatus { adapter: None, servers: Vec::new(), active: None });
    };
    let servers: Vec<String> = servers.split(',').filter(|s| !s.is_empty()).map(str::to_owned).collect();
    let active = PROVIDERS
        .iter()
        .find(|p| !p.servers.is_empty() && servers.first().map(String::as_str) == Some(p.servers[0]))
        .map(|p| p.id);
    Ok(DnsStatus { adapter: Some(adapter.to_owned()), servers, active })
}

pub fn set(id: &str) -> Result<DnsStatus, AppError> {
    let provider = PROVIDERS.iter().find(|p| p.id == id).ok_or_else(|| AppError::NotFound(format!("DNS « {id} »")))?;
    if !sys::is_elevated() {
        return Err(AppError::NeedsAdmin("changement de DNS".into()));
    }
    let adapter = status()?.adapter.ok_or_else(|| AppError::NotFound("aucune carte réseau connectée".into()))?;
    let target = if provider.servers.is_empty() {
        "-ResetServerAddresses".to_owned()
    } else {
        format!("-ServerAddresses ({})", provider.servers.iter().map(|s| ps_quote(s)).collect::<Vec<_>>().join(","))
    };
    powershell(&format!(
        "Set-DnsClientServerAddress -InterfaceAlias {} {target} -ErrorAction Stop; Clear-DnsClientCache",
        ps_quote(&adapter)
    ))?;
    status()
}

/// Latence en ms de chaque fournisseur : temps d'ouverture TCP sur le port 53
/// (indépendant de la langue de Windows, contrairement à la sortie de `ping`).
pub fn latencies() -> Vec<(&'static str, Option<u32>)> {
    let handles: Vec<_> = PROVIDERS
        .iter()
        .filter(|p| !p.servers.is_empty())
        .map(|p| {
            let ip = p.servers[0];
            (p.id, thread::spawn(move || measure(ip)))
        })
        .collect();
    handles.into_iter().map(|(id, h)| (id, h.join().ok().flatten())).collect()
}

fn measure(ip: &str) -> Option<u32> {
    let addr: SocketAddr = format!("{ip}:53").parse().ok()?;
    // Meilleur de 3 essais : le premier paie souvent l'établissement de route.
    (0..3)
        .filter_map(|_| {
            let start = Instant::now();
            TcpStream::connect_timeout(&addr, Duration::from_millis(1500)).ok()?;
            Some(start.elapsed().as_millis() as u32)
        })
        .min()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quoting_escapes_apostrophes() {
        assert_eq!(ps_quote("Wi-Fi d'Ana"), "'Wi-Fi d''Ana'");
    }

    #[test]
    fn provider_ids_unique() {
        let mut ids: Vec<_> = PROVIDERS.iter().map(|p| p.id).collect();
        ids.dedup();
        assert_eq!(ids.len(), PROVIDERS.len());
    }
}
