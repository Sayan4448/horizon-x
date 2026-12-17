//! Diagnostic réseau : carte active, latence / gigue / perte vers la passerelle et vers des
//! serveurs de jeux par région, test de bufferbloat. Toutes les mesures sont des ouvertures de
//! connexion TCP (aucun droit administrateur requis, contrairement à l'ICMP brut).

use super::dns::powershell;
use crate::{error::AppError, net};
use serde::{Deserialize, Serialize};
use std::{
    io::Read,
    net::{IpAddr, SocketAddr, TcpStream, ToSocketAddrs},
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
    thread,
    time::{Duration, Instant},
};

/// Échantillons par cible pour un diagnostic complet.
const SAMPLES: usize = 10;
const SAMPLE_TIMEOUT: Duration = Duration::from_millis(1000);
const SAMPLE_GAP: Duration = Duration::from_millis(80);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WifiDetails {
    pub ssid: Option<String>,
    pub signal_percent: Option<u32>,
    pub band: Option<String>,
    pub channel: Option<u32>,
    pub radio: Option<String>,
    pub rx_mbps: Option<u32>,
    pub tx_mbps: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Adapter {
    pub name: String,
    pub description: String,
    pub wireless: bool,
    /// Vitesse de lien négociée (réception), en Mbit/s.
    pub link_mbps: Option<u64>,
    pub ipv4: Option<String>,
    pub gateway: Option<String>,
    /// Port TCP sur lequel la passerelle répond (DNS de la box, page d'admin…), pour les mesures.
    pub gateway_port: Option<u16>,
    pub wifi: Option<WifiDetails>,
}

#[derive(Deserialize)]
struct RawAdapter {
    name: Option<String>,
    description: Option<String>,
    medium: Option<String>,
    ndis: Option<u32>,
    speed: Option<u64>,
    ipv4: Option<String>,
    gateway: Option<String>,
}

/// NdisPhysicalMedium : 9 = Native 802.11 (Wi-Fi).
const NDIS_WIFI: u32 = 9;

/// Carte qui porte la passerelle par défaut (celle qui sert à Internet) ; `None` = hors ligne.
pub fn adapter() -> Result<Option<Adapter>, AppError> {
    let out = powershell(
        "$c = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1; \
         if ($c) { $a = $c.NetAdapter; [pscustomobject]@{ \
           name = [string]$c.InterfaceAlias; description = [string]$c.InterfaceDescription; \
           medium = [string]$a.PhysicalMediaType; ndis = [uint32]$a.NdisPhysicalMedium; speed = [uint64]$a.ReceiveLinkSpeed; \
           ipv4 = [string]($c.IPv4Address | Select-Object -First 1).IPAddress; \
           gateway = [string]($c.IPv4DefaultGateway | Select-Object -First 1).NextHop } | ConvertTo-Json -Compress }",
    )?;
    if out.is_empty() {
        return Ok(None);
    }
    let raw: RawAdapter = serde_json::from_str(&out).map_err(|e| AppError::Io(format!("lecture de la carte réseau : {e}")))?;
    Ok(Some(to_adapter(raw)))
}

fn to_adapter(raw: RawAdapter) -> Adapter {
    let non_empty = |s: Option<String>| s.filter(|s| !s.trim().is_empty());
    let medium = raw.medium.unwrap_or_default();
    let description = raw.description.unwrap_or_default();
    let wireless = raw.ndis == Some(NDIS_WIFI)
        || medium.contains("802.11")
        || ["wi-fi", "wireless", "wlan"].iter().any(|w| description.to_lowercase().contains(w));
    let gateway = non_empty(raw.gateway);
    let gateway_port = gateway.as_deref().and_then(|g| g.parse::<IpAddr>().ok()).and_then(gateway_port);
    let wifi = wireless.then(read_wifi_details).flatten();
    Adapter {
        name: raw.name.unwrap_or_default(),
        description,
        wireless,
        link_mbps: raw.speed.filter(|&s| s > 0).map(|s| s / 1_000_000),
        ipv4: non_empty(raw.ipv4),
        gateway,
        gateway_port,
        wifi,
    }
}

fn read_wifi_details() -> Option<WifiDetails> {
    let out = crate::sys::run("netsh", &["wlan", "show", "interfaces"]).ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    Some(parse_wifi_interfaces(&text))
}

pub fn parse_wifi_interfaces(text: &str) -> WifiDetails {
    let mut details = WifiDetails {
        ssid: None,
        signal_percent: None,
        band: None,
        channel: None,
        radio: None,
        rx_mbps: None,
        tx_mbps: None,
    };
    let num = |s: &str| -> Option<u32> {
        let digits: String = s.chars().skip_while(|c| !c.is_ascii_digit()).take_while(|c| c.is_ascii_digit()).collect();
        digits.parse().ok()
    };
    for line in text.lines() {
        let Some((k, v)) = line.split_once(':') else { continue };
        let key = k.trim().to_lowercase();
        let val = v.trim();
        if val.is_empty() {
            continue;
        }
        if key == "ssid" && details.ssid.is_none() {
            details.ssid = Some(val.to_owned());
        } else if key.contains("signal") && details.signal_percent.is_none() {
            details.signal_percent = num(val);
        } else if (key.contains("band") || key.contains("bande")) && details.band.is_none() {
            details.band = Some(val.to_owned());
        } else if (key.contains("channel") || key.contains("canal")) && details.channel.is_none() {
            details.channel = num(val);
        } else if (key.contains("radio")) && details.radio.is_none() {
            details.radio = Some(val.to_owned());
        } else if (key.contains("receive") || key.contains("réception") || key.contains("reception")) && details.rx_mbps.is_none() {
            details.rx_mbps = num(val);
        } else if (key.contains("transmit") || key.contains("transmission")) && details.tx_mbps.is_none() {
            details.tx_mbps = num(val);
        }
    }
    if details.band.is_none() {
        if let Some(ch) = details.channel {
            details.band = Some(if ch <= 14 { "2.4 GHz" } else { "5 GHz" }.into());
        }
    }
    details
}

/// Premier port ouvert de la passerelle. Un port fermé ne sert à rien : Windows réessaie
/// le SYN après un refus (RST), ce qui fausse la durée mesurée.
fn gateway_port(ip: IpAddr) -> Option<u16> {
    [53, 80, 443]
        .into_iter()
        .find(|&port| TcpStream::connect_timeout(&SocketAddr::new(ip, port), Duration::from_millis(500)).is_ok())
}

/// Adresse reçue du frontend : seule une IP littérale est acceptée (pas de nom à résoudre).
pub fn parse_addr(ip: &str, port: u16) -> Result<SocketAddr, AppError> {
    let ip: IpAddr = ip.trim().parse().map_err(|_| AppError::Invalid(format!("adresse IP « {ip} »")))?;
    Ok(SocketAddr::new(ip, port))
}

/// Un aller-retour : durée d'ouverture TCP en ms, `None` si délai dépassé ou échec.
fn sample(addr: &SocketAddr, timeout: Duration) -> Option<f64> {
    let start = Instant::now();
    TcpStream::connect_timeout(addr, timeout).ok()?;
    Some(start.elapsed().as_secs_f64() * 1000.0)
}

fn probe(addr: &SocketAddr, count: usize, gap: Duration) -> Vec<Option<f64>> {
    (0..count)
        .map(|i| {
            if i > 0 {
                thread::sleep(gap);
            }
            sample(addr, SAMPLE_TIMEOUT)
        })
        .collect()
}

/// Mesure ponctuelle de la passerelle (graphique temps réel).
pub fn ping(addr: SocketAddr) -> Option<f64> {
    sample(&addr, Duration::from_millis(800))
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub min: Option<f64>,
    pub avg: Option<f64>,
    pub max: Option<f64>,
    /// Variation moyenne entre deux mesures consécutives reçues (ms).
    pub jitter: Option<f64>,
    /// Pourcentage d'échantillons perdus (0 à 100).
    pub loss: f64,
}

pub fn stats(samples: &[Option<f64>]) -> Stats {
    let ok: Vec<f64> = samples.iter().flatten().copied().collect();
    let loss = if samples.is_empty() { 100.0 } else { (samples.len() - ok.len()) as f64 * 100.0 / samples.len() as f64 };
    let avg = (!ok.is_empty()).then(|| ok.iter().sum::<f64>() / ok.len() as f64);
    let jitter = (ok.len() >= 2).then(|| ok.windows(2).map(|w| (w[1] - w[0]).abs()).sum::<f64>() / (ok.len() - 1) as f64);
    Stats {
        min: ok.iter().copied().reduce(f64::min),
        avg,
        max: ok.iter().copied().reduce(f64::max),
        jitter,
        loss,
    }
}

pub struct Server {
    pub id: &'static str,
    pub region: &'static str,
    pub city: &'static str,
    pub host: &'static str,
}

/// Points de terminaison régionaux AWS (DynamoDB, documentés dans « AWS service endpoints ») :
/// stables, joignables en HTTPS, et la plupart des jeux en ligne sont hébergés sur ces régions.
pub const SERVERS: &[Server] = &[
    Server { id: "eu-west-3", region: "eu_west", city: "Paris", host: "dynamodb.eu-west-3.amazonaws.com" },
    Server { id: "eu-west-2", region: "eu_west", city: "London", host: "dynamodb.eu-west-2.amazonaws.com" },
    Server { id: "eu-west-1", region: "eu_west", city: "Dublin", host: "dynamodb.eu-west-1.amazonaws.com" },
    Server { id: "eu-central-1", region: "eu_central", city: "Frankfurt", host: "dynamodb.eu-central-1.amazonaws.com" },
    Server { id: "eu-central-2", region: "eu_central", city: "Zurich", host: "dynamodb.eu-central-2.amazonaws.com" },
    Server { id: "eu-north-1", region: "eu_central", city: "Stockholm", host: "dynamodb.eu-north-1.amazonaws.com" },
    Server { id: "us-east-1", region: "us_east", city: "Virginia", host: "dynamodb.us-east-1.amazonaws.com" },
    Server { id: "us-east-2", region: "us_east", city: "Ohio", host: "dynamodb.us-east-2.amazonaws.com" },
    Server { id: "us-west-1", region: "us_west", city: "California", host: "dynamodb.us-west-1.amazonaws.com" },
    Server { id: "us-west-2", region: "us_west", city: "Oregon", host: "dynamodb.us-west-2.amazonaws.com" },
    Server { id: "ap-northeast-1", region: "asia", city: "Tokyo", host: "dynamodb.ap-northeast-1.amazonaws.com" },
    Server { id: "ap-northeast-2", region: "asia", city: "Seoul", host: "dynamodb.ap-northeast-2.amazonaws.com" },
    Server { id: "ap-southeast-1", region: "asia", city: "Singapore", host: "dynamodb.ap-southeast-1.amazonaws.com" },
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerResult {
    pub id: &'static str,
    pub region: &'static str,
    pub city: &'static str,
    pub host: &'static str,
    pub stats: Stats,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnosis {
    pub gateway: Option<Stats>,
    /// Triés par ping moyen croissant ; serveurs injoignables en dernier.
    pub servers: Vec<ServerResult>,
    /// Région conseillée (id), `None` si aucun serveur n'a répondu.
    pub recommended: Option<&'static str>,
}

/// Toutes les cibles mesurées en parallèle (~1 à 3 s selon la distance).
pub fn diagnose(gateway: Option<SocketAddr>) -> Diagnosis {
    let gw = gateway.map(|addr| thread::spawn(move || stats(&probe(&addr, SAMPLES, SAMPLE_GAP))));
    let handles: Vec<_> = SERVERS
        .iter()
        .map(|s| {
            let h = thread::spawn(move || {
                // Résolution DNS hors chronomètre ; échec = serveur injoignable (hors ligne).
                let addr = (s.host, 443).to_socket_addrs().ok().and_then(|mut a| a.find(SocketAddr::is_ipv4));
                let samples = addr.map(|a| probe(&a, SAMPLES, SAMPLE_GAP)).unwrap_or_else(|| vec![None; SAMPLES]);
                stats(&samples)
            });
            (s, h)
        })
        .collect();
    let mut servers: Vec<ServerResult> = handles
        .into_iter()
        .map(|(s, h)| ServerResult {
            id: s.id,
            region: s.region,
            city: s.city,
            host: s.host,
            stats: h.join().unwrap_or_else(|_| stats(&[])),
        })
        .collect();
    sort_results(&mut servers);
    let recommended = recommend(&servers);
    Diagnosis { gateway: gw.and_then(|h| h.join().ok()), servers, recommended }
}

pub fn sort_results(results: &mut [ServerResult]) {
    results.sort_by(|a, b| {
        let key = |r: &ServerResult| r.stats.avg.unwrap_or(f64::INFINITY);
        key(a).total_cmp(&key(b))
    });
}

/// Pénalité : chaque ms de gigue compte double, chaque % de perte vaut 5 ms.
fn score(s: &Stats) -> Option<f64> {
    Some(s.avg? + 2.0 * s.jitter.unwrap_or(0.0) + 5.0 * s.loss)
}

/// Région dont le meilleur serveur a le meilleur score.
pub fn recommend(results: &[ServerResult]) -> Option<&'static str> {
    results
        .iter()
        .filter_map(|r| score(&r.stats).map(|sc| (r.region, sc)))
        .min_by(|a, b| a.1.total_cmp(&b.1))
        .map(|(region, _)| region)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Bufferbloat {
    pub idle: Stats,
    pub loaded: Stats,
    /// Hausse du ping moyen sous charge (ms).
    pub increase: Option<f64>,
    pub grade: &'static str,
    pub download_mbps: f64,
}

/// Échelle de notation usuelle des tests de bufferbloat (hausse de latence sous charge).
pub fn grade(increase: f64) -> &'static str {
    match increase {
        x if x < 5.0 => "A+",
        x if x < 30.0 => "A",
        x if x < 60.0 => "B",
        x if x < 200.0 => "C",
        x if x < 400.0 => "D",
        _ => "F",
    }
}

const LOAD_URL: &str = "https://speed.cloudflare.com/__down?bytes=50000000";
const LOAD_STREAMS: usize = 4;
const LOAD_MAX: Duration = Duration::from_secs(6);
/// Plafond de données téléchargées pendant le test.
const LOAD_MAX_BYTES: u64 = 200_000_000;

/// Ping au repos, puis ping pendant que 4 téléchargements saturent la ligne (~10 s, ≤ 200 Mo).
pub fn bufferbloat() -> Result<Bufferbloat, AppError> {
    let target: SocketAddr = "1.1.1.1:443".parse().expect("adresse valide");
    let idle = stats(&probe(&target, SAMPLES, Duration::from_millis(100)));
    if idle.avg.is_none() {
        return Err(AppError::Io("hors ligne : le serveur de test ne répond pas".into()));
    }

    let stop = Arc::new(AtomicBool::new(false));
    let bytes = Arc::new(AtomicU64::new(0));
    let start = Instant::now();
    let loaders: Vec<_> = (0..LOAD_STREAMS)
        .map(|_| {
            let (stop, bytes) = (stop.clone(), bytes.clone());
            thread::spawn(move || download(&stop, &bytes, start))
        })
        .collect();

    // Laisse les téléchargements monter en débit avant de mesurer.
    thread::sleep(Duration::from_millis(1200));
    let loaded = stats(&probe(&target, SAMPLES, Duration::from_millis(250)));
    stop.store(true, Ordering::Relaxed);
    let elapsed = start.elapsed().as_secs_f64();
    for l in loaders {
        let _ = l.join();
    }

    let total = bytes.load(Ordering::Relaxed);
    if total < 1_000_000 {
        return Err(AppError::Io("serveur de test de charge injoignable (speed.cloudflare.com)".into()));
    }
    let increase = match (idle.avg, loaded.avg) {
        (Some(i), Some(l)) => Some((l - i).max(0.0)),
        _ => None,
    };
    // Aucune réponse sous charge = ligne totalement saturée.
    let grade = increase.map_or("F", grade);
    Ok(Bufferbloat { idle, loaded, increase, grade, download_mbps: total as f64 * 8.0 / elapsed / 1e6 })
}

fn download(stop: &AtomicBool, bytes: &AtomicU64, start: Instant) {
    let agent = net::agent(15);
    let mut buf = vec![0u8; 64 * 1024];
    let done = || stop.load(Ordering::Relaxed) || start.elapsed() > LOAD_MAX || bytes.load(Ordering::Relaxed) > LOAD_MAX_BYTES;
    while !done() {
        let Ok(resp) = agent.get(LOAD_URL).call() else { return };
        let mut reader = resp.into_body().into_reader();
        loop {
            if done() {
                return;
            }
            match reader.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    bytes.fetch_add(n as u64, Ordering::Relaxed);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(a: Option<f64>, b: f64) -> bool {
        a.is_some_and(|a| (a - b).abs() < 1e-9)
    }

    fn result(region: &'static str, samples: &[Option<f64>]) -> ServerResult {
        ServerResult { id: "x", region, city: "x", host: "x", stats: stats(samples) }
    }

    #[test]
    fn stats_min_avg_max() {
        let s = stats(&[Some(10.0), Some(20.0), Some(30.0)]);
        assert!(close(s.min, 10.0) && close(s.avg, 20.0) && close(s.max, 30.0));
        assert_eq!(s.loss, 0.0);
    }

    #[test]
    fn jitter_is_mean_of_consecutive_differences() {
        // |14-10| + |11-14| + |17-11| = 4 + 3 + 6 = 13, sur 3 écarts.
        let s = stats(&[Some(10.0), Some(14.0), Some(11.0), Some(17.0)]);
        assert!(close(s.jitter, 13.0 / 3.0));
        // Les pertes sont ignorées : écart entre les mesures reçues.
        let s = stats(&[Some(10.0), None, Some(12.0)]);
        assert!(close(s.jitter, 2.0));
        assert_eq!(stats(&[Some(10.0)]).jitter, None);
    }

    #[test]
    fn loss_percentage() {
        let s = stats(&[Some(10.0), None, None, Some(12.0)]);
        assert_eq!(s.loss, 50.0);
        let s = stats(&[None, None]);
        assert_eq!(s.loss, 100.0);
        assert_eq!(s.avg, None);
        assert_eq!(stats(&[]).loss, 100.0);
    }

    #[test]
    fn sort_puts_unreachable_last() {
        let mut r = vec![result("a", &[None]), result("b", &[Some(50.0)]), result("c", &[Some(20.0)])];
        sort_results(&mut r);
        assert_eq!(r.iter().map(|r| r.region).collect::<Vec<_>>(), ["c", "b", "a"]);
    }

    #[test]
    fn recommend_prefers_low_ping() {
        let r = [result("asia", &[Some(250.0), Some(250.0)]), result("eu_west", &[Some(20.0), Some(22.0)])];
        assert_eq!(recommend(&r), Some("eu_west"));
    }

    #[test]
    fn recommend_penalizes_loss_and_jitter() {
        // 15 ms mais 50 % de perte (score 265) contre 40 ms stables (score 40).
        let lossy = result("eu_west", &[Some(15.0), None, Some(15.0), None]);
        let stable = result("eu_central", &[Some(40.0), Some(40.0)]);
        assert_eq!(recommend(&[lossy, stable]), Some("eu_central"));
        // 20 ms avec 30 ms de gigue (score 80) contre 45 ms stables.
        let jittery = result("us_east", &[Some(5.0), Some(35.0), Some(5.0)]);
        let stable = result("us_west", &[Some(45.0), Some(45.0)]);
        assert_eq!(recommend(&[jittery, stable]), Some("us_west"));
    }

    #[test]
    fn recommend_none_when_offline() {
        assert_eq!(recommend(&[result("eu_west", &[None, None])]), None);
        assert_eq!(recommend(&[]), None);
    }

    #[test]
    fn grades() {
        assert_eq!(grade(2.0), "A+");
        assert_eq!(grade(20.0), "A");
        assert_eq!(grade(45.0), "B");
        assert_eq!(grade(150.0), "C");
        assert_eq!(grade(300.0), "D");
        assert_eq!(grade(900.0), "F");
    }

    #[test]
    fn parse_addr_rejects_hostnames() {
        assert!(parse_addr("192.168.1.1", 53).is_ok());
        assert!(parse_addr("example.com", 53).is_err());
    }

    #[test]
    fn adapter_from_powershell_json() {
        let raw: RawAdapter = serde_json::from_str(
            r#"{"name":"Wi-Fi","description":"Intel(R) Wi-Fi 6 AX201","medium":"Native 802.11","ndis":9,"speed":866700000,"ipv4":"192.168.1.20","gateway":""}"#,
        )
        .unwrap();
        let a = to_adapter(raw);
        assert!(a.wireless);
        assert_eq!(a.link_mbps, Some(866));
        assert_eq!(a.gateway, None);
        assert_eq!(a.gateway_port, None);
    }

    #[test]
    fn servers_unique_and_regions_known() {
        let mut ids: Vec<_> = SERVERS.iter().map(|s| s.id).collect();
        ids.sort();
        ids.dedup();
        assert_eq!(ids.len(), SERVERS.len());
        for s in SERVERS {
            assert!(["eu_west", "eu_central", "us_east", "us_west", "asia"].contains(&s.region), "{}", s.id);
        }
    }

    /// Mesure réelle (réseau requis) : cargo test live_network -- --ignored --nocapture
    #[test]
    #[ignore]
    fn live_network() {
        let a = adapter().unwrap();
        println!("{a:?}");
        let gw = a.and_then(|a| Some(parse_addr(&a.gateway?, a.gateway_port?).unwrap()));
        if let Some(addr) = gw {
            println!("ping passerelle : {:?}", ping(addr));
        }
        let d = diagnose(gw);
        println!("passerelle {:?}\nrecommandé {:?}", d.gateway, d.recommended);
        for s in &d.servers {
            println!("{:<15} {:?}", s.id, s.stats);
        }
        println!("{:?}", bufferbloat());
    }
}
