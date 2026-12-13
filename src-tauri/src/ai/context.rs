//! Contexte transmis à l'IA : PC, optimisations, cibles @Jeu / @Instance et leurs fichiers de config.
//! Les fichiers montrés à l'IA forment la seule liste qu'elle peut faire réécrire.

use crate::{error::AppError, hardware, minecraft, scanner, settings, tweaks};
use std::{
    collections::HashSet,
    env, fs,
    path::{Path, PathBuf},
    sync::Mutex,
};

const MAX_FILE_BYTES: u64 = 64 * 1024;
const MAX_FILES_PER_TARGET: usize = 6;
const CONFIG_EXT: &[&str] = &["ini", "cfg", "json", "txt", "xml", "conf", "toml", "properties"];
const IGNORED_NAMES: &[&str] = &["license", "readme", "eula", "credits", "steam_api", "third", "changelog", "manifest", "appmanifest"];

/// Fichiers que l'IA a vus et peut donc proposer de réécrire.
static ALLOWED: Mutex<Option<HashSet<PathBuf>>> = Mutex::new(None);

fn allow(path: &Path) {
    if let Ok(mut set) = ALLOWED.lock() {
        set.get_or_insert_with(HashSet::new).insert(path.to_path_buf());
    }
}

pub struct File {
    pub path: PathBuf,
    pub content: String,
}

pub fn base() -> String {
    let mut ctx = String::new();
    if let Ok(s) = hardware::specs() {
        let gb = |b: u64| b as f64 / (1u64 << 30) as f64;
        ctx += &format!(
            "PC : {} ({} cœurs / {} threads), {:.0} Go de RAM ({:.0} Go utilisés), {}.\n",
            s.cpu,
            s.physical_cores.unwrap_or_default(),
            s.threads,
            gb(s.ram_bytes),
            gb(s.ram_used_bytes),
            s.os
        );
        for g in &s.gpus {
            ctx += &format!("GPU : {} ({:.0} Go VRAM, pilote {})\n", g.name, gb(g.vram_bytes.unwrap_or_default()), g.driver.as_deref().unwrap_or("?"));
        }
        for d in &s.disks {
            ctx += &format!("Disque {} ({}) : {:.0} Go libres sur {:.0} Go\n", d.mount, d.kind, gb(d.free_bytes), gb(d.total_bytes));
        }
    }
    ctx += "\nOptimisations Windows (ID — nom — état) :\n";
    for t in tweaks::list() {
        ctx += &format!("- {} — {} — {}\n", t.id, t.label, if t.enabled { "active" } else { "inactive" });
    }
    ctx += "\nActions disponibles (ID — nom) :\n";
    for a in tweaks::actions::list() {
        let size = a.size_bytes.map(|b| format!(" ({:.1} Go récupérables)", b as f64 / (1u64 << 30) as f64)).unwrap_or_default();
        ctx += &format!("- {} — {}{size}\n", a.id, a.label);
    }
    let games: Vec<String> = scanner::scan_all().into_iter().map(|g| g.name).collect();
    ctx += &format!("\nJeux installés : {}.\n", if games.is_empty() { "aucun".into() } else { games.join(", ") });
    let instances: Vec<String> = minecraft::instances().into_iter().map(|i| format!("{} [{}]", i.name, i.id)).collect();
    if !instances.is_empty() {
        ctx += &format!("Instances Minecraft (nom [ID]) : {}.\n", instances.join(", "));
    }
    ctx
}

/// Contexte d'une cible `game:<id>` ou `instance:<id>`, avec ses fichiers de config.
pub fn target(reference: &str) -> Result<(String, Vec<File>), AppError> {
    if let Some(id) = reference.strip_prefix("instance:") {
        let summary = minecraft::context_summary(id).ok_or_else(|| AppError::NotFound(format!("instance « {id} »")))?;
        let inst = minecraft::find(id)?;
        let files = [inst.game_dir.join("options.txt"), inst.game_dir.join(r"config\sodium-options.json")]
            .into_iter()
            .filter_map(|p| read_config(&p))
            .collect();
        return Ok((format!("Cible : instance Minecraft (ID {id}).\n{summary}"), files));
    }
    if let Some(id) = reference.strip_prefix("game:") {
        let game = scanner::scan_all().into_iter().find(|g| g.id == id).ok_or_else(|| AppError::NotFound(format!("jeu « {id} »")))?;
        let files = game_files(&game).into_iter().filter_map(|p| read_config(&p)).collect();
        let hours = game.playtime_minutes.map(|m| format!(", {} h de jeu", m / 60)).unwrap_or_default();
        return Ok((format!("Cible : jeu « {} » ({:?}{hours}), installé dans {}.\n", game.name, game.store, game.install_dir.display()), files));
    }
    Err(AppError::Invalid(format!("cible inconnue « {reference} »")))
}

fn read_config(path: &Path) -> Option<File> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > MAX_FILE_BYTES {
        return None;
    }
    let content = String::from_utf8(fs::read(path).ok()?).ok()?;
    allow(path);
    Some(File { path: path.to_path_buf(), content })
}

fn words(name: &str) -> Vec<String> {
    name.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.len() >= 3)
        .map(str::to_owned)
        .collect()
}

/// Dossiers dont le nom évoque le jeu (premier mot significatif du titre).
fn matching_dirs(parent: &Path, game: &str) -> Vec<PathBuf> {
    let Some(key) = words(game).into_iter().next() else { return Vec::new() };
    fs::read_dir(parent)
        .map(|e| {
            e.flatten()
                .map(|e| e.path())
                .filter(|p| p.is_dir() && p.file_name().is_some_and(|n| n.to_string_lossy().to_lowercase().contains(&key)))
                .collect()
        })
        .unwrap_or_default()
}

fn collect(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if depth == 0 || out.len() > 400 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else { return };
    for e in entries.flatten() {
        let path = e.path();
        if path.is_dir() {
            collect(&path, depth - 1, out);
        } else if path.extension().is_some_and(|x| CONFIG_EXT.iter().any(|c| x.eq_ignore_ascii_case(c))) {
            out.push(path);
        }
    }
}

/// Score de pertinence d'un fichier de config ; 0 = ignoré.
fn score(path: &Path) -> u32 {
    let name = path.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    if IGNORED_NAMES.iter().any(|i| name.contains(i)) || name.ends_with(".log") {
        return 0;
    }
    let hits = ["setting", "config", "option", "video", "graphic", "user", "engine", "game", "display", "autoexec"]
        .iter()
        .filter(|k| name.contains(*k))
        .count() as u32;
    1 + hits * 10
}

fn game_files(game: &scanner::Game) -> Vec<PathBuf> {
    let home = PathBuf::from(env::var_os("USERPROFILE").unwrap_or_default());
    let local = PathBuf::from(env::var_os("LOCALAPPDATA").unwrap_or_default());
    let mut roots: Vec<(PathBuf, usize)> = vec![(game.install_dir.clone(), 3)];
    for docs in [home.join("Documents"), PathBuf::from(env::var_os("OneDrive").unwrap_or_default()).join("Documents")] {
        roots.extend(matching_dirs(&docs.join("My Games"), &game.name).into_iter().map(|d| (d, 3)));
        roots.extend(matching_dirs(&docs, &game.name).into_iter().map(|d| (d, 3)));
    }
    roots.extend(matching_dirs(&local, &game.name).into_iter().map(|d| (d, 4)));
    roots.extend(matching_dirs(&home.join("Saved Games"), &game.name).into_iter().map(|d| (d, 3)));
    // Steam : configs utilisateur par jeu (ex. CS2 : userdata/<compte>/730/local/cfg).
    if let (Some(app_id), Some(steam)) = (game.id.strip_prefix("steam:"), scanner::steam_root()) {
        for user in fs::read_dir(steam.join("userdata")).into_iter().flatten().flatten() {
            roots.push((user.path().join(app_id), 4));
        }
    }
    let mut files = Vec::new();
    for (root, depth) in roots {
        collect(&root, depth, &mut files);
    }
    let mut ranked: Vec<(u32, PathBuf)> = files
        .into_iter()
        .filter(|p| fs::metadata(p).is_ok_and(|m| m.len() <= MAX_FILE_BYTES))
        .map(|p| (score(&p), p))
        .filter(|(s, _)| *s > 0)
        .collect();
    ranked.sort_by(|a, b| b.0.cmp(&a.0));
    ranked.dedup_by(|a, b| a.1 == b.1);
    ranked.into_iter().take(MAX_FILES_PER_TARGET).map(|(_, p)| p).collect()
}

/// Écrit un fichier proposé par l'IA, seulement s'il lui a été montré, après sauvegarde.
pub fn write_file(path: &str, content: &str) -> Result<String, AppError> {
    let path = PathBuf::from(path);
    let allowed = ALLOWED.lock().map(|s| s.as_ref().is_some_and(|set| set.contains(&path))).unwrap_or(false);
    if !allowed {
        return Err(AppError::Invalid(format!("fichier non autorisé : {}", path.display())));
    }
    let mut message = "Fichier mis à jour".to_owned();
    if settings::load().backup_game_files && path.is_file() {
        let mut bak = path.as_os_str().to_owned();
        bak.push(".horizon-bak");
        fs::copy(&path, PathBuf::from(&bak))?;
        message = format!("Fichier mis à jour (sauvegarde : {})", PathBuf::from(bak).display());
    }
    fs::write(&path, content)?;
    Ok(message)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scores_prefer_settings_files() {
        assert!(score(Path::new("GameUserSettings.ini")) > score(Path::new("foo.ini")));
        assert_eq!(score(Path::new("LICENSE.txt")), 0);
        assert_eq!(score(Path::new("debug.log")), 0);
    }

    #[test]
    fn only_shown_files_can_be_written() {
        let dir = env::temp_dir().join("horizon_ai_write_test");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let shown = dir.join("options.txt");
        fs::write(&shown, "renderDistance:24\n").unwrap();
        assert!(read_config(&shown).is_some());

        write_file(&shown.to_string_lossy(), "renderDistance:10\n").unwrap();
        assert_eq!(fs::read_to_string(&shown).unwrap(), "renderDistance:10\n");
        assert!(write_file(&dir.join("autre.txt").to_string_lossy(), "x").is_err());
        fs::remove_dir_all(&dir).unwrap();
    }
}
