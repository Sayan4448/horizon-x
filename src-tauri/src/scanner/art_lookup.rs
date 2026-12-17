//! Recherche de jaquettes, bannières et logos pour les jeux hors Steam (via l'API publique Steam Store
//! avec cache disque local, tout en conservant toujours l'icône extraite de l'exécutable en repli).

use super::{Art, Game, Store};
use crate::net;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::HashMap,
    fs,
    path::PathBuf,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

const CDN: &str = "https://cdn.cloudflare.steamstatic.com/steam/apps";
const NEGATIVE_TTL_SECS: u64 = 3 * 24 * 3600;
const MAX_LOOKUPS_PER_SCAN: usize = 10;

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CachedEntry {
    app_id: Option<String>,
    ts: u64,
}

fn cache_file() -> PathBuf {
    let dir = crate::settings::data_dir().join("cache");
    let _ = fs::create_dir_all(&dir);
    dir.join("steam_art_cache.json")
}

fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn load_cache() -> HashMap<String, CachedEntry> {
    fs::read_to_string(cache_file())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_cache(map: &HashMap<String, CachedEntry>) {
    if let Ok(json) = serde_json::to_string_pretty(map) {
        let f = cache_file();
        let tmp = f.with_extension("json.tmp");
        if fs::write(&tmp, json).is_ok() {
            let _ = fs::rename(tmp, f);
        }
    }
}

/// Nettoie le nom d'un exécutable/raccourci pour améliorer la recherche de jaquette.
pub fn clean_title(raw: &str) -> String {
    let mut s = raw.replace(['_', '.'], " ");
    for suffix in ["-Win64-Shipping", "-win64-shipping", "-Win32-Shipping", "-win32-shipping"] {
        s = s.replace(suffix, " ");
    }
    // Retire les mentions entre crochets/parenthèses (repacks, versions, architectures…).
    for (open, close) in [('[', ']'), ('(', ')')] {
        while let Some(a) = s.find(open) {
            if let Some(rel_b) = s[a..].find(close) {
                s.replace_range(a..=a + rel_b, " ");
            } else {
                break;
            }
        }
    }
    let noise = [
        "win64-shipping",
        "win32-shipping",
        "shipping",
        "win64",
        "win32",
        "x64",
        "x86",
        "dx11",
        "dx12",
        "vulkan",
        "launcher",
        "shortcut",
    ];
    let tokens: Vec<String> = s
        .split_whitespace()
        .filter(|w| {
            let low = w.to_lowercase();
            !noise.contains(&low.as_str())
                && !(low.starts_with('v') && low[1..].chars().next().is_some_and(|c| c.is_ascii_digit()))
        })
        .map(str::to_owned)
        .collect();
    let joined = tokens.join(" ");
    if joined.is_empty() { raw.trim().to_owned() } else { joined }
}

fn normalize(s: &str) -> Vec<String> {
    s.to_lowercase()
        .replace('\'', "")
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(str::to_owned)
        .collect()
}

fn good_match(query: &str, candidate: &str) -> bool {
    let q = normalize(query);
    let c = normalize(candidate);
    if q.is_empty() || c.is_empty() {
        return false;
    }
    if q == c {
        return true;
    }
    let q_joined = q.join(" ");
    let c_joined = c.join(" ");
    if c_joined.contains(&q_joined) || q_joined.contains(&c_joined) {
        return q.len().min(c.len()) * 2 >= q.len().max(c.len());
    }
    let hits = q.iter().filter(|w| c.contains(w)).count();
    hits * 4 >= q.len() * 3 && hits * 4 >= c.len() * 3
}

fn url_encode(s: &str) -> String {
    let mut out = String::new();
    for b in s.as_bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(*b as char),
            b' ' => out.push('+'),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

fn query_steam(clean_name: &str) -> Option<String> {
    let url = format!("https://store.steampowered.com/api/storesearch/?term={}&l=english&cc=US", url_encode(clean_name));
    let mut resp = net::agent(3).get(&url).call().ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let json: Value = resp.body_mut().read_json().ok()?;
    let items = json["items"].as_array()?;
    for item in items.iter().take(5) {
        let Some(name) = item["name"].as_str() else { continue };
        if good_match(clean_name, name) {
            if let Some(id) = item["id"].as_u64() {
                return Some(id.to_string());
            }
        }
    }
    None
}

fn apply_steam_art(art: &mut Art, app_id: &str) {
    let cover_url = format!("{CDN}/{app_id}/library_600x900.jpg");
    let header_url = format!("{CDN}/{app_id}/header.jpg");
    let hero_url = format!("{CDN}/{app_id}/library_hero.jpg");
    let logo_url = format!("{CDN}/{app_id}/logo.png");
    if !art.cover.contains(&cover_url) {
        art.cover.insert(0, cover_url);
    }
    if !art.cover.contains(&header_url) {
        let pos = art.cover.len().min(1);
        art.cover.insert(pos, header_url);
    }
    if !art.hero.contains(&hero_url) {
        art.hero.insert(0, hero_url);
    }
    if !art.logo.contains(&logo_url) {
        art.logo.insert(0, logo_url);
    }
}

/// Complète les visuels des jeux locaux / hors Steam avec recherche Steam + cache.
pub fn populate_missing_art(games: &mut [Game]) {
    let now = now_secs();
    let cache = Mutex::new(load_cache());
    let mut to_lookup: Vec<(usize, String, String)> = Vec::new();

    for (idx, g) in games.iter_mut().enumerate() {
        if g.store != Store::Local {
            continue;
        }
        let cleaned = clean_title(&g.name);
        let key = cleaned.to_lowercase();
        let cached = cache.lock().ok().and_then(|c| c.get(&key).cloned());
        match cached {
            Some(entry) => {
                if let Some(id) = entry.app_id {
                    apply_steam_art(&mut g.art, &id);
                } else if now.saturating_sub(entry.ts) >= NEGATIVE_TTL_SECS && to_lookup.len() < MAX_LOOKUPS_PER_SCAN {
                    to_lookup.push((idx, key, cleaned));
                }
            }
            None if to_lookup.len() < MAX_LOOKUPS_PER_SCAN => {
                to_lookup.push((idx, key, cleaned));
            }
            None => {}
        }
    }

    if to_lookup.is_empty() {
        return;
    }

    let results: Vec<(usize, String, Option<String>)> = std::thread::scope(|s| {
        let handles: Vec<_> = to_lookup
            .into_iter()
            .map(|(idx, key, cleaned)| {
                s.spawn(move || {
                    let app_id = query_steam(&cleaned);
                    (idx, key, app_id)
                })
            })
            .collect();
        handles.into_iter().filter_map(|h| h.join().ok()).collect()
    });

    if let Ok(mut map) = cache.lock() {
        for (idx, key, app_id) in results {
            map.insert(key, CachedEntry { app_id: app_id.clone(), ts: now });
            if let Some(id) = app_id {
                apply_steam_art(&mut games[idx].art, &id);
            }
        }
        save_cache(&map);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cleans_and_matches_game_titles() {
        assert_eq!(clean_title("Cyberpunk_2077-Win64-Shipping (v2.1)"), "Cyberpunk 2077");
        assert_eq!(clean_title("Hollow.Knight [GOG]"), "Hollow Knight");
        assert!(good_match("Hollow Knight", "Hollow Knight"));
        assert!(good_match("Cyberpunk 2077", "Cyberpunk 2077"));
        assert!(!good_match("Calculator", "Cyberpunk 2077"));
    }
}
