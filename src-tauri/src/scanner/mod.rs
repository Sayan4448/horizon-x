//! Détection des jeux installés. Chaque store a son module ; un store absent donne une liste vide.

mod art_lookup;
mod epic;
pub mod icons;
mod local;
mod steam;
mod vdf;

use serde::Serialize;
use std::{collections::HashSet, path::PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Store {
    Steam,
    Epic,
    /// Raccourci du Bureau ou exe ajouté à la main.
    Local,
    Roblox,
}

/// Visuels d'un jeu : candidats par ordre de préférence. Chemin absolu = fichier local
/// (servi par le protocole asset de Tauri), sinon URL. Le frontend essaie le suivant en cas d'échec.
#[derive(Debug, Clone, Default, Serialize)]
pub struct Art {
    /// Jaquette verticale 2:3.
    pub cover: Vec<String>,
    /// Bannière large.
    pub hero: Vec<String>,
    /// Logo détouré.
    pub logo: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Game {
    /// Identifiant unique, ex. `steam:730` ou `epic:Fortnite`.
    pub id: String,
    pub name: String,
    pub store: Store,
    pub install_dir: PathBuf,
    /// URI passée au client du store pour lancer le jeu.
    pub launch_uri: String,
    pub art: Art,
    /// Temps de jeu total en minutes (Steam uniquement).
    pub playtime_minutes: Option<u64>,
    /// Dernier lancement, secondes Unix (Steam, ou journal de lancement d'Horizon X).
    pub last_played: Option<u64>,
}

/// Schémas d'URI que `launch_game` accepte. Tout le reste est refusé.
pub const LAUNCH_SCHEMES: &[&str] = &["steam://", "com.epicgames.launcher://", "roblox://"];

pub fn scan_all() -> Vec<Game> {
    let mut seen = HashSet::new();
    let mut games: Vec<Game> = steam::scan()
        .into_iter()
        .chain(epic::scan())
        .chain(local::scan(&crate::settings::load().custom_games))
        // Une même bibliothèque Steam peut être listée deux fois (casse, slashs).
        .filter(|g| seen.insert(g.id.clone()))
        .collect();
    let launches = crate::library_log::load();
    for g in &mut games {
        if let Some(&t) = launches.get(&g.id) {
            g.last_played = Some(g.last_played.map_or(t, |s| s.max(t)));
        }
    }
    art_lookup::populate_missing_art(&mut games);
    games.sort_by_key(|g| g.name.to_lowercase());
    games
}

/// Dossiers d'images locales à ouvrir au protocole asset.
pub fn art_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = steam::art_dir().into_iter().collect();
    dirs.push(icons::cache_dir());
    dirs
}

/// Dossier d'installation de Steam (réglage personnalisé ou registre).
pub fn steam_root() -> Option<PathBuf> {
    steam::steam_root()
}
