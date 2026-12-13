//! Détection des 7 launchers Minecraft et lecture de leurs instances.

use super::{Instance, LauncherInfo, count_mods};
use crate::{error::AppError, settings, sys};
use serde_json::Value;
use std::{
    env, fs,
    path::{Path, PathBuf},
};

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Kind {
    /// Prism Launcher et MultiMC partagent le même format d'instance.
    MmcLike,
    CurseForge,
    Modrinth,
    AtLauncher,
    Official,
    Lunar,
}

pub struct Launcher {
    pub id: &'static str,
    pub name: &'static str,
    pub kind: Kind,
}

pub const LAUNCHERS: &[Launcher] = &[
    Launcher { id: "prism", name: "Prism Launcher", kind: Kind::MmcLike },
    Launcher { id: "curseforge", name: "CurseForge", kind: Kind::CurseForge },
    Launcher { id: "modrinth", name: "Modrinth App", kind: Kind::Modrinth },
    Launcher { id: "atlauncher", name: "ATLauncher", kind: Kind::AtLauncher },
    Launcher { id: "official", name: "Launcher officiel", kind: Kind::Official },
    Launcher { id: "lunar", name: "Lunar Client", kind: Kind::Lunar },
    Launcher { id: "multimc", name: "MultiMC", kind: Kind::MmcLike },
];

/// Application « Minecraft Launcher » du Microsoft Store / Xbox.
const OFFICIAL_AUMID: &str = "Microsoft.4297127D64EC6_8wekyb3d8bbwe!Minecraft";

fn env_dir(var: &str) -> PathBuf {
    PathBuf::from(env::var_os(var).unwrap_or_default())
}

fn first_existing(paths: impl IntoIterator<Item = PathBuf>) -> Option<PathBuf> {
    paths.into_iter().find(|p| p.exists())
}

impl Launcher {
    pub fn data_dir(&self) -> Option<PathBuf> {
        if let Some(custom) = settings::custom_path(self.id).filter(|p| p.is_dir()) {
            return Some(custom);
        }
        let (appdata, home) = (env_dir("APPDATA"), env_dir("USERPROFILE"));
        let candidates = match self.id {
            "prism" => vec![appdata.join("PrismLauncher")],
            "curseforge" => vec![home.join(r"curseforge\minecraft\Instances")],
            "modrinth" => vec![appdata.join("ModrinthApp"), appdata.join("com.modrinth.theseus")],
            "atlauncher" => vec![appdata.join("ATLauncher")],
            "official" => vec![appdata.join(".minecraft")],
            "lunar" => vec![home.join(".lunarclient")],
            // MultiMC est portable : uniquement via un chemin personnalisé.
            _ => vec![],
        };
        first_existing(candidates)
    }

    pub fn exe(&self) -> Option<PathBuf> {
        let (local, pf, pf86) = (env_dir("LOCALAPPDATA"), env_dir("ProgramFiles"), env_dir("ProgramFiles(x86)"));
        let data = self.data_dir();
        let in_data = |name: &str| data.as_ref().map(|d| d.join(name));
        let candidates: Vec<PathBuf> = match self.id {
            "prism" => [
                Some(local.join(r"Programs\PrismLauncher\prismlauncher.exe")),
                Some(pf.join(r"PrismLauncher\prismlauncher.exe")),
                in_data("prismlauncher.exe"),
            ]
            .into_iter()
            .flatten()
            .collect(),
            "multimc" => in_data("MultiMC.exe").into_iter().collect(),
            "curseforge" => vec![local.join(r"Programs\CurseForge Windows\CurseForge.exe")],
            "modrinth" => vec![local.join(r"Modrinth App\Modrinth App.exe"), pf.join(r"Modrinth App\Modrinth App.exe")],
            "atlauncher" => in_data("ATLauncher.exe").into_iter().collect(),
            "official" => vec![pf86.join(r"Minecraft Launcher\MinecraftLauncher.exe")],
            "lunar" => vec![local.join(r"Programs\Lunar Client\Lunar Client.exe")],
            _ => vec![],
        };
        first_existing(candidates)
    }

    pub fn info(&self) -> LauncherInfo {
        let exe = self.exe();
        let data_dir = self.data_dir();
        LauncherInfo {
            id: self.id,
            name: self.name,
            // Le launcher officiel peut venir du Store (pas d'exe connu) : son dossier suffit.
            installed: exe.is_some() || (self.kind == Kind::Official && data_dir.is_some()),
            data_dir,
            exe,
            can_create: self.kind == Kind::MmcLike,
            can_launch_instance: matches!(self.kind, Kind::MmcLike | Kind::AtLauncher),
        }
    }

    pub fn instances(&self) -> Vec<Instance> {
        let Some(data) = self.data_dir() else { return Vec::new() };
        let mut list = match self.kind {
            Kind::MmcLike => self.instances_dir().map(|d| mmc_instances(self.id, &d)).unwrap_or_default(),
            Kind::CurseForge => curseforge_instances(&data),
            Kind::Modrinth => modrinth_instances(&data),
            Kind::AtLauncher => atlauncher_instances(&data),
            Kind::Official => official_instances(&data),
            Kind::Lunar => lunar_instances(&data),
        };
        for i in &mut list {
            i.mods_count = count_mods(&i.mods_dir);
        }
        list
    }

    /// Ouvre le launcher, et lance directement `instance` quand il le permet.
    pub fn open(&self, instance: Option<&Instance>) -> Result<(), AppError> {
        let Some(exe) = self.exe() else {
            if self.kind == Kind::Official {
                sys::command("explorer.exe").arg(format!("shell:AppsFolder\\{OFFICIAL_AUMID}")).spawn()?;
                return Ok(());
            }
            return Err(AppError::NotFound(format!("{} n'est pas installé", self.name)));
        };
        let mut cmd = sys::command(&exe.to_string_lossy());
        if let Some(dir) = exe.parent() {
            cmd.current_dir(dir);
        }
        if let Some(inst) = instance.filter(|_| matches!(self.kind, Kind::MmcLike | Kind::AtLauncher)) {
            cmd.args(["--launch", &inst.folder]);
        }
        cmd.spawn()?;
        Ok(())
    }

    /// Dossier où créer les instances (Prism/MultiMC).
    pub fn instances_dir(&self) -> Option<PathBuf> {
        let data = self.data_dir()?;
        let cfg = ["prismlauncher.cfg", "multimc.cfg"].iter().find_map(|f| fs::read_to_string(data.join(f)).ok());
        let dir = cfg
            .as_deref()
            .and_then(|c| ini_get(c, "InstanceDir"))
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("instances"));
        Some(if dir.is_absolute() { dir } else { data.join(dir) })
    }
}

/// Valeur `clé=valeur` d'un fichier .cfg/.ini (sections ignorées).
pub fn ini_get(text: &str, key: &str) -> Option<String> {
    text.lines().find_map(|l| {
        let (k, v) = l.split_once('=')?;
        (k.trim() == key).then(|| v.trim().to_owned())
    })
}

fn read_json(path: &Path) -> Option<Value> {
    serde_json::from_str(&fs::read_to_string(path).ok()?).ok()
}

fn subdirs(dir: &Path) -> Vec<PathBuf> {
    fs::read_dir(dir)
        .map(|e| e.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect())
        .unwrap_or_default()
}

fn folder_name(p: &Path) -> String {
    p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

fn capitalize_loader(raw: &str) -> String {
    match raw.to_ascii_lowercase().as_str() {
        "fabric" => "Fabric".into(),
        "quilt" => "Quilt".into(),
        "forge" => "Forge".into(),
        "neoforge" => "NeoForge".into(),
        "vanilla" | "" => "Vanilla".into(),
        other => other.into(),
    }
}

/// `2025-03-14T18:22:05...` -> secondes Unix (UTC). Dates avant 1970 (ex. `0001-01-01`) : None.
pub fn iso_to_unix(s: &str) -> Option<u64> {
    let (y, m, d) = (s.get(0..4)?.parse::<i64>().ok()?, s.get(5..7)?.parse::<i64>().ok()?, s.get(8..10)?.parse::<i64>().ok()?);
    let (hh, mm, ss) = (
        s.get(11..13).and_then(|v| v.parse::<i64>().ok()).unwrap_or(0),
        s.get(14..16).and_then(|v| v.parse::<i64>().ok()).unwrap_or(0),
        s.get(17..19).and_then(|v| v.parse::<i64>().ok()).unwrap_or(0),
    );
    // Jours depuis l'époque Unix (algorithme « days from civil » de H. Hinnant).
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146097 + doe - 719468;
    let t = days * 86400 + hh * 3600 + mm * 60 + ss;
    (t > 0).then_some(t as u64)
}

fn mmc_instances(launcher: &'static str, dir: &Path) -> Vec<Instance> {
    subdirs(dir)
        .into_iter()
        .filter_map(|inst| {
            let cfg = fs::read_to_string(inst.join("instance.cfg")).ok()?;
            let folder = folder_name(&inst);
            let pack = read_json(&inst.join("mmc-pack.json"));
            let components = pack.as_ref().and_then(|p| p["components"].as_array().cloned()).unwrap_or_default();
            let version_of = |uid: &str| {
                components.iter().find(|c| c["uid"] == uid).and_then(|c| c["version"].as_str().map(str::to_owned))
            };
            let loader = [
                ("net.fabricmc.fabric-loader", "Fabric"),
                ("org.quiltmc.quilt-loader", "Quilt"),
                ("net.neoforged", "NeoForge"),
                ("net.minecraftforge", "Forge"),
            ]
            .iter()
            .find_map(|(uid, label)| version_of(uid).map(|v| format!("{label} {v}")))
            .unwrap_or_else(|| "Vanilla".into());
            let game_dir = [".minecraft", "minecraft"].iter().map(|d| inst.join(d)).find(|p| p.is_dir()).unwrap_or(inst.join("minecraft"));
            Some(Instance {
                id: format!("{launcher}::{folder}"),
                launcher,
                name: ini_get(&cfg, "name").filter(|n| !n.is_empty()).unwrap_or_else(|| folder.clone()),
                folder,
                mc_version: version_of("net.minecraft"),
                loader: Some(loader),
                mods_dir: game_dir.join("mods"),
                game_dir,
                mods_count: 0,
                last_played: ini_get(&cfg, "lastLaunchTime").and_then(|v| v.parse::<u64>().ok()).filter(|&t| t > 0).map(|ms| ms / 1000),
            })
        })
        .collect()
}

fn curseforge_instances(data: &Path) -> Vec<Instance> {
    subdirs(data)
        .into_iter()
        .filter_map(|inst| {
            let json = read_json(&inst.join("minecraftinstance.json"))?;
            let folder = folder_name(&inst);
            // ex. « neoforge-21.1.265 »
            let loader = json["baseModLoader"]["name"].as_str().map(|raw| match raw.split_once('-') {
                Some((kind, ver)) => format!("{} {ver}", capitalize_loader(kind)),
                None => capitalize_loader(raw),
            });
            Some(Instance {
                id: format!("curseforge::{folder}"),
                launcher: "curseforge",
                name: json["name"].as_str().unwrap_or(&folder).to_owned(),
                folder,
                mc_version: json["gameVersion"].as_str().map(str::to_owned),
                loader: loader.or(Some("Vanilla".into())),
                mods_dir: inst.join("mods"),
                game_dir: inst.clone(),
                mods_count: 0,
                last_played: json["lastPlayed"].as_str().and_then(iso_to_unix),
            })
        })
        .collect()
}

fn modrinth_instances(data: &Path) -> Vec<Instance> {
    let profiles = data.join("profiles");
    let make = |path: String, name: String, version: Option<String>, loader: Option<String>, last: Option<u64>| {
        let game_dir = profiles.join(&path);
        Instance {
            id: format!("modrinth::{path}"),
            launcher: "modrinth",
            folder: path,
            name,
            mc_version: version,
            loader,
            mods_dir: game_dir.join("mods"),
            game_dir,
            mods_count: 0,
            last_played: last,
        }
    };
    let from_db = || -> rusqlite::Result<Vec<Instance>> {
        let uri = format!("file:{}?mode=ro", data.join("app.db").display());
        let db = rusqlite::Connection::open_with_flags(
            uri,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_URI,
        )?;
        let mut stmt = db.prepare(
            "SELECT i.path, i.name, i.last_played, c.game_version, c.loader, c.loader_version
             FROM instances i LEFT JOIN instance_content_sets c ON c.id = i.applied_content_set_id",
        )?;
        let rows = stmt.query_map([], |r| {
            let loader: Option<String> = r.get(4)?;
            let loader_version: Option<String> = r.get(5)?;
            Ok(make(
                r.get(0)?,
                r.get(1)?,
                r.get(3)?,
                loader.map(|l| format!("{} {}", capitalize_loader(&l), loader_version.unwrap_or_default()).trim().to_owned()),
                r.get::<_, Option<i64>>(2)?.filter(|&t| t > 0).map(|t| t as u64),
            ))
        })?;
        rows.collect()
    };
    match from_db() {
        Ok(list) if !list.is_empty() => list,
        // Ancien format ou base verrouillée : dossiers de profils seuls.
        _ => subdirs(&profiles).into_iter().map(|p| make(folder_name(&p), folder_name(&p), None, None, None)).collect(),
    }
}

fn atlauncher_instances(data: &Path) -> Vec<Instance> {
    subdirs(&data.join("instances"))
        .into_iter()
        .filter_map(|inst| {
            let json = read_json(&inst.join("instance.json"))?;
            let folder = folder_name(&inst);
            let l = &json["launcher"];
            let loader = match (l["loaderVersion"]["type"].as_str(), l["loaderVersion"]["version"].as_str()) {
                (Some(t), Some(v)) => format!("{} {v}", capitalize_loader(t)),
                _ => "Vanilla".into(),
            };
            Some(Instance {
                id: format!("atlauncher::{folder}"),
                launcher: "atlauncher",
                name: l["name"].as_str().unwrap_or(&folder).to_owned(),
                folder,
                mc_version: json["id"].as_str().map(str::to_owned),
                loader: Some(loader),
                mods_dir: inst.join("mods"),
                game_dir: inst.clone(),
                mods_count: 0,
                // Selon la version d'ATLauncher : millisecondes Unix ou date ISO.
                last_played: l["lastPlayed"].as_u64().map(|ms| ms / 1000).or_else(|| l["lastPlayed"].as_str().and_then(iso_to_unix)).filter(|&t| t > 0),
            })
        })
        .collect()
}

fn official_instances(data: &Path) -> Vec<Instance> {
    let Some(json) = read_json(&data.join("launcher_profiles.json")) else { return Vec::new() };
    let Some(profiles) = json["profiles"].as_object() else { return Vec::new() };
    profiles
        .iter()
        .map(|(key, p)| {
            let version = p["lastVersionId"].as_str().unwrap_or("latest-release");
            let name = match (p["name"].as_str().filter(|n| !n.is_empty()), p["type"].as_str()) {
                (Some(n), _) => n.to_owned(),
                (None, Some("latest-snapshot")) => "Dernier snapshot".into(),
                _ => "Dernière version".into(),
            };
            let lower = version.to_ascii_lowercase();
            let loader = ["neoforge", "forge", "fabric", "quilt"]
                .iter()
                .find(|l| lower.contains(*l))
                .map_or("Vanilla".into(), |l| capitalize_loader(l));
            let game_dir = p["gameDir"].as_str().map(PathBuf::from).unwrap_or_else(|| data.to_path_buf());
            Instance {
                id: format!("official::{key}"),
                launcher: "official",
                folder: key.clone(),
                name,
                mc_version: Some(match version {
                    "latest-release" => "dernière".into(),
                    "latest-snapshot" => "snapshot".into(),
                    v => v.split('-').next().unwrap_or(v).to_owned(),
                }),
                loader: Some(loader),
                mods_dir: game_dir.join("mods"),
                game_dir,
                mods_count: 0,
                last_played: p["lastUsed"].as_str().and_then(iso_to_unix),
            }
        })
        .collect()
}

fn lunar_instances(data: &Path) -> Vec<Instance> {
    subdirs(&data.join("profiles"))
        .into_iter()
        .map(|profile| {
            let folder = folder_name(&profile);
            // mods/fabric-1.21.11 -> Fabric, 1.21.11
            let sub = subdirs(&profile.join("mods")).into_iter().next();
            let (loader, version) = sub
                .as_ref()
                .map(|s| folder_name(s))
                .and_then(|n| n.split_once('-').map(|(l, v)| (capitalize_loader(l), v.to_owned())))
                .map_or((None, None), |(l, v)| (Some(l), Some(v)));
            Instance {
                id: format!("lunar::{folder}"),
                launcher: "lunar",
                name: format!("Lunar {folder}"),
                folder,
                mc_version: version,
                loader,
                mods_dir: sub.unwrap_or(profile.join("mods")),
                game_dir: profile,
                mods_count: 0,
                last_played: None,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn iso_dates() {
        assert_eq!(iso_to_unix("1970-01-02T00:00:00Z"), Some(86400));
        assert_eq!(iso_to_unix("2024-02-29T12:00:00"), Some(1_709_208_000));
        assert_eq!(iso_to_unix("0001-01-01T00:00:00"), None);
    }

    #[test]
    fn ini_values() {
        let cfg = "[General]\nname=Mon pack\nInstanceDir=D:\\MC\\instances\n";
        assert_eq!(ini_get(cfg, "name").as_deref(), Some("Mon pack"));
        assert_eq!(ini_get(cfg, "InstanceDir").as_deref(), Some(r"D:\MC\instances"));
        assert_eq!(ini_get(cfg, "absent"), None);
    }

    #[test]
    fn reads_prism_instance_layout() {
        let root = env::temp_dir().join("horizon_mmc_test");
        let _ = fs::remove_dir_all(&root);
        let inst = root.join(r"instances\Pack A");
        fs::create_dir_all(inst.join(r"minecraft\mods")).unwrap();
        fs::write(inst.join("instance.cfg"), "[General]\nname=Pack A\nlastLaunchTime=1700000000000\n").unwrap();
        fs::write(
            inst.join("mmc-pack.json"),
            r#"{"components":[{"uid":"net.minecraft","version":"1.21.1"},{"uid":"net.fabricmc.fabric-loader","version":"0.16.9"}]}"#,
        )
        .unwrap();
        fs::write(inst.join(r"minecraft\mods\sodium.jar"), b"x").unwrap();

        let list = mmc_instances("prism", &root.join("instances"));
        assert_eq!(list.len(), 1);
        let i = &list[0];
        assert_eq!((i.id.as_str(), i.name.as_str()), ("prism::Pack A", "Pack A"));
        assert_eq!(i.mc_version.as_deref(), Some("1.21.1"));
        assert_eq!(i.loader.as_deref(), Some("Fabric 0.16.9"));
        assert_eq!(i.last_played, Some(1_700_000_000));
        assert_eq!(count_mods(&i.mods_dir), 1);
        let _ = fs::remove_dir_all(&root);
    }
}
