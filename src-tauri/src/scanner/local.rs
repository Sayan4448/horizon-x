//! Jeux hors store : raccourcis du Bureau qui pointent vers un jeu, exe ajoutés à la main, Roblox.

use super::{Art, Game, Store};
use std::{
    env, fs,
    path::{Path, PathBuf},
};
use winreg::{RegKey, enums::HKEY_CURRENT_USER};

/// Fichiers qui trahissent un moteur de jeu (Unity, Godot, GZDoom, Steamworks, Unreal, RPG Maker).
/// Pas `.pak` : Chromium/Electron en ont aussi.
const MARKERS: &[&str] = &[
    "unityplayer.dll",
    "gameassembly.dll",
    "steam_api64.dll",
    "steam_api.dll",
    "eossdk-win64-shipping.dll",
    "bink2w64.dll",
    "fmod.dll",
    "fmodstudio.dll",
    "rgss102e.dll",
    "rgss202e.dll",
    "rgss301.dll",
    "nw_elf.dll",
];
const MARKER_EXT: &[&str] = &["pck", "pk3", "wad", "uproject"];
const KNOWN_GAME_EXES: &[&str] = &[
    "minecraftlauncher.exe",
    "prismlauncher.exe",
    "modrinth app.exe",
    "curseforge.exe",
    "valorant.exe",
    "riotclientservices.exe",
    "leagueclient.exe",
    "lunar client.exe",
];

pub fn scan(custom: &[String]) -> Vec<Game> {
    let mut games: Vec<Game> = desktops()
        .iter()
        .filter_map(|d| fs::read_dir(d).ok())
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("lnk")))
        .filter_map(|lnk| {
            let exe = lnk_target(&fs::read(&lnk).ok()?)?;
            let is_game = exe.parent().is_some_and(looks_like_game)
                || exe.file_name().is_some_and(|n| {
                    let low = n.to_string_lossy().to_lowercase();
                    low.ends_with("-win64-shipping.exe")
                        || low.ends_with("-win32-shipping.exe")
                        || KNOWN_GAME_EXES.contains(&low.as_str())
                });
            is_game.then(|| game(lnk.file_stem()?.to_string_lossy().into(), exe)).flatten()
        })
        .collect();
    games.extend(custom.iter().map(PathBuf::from).filter(|p| p.is_file()).filter_map(|exe| {
        game(exe.file_stem()?.to_string_lossy().into(), exe)
    }));
    games.extend(roblox());
    games
}

fn desktops() -> Vec<PathBuf> {
    ["USERPROFILE", "PUBLIC", "OneDrive"]
        .iter()
        .filter_map(|v| env::var_os(v))
        .map(|p| PathBuf::from(p).join("Desktop"))
        .collect()
}

fn game(name: String, exe: PathBuf) -> Option<Game> {
    if !exe.extension()?.eq_ignore_ascii_case("exe") || !exe.is_file() {
        return None;
    }
    let logo = super::icons::extract_exe_icon(&exe).into_iter().collect();
    Some(Game {
        id: format!("local:{}", exe.display().to_string().to_lowercase()),
        name,
        store: Store::Local,
        install_dir: exe.parent()?.to_path_buf(),
        launch_uri: exe.display().to_string(),
        art: Art { cover: Vec::new(), hero: Vec::new(), logo },
        playtime_minutes: None,
        last_played: None,
    })
}

/// Un dossier (ou un sous-dossier direct) contient un marqueur de moteur de jeu.
fn looks_like_game(dir: &Path) -> bool {
    let hit = |d: &Path| {
        fs::read_dir(d).into_iter().flatten().flatten().any(|e| {
            let n = e.file_name().to_string_lossy().to_lowercase();
            MARKERS.contains(&n.as_str())
                || Path::new(&n).extension().is_some_and(|x| MARKER_EXT.contains(&x.to_str().unwrap_or("")))
        })
    };
    hit(dir) || fs::read_dir(dir).into_iter().flatten().flatten().any(|e| e.path().is_dir() && hit(&e.path()))
}

/// Chemin cible d'un `.lnk` (format MS-SHLLINK : bloc LinkInfo, chemin local Unicode sinon ANSI).
fn lnk_target(b: &[u8]) -> Option<PathBuf> {
    let u16_at = |o: usize| Some(u16::from_le_bytes(b.get(o..o + 2)?.try_into().ok()?) as usize);
    let u32_at = |o: usize| Some(u32::from_le_bytes(b.get(o..o + 4)?.try_into().ok()?) as usize);
    if u32_at(0)? != 0x4C {
        return None;
    }
    let flags = u32_at(0x14)?;
    let mut o = 0x4C;
    if flags & 1 != 0 {
        o += 2 + u16_at(o)?;
    }
    if flags & 2 == 0 {
        return None;
    }
    let header = u32_at(o + 4)?;
    if header >= 0x24 {
        let start = o + u32_at(o + 0x1C)?;
        let wide: Vec<u16> = b.get(start..)?.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).take_while(|&c| c != 0).collect();
        return Some(PathBuf::from(String::from_utf16(&wide).ok()?));
    }
    let start = o + u32_at(o + 0x10)?;
    let ansi: Vec<u8> = b.get(start..)?.iter().copied().take_while(|&c| c != 0).collect();
    Some(PathBuf::from(String::from_utf8_lossy(&ansi).into_owned()))
}

/// Roblox s'installe sans store : présent si son protocole est enregistré.
fn roblox() -> Option<Game> {
    let cmd: String = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Classes\roblox-player\shell\open\command")
        .ok()?
        .get_value("")
        .ok()?;
    let exe = PathBuf::from(cmd.trim_start_matches('"').split('"').next()?);
    let logo = super::icons::extract_exe_icon(&exe).into_iter().collect();
    Some(Game {
        id: "roblox:player".into(),
        name: "Roblox".into(),
        store: Store::Roblox,
        install_dir: exe.parent()?.to_path_buf(),
        launch_uri: "roblox://".into(),
        art: Art { cover: Vec::new(), hero: Vec::new(), logo },
        playtime_minutes: None,
        last_played: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_desktop_shortcuts() {
        // Raccourcis réels du poste : au moins un se résout vers un exe existant.
        let resolved = desktops()
            .iter()
            .filter_map(|d| fs::read_dir(d).ok())
            .flatten()
            .flatten()
            .filter(|e| e.path().extension().is_some_and(|x| x == "lnk"))
            .filter_map(|e| lnk_target(&fs::read(e.path()).ok()?))
            .filter(|p| p.is_file())
            .count();
        assert!(resolved > 0 || desktops().iter().all(|d| !d.is_dir()));
        assert!(lnk_target(b"garbage").is_none());
    }
}

#[cfg(test)]
#[test]
#[ignore]
fn print_local_games() {
    for g in scan(&[]) {
        println!("FOUND {} -> {}", g.name, g.launch_uri);
    }
}
