use super::{Art, Game, Store, vdf};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
};
use winreg::{RegKey, enums::*};

/// Steamworks Common Redistributables : pas un jeu.
const IGNORED_APP_IDS: &[&str] = &["228980"];
const CDN: &str = "https://cdn.cloudflare.steamstatic.com/steam/apps";

pub fn scan() -> Vec<Game> {
    let Some(root) = steam_root() else {
        return Vec::new();
    };

    let mut libraries = vec![root.clone()];
    if let Ok(text) = fs::read_to_string(root.join(r"steamapps\libraryfolders.vdf")) {
        libraries.extend(
            vdf::pairs(&text)
                .into_iter()
                .filter(|(k, _)| k.eq_ignore_ascii_case("path"))
                .map(|(_, v)| PathBuf::from(v)),
        );
    }

    let cache = art_dir();
    let stats = play_stats(&root);
    libraries
        .iter()
        .flat_map(|lib| scan_library(lib))
        .map(|mut g| {
            let app_id = g.id.trim_start_matches("steam:").to_owned();
            g.art = art(&app_id, cache.as_deref());
            if let Some(&(minutes, last)) = stats.get(&app_id) {
                g.playtime_minutes = Some(minutes);
                g.last_played = (last > 0).then_some(last);
            }
            g
        })
        .collect()
}

/// appid -> (minutes jouées, dernier lancement), lus dans le `localconfig.vdf` du compte
/// Steam utilisé le plus récemment.
fn play_stats(root: &Path) -> HashMap<String, (u64, u64)> {
    let newest = fs::read_dir(root.join("userdata"))
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path().join(r"config\localconfig.vdf"))
        .filter_map(|p| Some((fs::metadata(&p).ok()?.modified().ok()?, p)))
        .max_by_key(|(t, _)| *t);
    let Some(text) = newest.and_then(|(_, p)| fs::read_to_string(p).ok()) else {
        return HashMap::new();
    };
    let root = vdf::parse(&text);
    let Some(apps) = root.path(&["UserLocalConfigStore", "Software", "Valve", "Steam", "apps"]) else {
        return HashMap::new();
    };
    let num = |node: &vdf::Vdf, key: &str| node.path(&[key]).and_then(vdf::Vdf::str).and_then(|s| s.parse().ok());
    apps.entries()
        .iter()
        .map(|(id, node)| (id.clone(), (num(node, "Playtime").unwrap_or(0), num(node, "LastPlayed").unwrap_or(0))))
        .collect()
}

/// Dossier d'installation de Steam, lu dans le registre.
pub(super) fn steam_root() -> Option<PathBuf> {
    if let Some(custom) = crate::settings::custom_path("steam").filter(|p| p.is_dir()) {
        return Some(custom);
    }
    let from = |hive, path, value| -> Option<PathBuf> {
        let s: String = RegKey::predef(hive).open_subkey(path).ok()?.get_value(value).ok()?;
        Some(PathBuf::from(s.replace('/', "\\")))
    };
    from(HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamPath")
        .or_else(|| from(HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath"))
        .filter(|p| p.is_dir())
}

/// Cache d'images du client Steam : `appcache\librarycache\<appid>\…`.
pub fn art_dir() -> Option<PathBuf> {
    steam_root().map(|r| r.join(r"appcache\librarycache")).filter(|p| p.is_dir())
}

/// Cherche `file` dans le dossier du jeu, puis un niveau plus bas (sous-dossiers hachés
/// des versions récentes de Steam).
fn local_file(dir: &Path, file: &str) -> Option<String> {
    let direct = dir.join(file);
    if direct.is_file() {
        return Some(direct.to_string_lossy().into_owned());
    }
    fs::read_dir(dir)
        .ok()?
        .flatten()
        .map(|e| e.path().join(file))
        .find(|p| p.is_file())
        .map(|p| p.to_string_lossy().into_owned())
}

fn art(app_id: &str, cache: Option<&Path>) -> Art {
    let dir = cache.map(|c| c.join(app_id));
    let candidates = |file: &str| -> Vec<String> {
        dir.as_deref()
            .and_then(|d| local_file(d, file))
            .into_iter()
            .chain([format!("{CDN}/{app_id}/{file}")])
            .collect()
    };
    Art {
        cover: candidates("library_600x900.jpg"),
        hero: candidates("library_hero.jpg"),
        logo: candidates("logo.png"),
    }
}

fn scan_library(library: &Path) -> Vec<Game> {
    let steamapps = library.join("steamapps");
    let Ok(entries) = fs::read_dir(&steamapps) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter(|e| {
            let name = e.file_name().to_string_lossy().to_lowercase();
            name.starts_with("appmanifest_") && name.ends_with(".acf")
        })
        .filter_map(|e| fs::read_to_string(e.path()).ok())
        .filter_map(|text| parse_manifest(&text, &steamapps))
        .collect()
}

fn parse_manifest(text: &str, steamapps: &Path) -> Option<Game> {
    let pairs = vdf::pairs(text);
    let app_id = vdf::get(&pairs, "appid")?;
    if IGNORED_APP_IDS.contains(&app_id) {
        return None;
    }
    Some(Game {
        id: format!("steam:{app_id}"),
        name: vdf::get(&pairs, "name")?.to_owned(),
        store: Store::Steam,
        install_dir: steamapps.join("common").join(vdf::get(&pairs, "installdir")?),
        launch_uri: format!("steam://rungameid/{app_id}"),
        art: Art::default(),
        playtime_minutes: None,
        last_played: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_game_from_manifest() {
        let text = "\"AppState\"\n{\n\t\"appid\"\t\t\"730\"\n\t\"name\"\t\t\"Counter-Strike 2\"\n\t\"installdir\"\t\t\"CS2\"\n}";
        let g = parse_manifest(text, Path::new(r"D:\SteamLibrary\steamapps")).unwrap();
        assert_eq!(g.id, "steam:730");
        assert_eq!(g.launch_uri, "steam://rungameid/730");
        assert_eq!(g.install_dir, Path::new(r"D:\SteamLibrary\steamapps\common\CS2"));
    }

    #[test]
    fn skips_redistributables() {
        let text = "\"appid\" \"228980\"\n\"name\" \"Steamworks Common Redistributables\"\n\"installdir\" \"x\"";
        assert!(parse_manifest(text, Path::new("x")).is_none());
    }

    #[test]
    fn art_prefers_local_cache_then_cdn() {
        let cache = std::env::temp_dir().join("launcher_art_test");
        let _ = fs::remove_dir_all(&cache);
        fs::create_dir_all(cache.join(r"42\abc123")).unwrap();
        fs::write(cache.join(r"42\abc123\library_600x900.jpg"), b"x").unwrap();

        let a = art("42", Some(&cache));
        assert!(a.cover[0].ends_with(r"42\abc123\library_600x900.jpg"));
        assert_eq!(a.cover[1], format!("{CDN}/42/library_600x900.jpg"));
        assert_eq!(a.hero, [format!("{CDN}/42/library_hero.jpg")]);
        fs::remove_dir_all(&cache).unwrap();
    }
}
