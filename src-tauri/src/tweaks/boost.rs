//! Mode Boost : préparation du PC juste avant de lancer un jeu.

use super::{find, power};
use crate::settings::Settings;
use sysinfo::{ProcessesToUpdate, System};

/// Applique le Boost et renvoie les étapes réalisées (affichées à l'utilisateur).
pub fn run(settings: &Settings) -> Vec<String> {
    let mut steps = Vec::new();

    if !power::read().unwrap_or(true) && power::write(true).is_ok() {
        steps.push("Plan Performances optimales activé".into());
    }
    if let Some(game_mode) = find("game_mode") {
        if let super::Kind::Registry(r) = &game_mode.kind {
            if !r.read().unwrap_or(true) && r.write(true).is_ok() {
                steps.push("Mode Jeu activé".into());
            }
        }
    }

    // Seuls les processus que l'utilisateur a listés dans les réglages sont fermés.
    let targets: Vec<String> = settings.boost_close_processes.iter().map(|p| p.trim().to_ascii_lowercase()).filter(|p| !p.is_empty()).collect();
    if !targets.is_empty() {
        if let Ok(mut sys) = System::new() {
            sys.refresh_processes(ProcessesToUpdate::All, true);
            let closed = sys
                .processes()
                .values()
                .filter(|p| targets.contains(&p.name().to_string_lossy().to_ascii_lowercase()))
                .filter(|p| p.kill())
                .count();
            if closed > 0 {
                steps.push(format!("{closed} processus d'arrière-plan fermé(s)"));
            }
        }
    }
    steps
}
