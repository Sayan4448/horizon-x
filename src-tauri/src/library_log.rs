//! Journal des lancements faits depuis Horizon X (id de jeu -> horodatage Unix),
//! utilisé pour « À la une » quand le store ne fournit pas sa propre date.

use std::{
    collections::HashMap,
    fs,
    time::{SystemTime, UNIX_EPOCH},
};

fn file() -> std::path::PathBuf {
    crate::settings::data_dir().join("launches.json")
}

pub fn load() -> HashMap<String, u64> {
    fs::read_to_string(file()).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

pub fn record(id: &str) {
    let mut log = load();
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    log.insert(id.to_owned(), now);
    if let Ok(json) = serde_json::to_string(&log) {
        let _ = fs::write(file(), json);
    }
}
