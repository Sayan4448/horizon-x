use super::{Art, Game, Store};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Deserialize;
use std::{collections::HashMap, env, fs, path::PathBuf};

/// Manifeste `.item` écrit par l'Epic Games Launcher (champs utiles seulement).
#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Item {
    display_name: String,
    install_location: PathBuf,
    app_name: String,
    main_game_app_name: Option<String>,
    catalog_namespace: String,
    catalog_item_id: String,
    #[serde(rename = "bIsIncompleteInstall", default)]
    incomplete: bool,
}

/// Entrée du cache catalogue local (`catcache.bin`, JSON encodé en base64).
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CatalogItem {
    id: String,
    #[serde(default)]
    key_images: Vec<KeyImage>,
}

#[derive(Deserialize)]
struct KeyImage {
    #[serde(rename = "type")]
    kind: String,
    url: String,
}

fn data_dir() -> PathBuf {
    let program_data = env::var_os("PROGRAMDATA").unwrap_or_else(|| r"C:\ProgramData".into());
    PathBuf::from(program_data).join(r"Epic\EpicGamesLauncher\Data")
}

pub fn scan() -> Vec<Game> {
    let Ok(entries) = fs::read_dir(data_dir().join("Manifests")) else {
        return Vec::new();
    };
    let catalog = fs::read(data_dir().join(r"Catalog\catcache.bin"))
        .map(|b| parse_catalog(&b))
        .unwrap_or_default();
    entries
        .flatten()
        .filter(|e| e.path().extension().is_some_and(|x| x.eq_ignore_ascii_case("item")))
        .filter_map(|e| fs::read_to_string(e.path()).ok())
        .filter_map(|text| parse_item(&text, &catalog))
        .collect()
}

/// catalogItemId -> visuels.
fn parse_catalog(raw: &[u8]) -> HashMap<String, Art> {
    let text: Vec<u8> = raw.iter().copied().filter(|b| !b.is_ascii_whitespace()).collect();
    let Ok(json) = STANDARD.decode(text) else { return HashMap::new() };
    let Ok(items) = serde_json::from_slice::<Vec<CatalogItem>>(&json) else { return HashMap::new() };
    items
        .into_iter()
        .map(|item| {
            let pick = |kinds: &[&str]| -> Vec<String> {
                kinds
                    .iter()
                    .filter_map(|k| item.key_images.iter().find(|i| i.kind == *k))
                    .map(|i| i.url.clone())
                    .collect()
            };
            let art = Art {
                cover: pick(&["DieselGameBoxTall", "OfferImageTall", "Thumbnail"]),
                hero: pick(&["DieselGameBox", "OfferImageWide", "DieselStoreFrontWide"]),
                logo: pick(&["DieselGameBoxLogo"]),
            };
            (item.id, art)
        })
        .collect()
}

fn parse_item(text: &str, catalog: &HashMap<String, Art>) -> Option<Game> {
    let item: Item = serde_json::from_str(text).ok()?;
    // Les DLC ont un MainGameAppName différent de leur AppName.
    let is_dlc = item.main_game_app_name.as_deref().is_some_and(|main| main != item.app_name);
    if item.incomplete || is_dlc {
        return None;
    }
    Some(Game {
        id: format!("epic:{}", item.app_name),
        launch_uri: format!(
            "com.epicgames.launcher://apps/{}%3A{}%3A{}?action=launch&silent=true",
            item.catalog_namespace, item.catalog_item_id, item.app_name
        ),
        art: catalog.get(&item.catalog_item_id).cloned().unwrap_or_default(),
        name: item.display_name,
        store: Store::Epic,
        install_dir: item.install_location,
        playtime_minutes: None,
        last_played: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const ITEM: &str = r#"{
        "FormatVersion": 0,
        "DisplayName": "Rocket League",
        "InstallLocation": "C:\\Program Files\\Epic Games\\rocketleague",
        "LaunchExecutable": "Binaries/Win64/RocketLeague.exe",
        "AppName": "Sugar",
        "MainGameAppName": "Sugar",
        "CatalogNamespace": "9773aa1aa54f4f7b80e44bef04986cea",
        "CatalogItemId": "530145df28a24424923f5828cc9031a1",
        "bIsIncompleteInstall": false
    }"#;

    #[test]
    fn builds_game_from_item() {
        let g = parse_item(ITEM, &HashMap::new()).unwrap();
        assert_eq!(g.id, "epic:Sugar");
        assert_eq!(g.name, "Rocket League");
        assert_eq!(
            g.launch_uri,
            "com.epicgames.launcher://apps/9773aa1aa54f4f7b80e44bef04986cea%3A530145df28a24424923f5828cc9031a1%3ASugar?action=launch&silent=true"
        );
    }

    #[test]
    fn skips_dlc_and_incomplete() {
        let none = HashMap::new();
        assert!(parse_item(&ITEM.replace("\"MainGameAppName\": \"Sugar\"", "\"MainGameAppName\": \"Other\""), &none).is_none());
        assert!(parse_item(&ITEM.replace("\"bIsIncompleteInstall\": false", "\"bIsIncompleteInstall\": true"), &none).is_none());
    }

    #[test]
    fn reads_art_from_catalog_cache() {
        let json = r#"[{"id":"530145df28a24424923f5828cc9031a1","namespace":"x","keyImages":[
            {"type":"DieselGameBox","url":"https://cdn1.epicgames.com/wide.jpg"},
            {"type":"DieselGameBoxTall","url":"https://cdn1.epicgames.com/tall.jpg"}]}]"#;
        let catalog = parse_catalog(STANDARD.encode(json).as_bytes());
        let g = parse_item(ITEM, &catalog).unwrap();
        assert_eq!(g.art.cover, ["https://cdn1.epicgames.com/tall.jpg"]);
        assert_eq!(g.art.hero, ["https://cdn1.epicgames.com/wide.jpg"]);
    }
}
