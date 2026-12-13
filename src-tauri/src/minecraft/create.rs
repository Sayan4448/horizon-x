//! Création d'une instance au format Prism/MultiMC à partir des métadonnées officielles de Prism
//! (meta.prismlauncher.org). Prism complète lui-même les dépendances (LWJGL…) au premier lancement.

use super::{LAUNCHERS, launchers::Kind};
use crate::{error::AppError, net};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::fs;

const META: &str = "https://meta.prismlauncher.org/v1";

#[derive(Debug, Deserialize)]
struct Index {
    versions: Vec<MetaVersion>,
}

#[derive(Debug, Deserialize)]
struct MetaVersion {
    version: String,
    #[serde(rename = "type", default)]
    kind: Option<String>,
    #[serde(default)]
    recommended: bool,
    #[serde(default)]
    requires: Vec<Requirement>,
}

#[derive(Debug, Deserialize)]
struct Requirement {
    uid: String,
    equals: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McVersion {
    pub version: String,
    pub recommended: bool,
}

/// Versions « release » de Minecraft, de la plus récente à la plus ancienne.
pub fn minecraft_versions() -> Result<Vec<McVersion>, AppError> {
    let index: Index = net::get_json(&format!("{META}/net.minecraft/index.json"))?;
    Ok(index
        .versions
        .into_iter()
        .filter(|v| v.kind.as_deref() == Some("release"))
        .map(|v| McVersion { version: v.version, recommended: v.recommended })
        .collect())
}

fn loader_uid(loader: &str) -> Option<&'static str> {
    match loader {
        "fabric" => Some("net.fabricmc.fabric-loader"),
        "quilt" => Some("org.quiltmc.quilt-loader"),
        "forge" => Some("net.minecraftforge"),
        "neoforge" => Some("net.neoforged"),
        _ => None,
    }
}

/// Version de chargeur compatible : Forge/NeoForge exigent une version de Minecraft précise,
/// Fabric/Quilt sont indépendants (l'« intermediary » fait le lien).
fn pick_loader_version(versions: &[MetaVersion], mc: &str, needs_match: bool) -> Option<String> {
    let compatible = |v: &&MetaVersion| {
        !needs_match || v.requires.iter().any(|r| r.uid == "net.minecraft" && r.equals.as_deref() == Some(mc))
    };
    versions
        .iter()
        .filter(compatible)
        .find(|v| v.recommended)
        .or_else(|| versions.iter().find(compatible))
        .map(|v| v.version.clone())
}

fn components(mc: &str, loader: &str, loader_version: Option<&str>) -> serde_json::Value {
    let mut list = vec![json!({ "uid": "net.minecraft", "version": mc, "important": true })];
    if matches!(loader, "fabric" | "quilt") {
        list.push(json!({ "uid": "net.fabricmc.intermediary", "version": mc, "dependencyOnly": true }));
    }
    if let (Some(uid), Some(v)) = (loader_uid(loader), loader_version) {
        list.push(json!({ "uid": uid, "version": v }));
    }
    json!({ "formatVersion": 1, "components": list })
}

/// Nom de dossier sûr pour Windows, rendu unique dans `dir`.
fn folder_for(name: &str, dir: &std::path::Path) -> String {
    let base: String = name
        .chars()
        .map(|c| if c.is_alphanumeric() || " ._-()".contains(c) { c } else { '_' })
        .collect::<String>()
        .trim()
        .trim_end_matches('.')
        .to_owned();
    let base = if base.is_empty() { "Instance".to_owned() } else { base };
    let mut candidate = base.clone();
    let mut n = 2;
    while dir.join(&candidate).exists() {
        candidate = format!("{base} ({n})");
        n += 1;
    }
    candidate
}

/// Crée l'instance puis ouvre le launcher : elle apparaît dans sa liste, prête à jouer.
pub fn create(launcher: &str, name: &str, mc: &str, loader: &str) -> Result<String, AppError> {
    let l = LAUNCHERS
        .iter()
        .find(|l| l.id == launcher && l.kind == Kind::MmcLike)
        .ok_or_else(|| AppError::Invalid(format!("création non prise en charge pour « {launcher} »")))?;
    let dir = l.instances_dir().ok_or_else(|| AppError::NotFound(format!("dossier d'instances de {}", l.name)))?;
    if name.trim().is_empty() || mc.trim().is_empty() {
        return Err(AppError::Invalid("nom et version requis".into()));
    }

    let loader_version = match loader_uid(loader) {
        Some(uid) => {
            let index: Index = net::get_json(&format!("{META}/{uid}/index.json"))?;
            let needs_match = matches!(loader, "forge" | "neoforge");
            Some(
                pick_loader_version(&index.versions, mc, needs_match)
                    .ok_or_else(|| AppError::NotFound(format!("aucune version de {loader} pour Minecraft {mc}")))?,
            )
        }
        None => None,
    };

    let folder = folder_for(name, &dir);
    let inst = dir.join(&folder);
    fs::create_dir_all(inst.join(r"minecraft\mods"))?;
    // Saut de ligne échappé : un nom ne doit pas pouvoir injecter d'autres clés dans le .cfg.
    let safe_name = name.trim().replace(['\r', '\n'], " ");
    fs::write(
        inst.join("instance.cfg"),
        format!("[General]\nConfigVersion=1.2\nInstanceType=OneSix\niconKey=default\nname={safe_name}\n"),
    )?;
    let pack = serde_json::to_string_pretty(&components(mc, loader, loader_version.as_deref()))
        .map_err(|e| AppError::Io(e.to_string()))?;
    fs::write(inst.join("mmc-pack.json"), pack)?;

    l.open(None)?;
    Ok(format!("{launcher}::{folder}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(version: &str, recommended: bool, mc: Option<&str>) -> MetaVersion {
        MetaVersion {
            version: version.into(),
            kind: None,
            recommended,
            requires: mc.map(|m| vec![Requirement { uid: "net.minecraft".into(), equals: Some(m.into()) }]).unwrap_or_default(),
        }
    }

    #[test]
    fn forge_version_must_match_minecraft() {
        let list = [v("52.0.1", false, Some("1.21.4")), v("47.4.0", true, Some("1.20.1")), v("47.3.9", false, Some("1.20.1"))];
        assert_eq!(pick_loader_version(&list, "1.20.1", true).as_deref(), Some("47.4.0"));
        assert_eq!(pick_loader_version(&list, "1.7.10", true), None);
    }

    #[test]
    fn fabric_takes_recommended_regardless_of_minecraft() {
        let list = [v("0.17.0-beta", false, None), v("0.16.9", true, None)];
        assert_eq!(pick_loader_version(&list, "1.21.1", false).as_deref(), Some("0.16.9"));
    }

    #[test]
    fn components_include_intermediary_for_fabric() {
        let c = components("1.21.1", "fabric", Some("0.16.9"));
        let uids: Vec<&str> = c["components"].as_array().unwrap().iter().map(|x| x["uid"].as_str().unwrap()).collect();
        assert_eq!(uids, ["net.minecraft", "net.fabricmc.intermediary", "net.fabricmc.fabric-loader"]);
        assert_eq!(components("1.21.1", "vanilla", None)["components"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn folder_names_are_safe_and_unique() {
        let dir = std::env::temp_dir().join("horizon_folder_test");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("Mon pack")).unwrap();
        assert_eq!(folder_for("Mon pack", &dir), "Mon pack (2)");
        assert_eq!(folder_for("a/b:c*", &dir), "a_b_c_");
        assert_eq!(folder_for("  ", &dir), "Instance");
        fs::remove_dir_all(&dir).unwrap();
    }
}
