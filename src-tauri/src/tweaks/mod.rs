//! Optimisations Windows réversibles (bascules) et actions ponctuelles (nettoyage, DNS…).

pub mod actions;
pub mod boost;
pub mod browser;
pub mod dns;
mod gametask;
mod nagle;
pub mod netdiag;
pub mod power;
mod registry;
pub mod wifi;

use crate::error::AppError;
use registry::{Hive, RegValue};
use serde::Serialize;

pub enum Kind {
    Registry(RegValue),
    UltimatePower,
    Nagle,
    MmcssGames,
    MouseRaw,
    WifiPowerSaving,
    WifiNoScan,
}

pub struct Tweak {
    pub id: &'static str,
    pub label: &'static str,
    pub description: &'static str,
    /// `privacy`, `performance`, `cleanup` ou `network`.
    pub category: &'static str,
    pub needs_admin: bool,
    pub needs_reboot: bool,
    pub kind: Kind,
}

impl Tweak {
    fn read(&self) -> Result<bool, AppError> {
        match &self.kind {
            Kind::Registry(r) => r.read(),
            Kind::UltimatePower => power::read(),
            Kind::Nagle => nagle::read(),
            Kind::MmcssGames => gametask::read_mmcss_games(),
            Kind::MouseRaw => gametask::read_mouse_raw(),
            Kind::WifiPowerSaving => wifi::read_power_saving(),
            Kind::WifiNoScan => wifi::read_no_scan(),
        }
    }

    fn write(&self, enabled: bool) -> Result<(), AppError> {
        match &self.kind {
            Kind::Registry(r) => r.write(enabled),
            Kind::UltimatePower => power::write(enabled),
            Kind::Nagle => nagle::write(enabled),
            Kind::MmcssGames => gametask::write_mmcss_games(enabled),
            Kind::MouseRaw => gametask::write_mouse_raw(enabled),
            Kind::WifiPowerSaving => wifi::write_power_saving(enabled),
            Kind::WifiNoScan => wifi::write_no_scan(enabled),
        }
    }
}

const fn reg(hive: Hive, path: &'static str, value: &'static str, on: u32, off: Option<u32>, default_on: bool) -> Kind {
    Kind::Registry(RegValue { hive, path, value, on, off, default_on })
}

use Hive::{CurrentUser as HKCU, LocalMachine as HKLM};

pub const TWEAKS: &[Tweak] = &[
    // --- Confidentialité ---
    Tweak {
        id: "telemetry",
        label: "Télémétrie Windows minimale",
        description: "Stratégie AllowTelemetry=0 : Windows n'envoie plus que les données de diagnostic obligatoires.",
        category: "privacy",
        needs_admin: true,
        needs_reboot: false,
        kind: reg(HKLM, r"SOFTWARE\Policies\Microsoft\Windows\DataCollection", "AllowTelemetry", 0, None, false),
    },
    Tweak {
        id: "diagtrack",
        label: "Service de télémétrie (DiagTrack)",
        description: "Désactive « Expériences des utilisateurs connectés et télémétrie », service qui tourne en permanence.",
        category: "privacy",
        needs_admin: true,
        needs_reboot: true,
        // Start : 4 = désactivé, 2 = automatique (défaut Windows).
        kind: reg(HKLM, r"SYSTEM\CurrentControlSet\Services\DiagTrack", "Start", 4, Some(2), false),
    },
    Tweak {
        id: "advertising_id",
        label: "Identifiant publicitaire désactivé",
        description: "Les applications ne peuvent plus vous suivre avec un identifiant publicitaire commun.",
        category: "privacy",
        needs_admin: false,
        needs_reboot: false,
        kind: reg(HKCU, r"Software\Microsoft\Windows\CurrentVersion\AdvertisingInfo", "Enabled", 0, Some(1), false),
    },
    Tweak {
        id: "tailored_experiences",
        label: "Expériences personnalisées désactivées",
        description: "Microsoft n'utilise plus vos données de diagnostic pour des conseils et publicités ciblés.",
        category: "privacy",
        needs_admin: false,
        needs_reboot: false,
        kind: reg(HKCU, r"Software\Microsoft\Windows\CurrentVersion\Privacy", "TailoredExperiencesWithDiagnosticDataEnabled", 0, Some(1), false),
    },
    Tweak {
        id: "activity_history",
        label: "Historique d'activités désactivé",
        description: "Windows n'enregistre plus les applications et fichiers ouverts dans la chronologie.",
        category: "privacy",
        needs_admin: true,
        needs_reboot: false,
        kind: reg(HKLM, r"SOFTWARE\Policies\Microsoft\Windows\System", "PublishUserActivities", 0, None, false),
    },
    Tweak {
        id: "web_search",
        label: "Recherche Bing dans le menu Démarrer",
        description: "Le menu Démarrer ne cherche plus sur le web : recherche locale plus rapide et privée.",
        category: "privacy",
        needs_admin: false,
        needs_reboot: true,
        kind: reg(HKCU, r"Software\Policies\Microsoft\Windows\Explorer", "DisableSearchBoxSuggestions", 1, None, false),
    },
    // --- Performances ---
    Tweak {
        id: "game_mode",
        label: "Mode Jeu Windows",
        description: "Priorise le jeu au premier plan (CPU/GPU) et suspend Windows Update pendant la partie.",
        category: "performance",
        needs_admin: false,
        needs_reboot: false,
        // Valeur absente = Mode Jeu actif (défaut Windows 10/11).
        kind: reg(HKCU, r"Software\Microsoft\GameBar", "AutoGameModeEnabled", 1, Some(0), true),
    },
    Tweak {
        id: "hags",
        label: "Planification GPU accélérée (HAGS)",
        description: "Le GPU gère sa propre mémoire vidéo : latence réduite. Requis pour DLSS Frame Generation.",
        category: "performance",
        needs_admin: true,
        needs_reboot: true,
        kind: reg(HKLM, r"SYSTEM\CurrentControlSet\Control\GraphicsDrivers", "HwSchMode", 2, Some(1), false),
    },
    Tweak {
        id: "ultimate_power",
        label: "Plan « Performances optimales »",
        description: "Plan d'alimentation caché de Windows : aucune mise en veille des cœurs, latence minimale. Le plan précédent est restauré à la désactivation.",
        category: "performance",
        needs_admin: false,
        needs_reboot: false,
        kind: Kind::UltimatePower,
    },
    Tweak {
        id: "game_dvr",
        label: "Capture Game Bar désactivée",
        description: "Coupe l'enregistrement en arrière-plan de la Xbox Game Bar, qui coûte des FPS.",
        category: "performance",
        needs_admin: false,
        needs_reboot: false,
        kind: reg(HKCU, r"System\GameConfigStore", "GameDVR_Enabled", 0, Some(1), false),
    },
    Tweak {
        id: "system_responsiveness",
        label: "Priorité multimédia aux jeux",
        description: "SystemResponsiveness=10 : le planificateur multimédia réserve moins de CPU aux tâches de fond.",
        category: "performance",
        needs_admin: true,
        needs_reboot: true,
        kind: reg(HKLM, r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Multimedia\SystemProfile", "SystemResponsiveness", 10, Some(20), false),
    },
    Tweak {
        id: "background_apps",
        label: "Applications en arrière-plan coupées",
        description: "Les applications du Store ne tournent plus en fond : moins de CPU, RAM et réseau consommés pendant le jeu.",
        category: "performance",
        needs_admin: false,
        needs_reboot: false,
        kind: reg(HKCU, r"Software\Microsoft\Windows\CurrentVersion\BackgroundAccessApplications", "GlobalUserDisabled", 1, Some(0), false),
    },
    Tweak {
        id: "mmcss_games",
        label: "Priorité GPU & CPU jeux (MMCSS)",
        description: "Configure Tasks\\Games (GPU Priority=8, Priority=6, Scheduling=High) pour prioriser le rendu des jeux.",
        category: "performance",
        needs_admin: true,
        needs_reboot: false,
        kind: Kind::MmcssGames,
    },
    Tweak {
        id: "win32_priority",
        label: "Réactivité avant-plan (Win32Priority)",
        description: "Win32PrioritySeparation=0x26 : favorise la fluidité (frametimes) du jeu au premier plan face aux tâches de fond.",
        category: "performance",
        needs_admin: true,
        needs_reboot: false,
        kind: reg(HKLM, r"SYSTEM\CurrentControlSet\Control\PriorityControl", "Win32PrioritySeparation", 0x26, Some(2), false),
    },
    Tweak {
        id: "power_throttling_off",
        label: "Bridage énergétique CPU désactivé",
        description: "PowerThrottlingOff=1 : empêche Windows de brider la fréquence de processus utiles pendant vos sessions.",
        category: "performance",
        needs_admin: true,
        needs_reboot: true,
        kind: reg(HKLM, r"SYSTEM\CurrentControlSet\Control\Power\PowerThrottling", "PowerThrottlingOff", 1, None, false),
    },
    Tweak {
        id: "mouse_raw",
        label: "Souris brute 1:1 (sans accélération)",
        description: "Désactive « Améliorer la précision du pointeur » Windows pour une visée constante et prévisible en jeu.",
        category: "performance",
        needs_admin: false,
        needs_reboot: false,
        kind: Kind::MouseRaw,
    },
    // --- Réseau & Wi-Fi ---
    Tweak {
        id: "wifi_power_saving",
        label: "Économie d'énergie Wi-Fi désactivée",
        description: "Passe la carte Wi-Fi en performances maximales (powercfg + PnP) pour supprimer les micro-coupures et pics de ping.",
        category: "network",
        needs_admin: false,
        needs_reboot: false,
        kind: Kind::WifiPowerSaving,
    },
    Tweak {
        id: "wifi_no_scan",
        label: "Scan Wi-Fi en arrière-plan coupé",
        description: "Désactive la recherche périodique d'autres réseaux Wi-Fi (netsh wlan autoconfig) qui provoque des pics de latence toutes les 60 s.",
        category: "network",
        needs_admin: true,
        needs_reboot: false,
        kind: Kind::WifiNoScan,
    },
    Tweak {
        id: "nagle",
        label: "Algorithme de Nagle désactivé",
        description: "TcpAckFrequency/TCPNoDelay sur les cartes actives : les paquets partent sans regroupement, ping plus stable en ligne.",
        category: "network",
        needs_admin: true,
        needs_reboot: true,
        kind: Kind::Nagle,
    },
    Tweak {
        id: "network_throttling",
        label: "Bridage réseau multimédia désactivé",
        description: "NetworkThrottlingIndex=0xFFFFFFFF : Windows ne limite plus les paquets pendant la lecture multimédia.",
        category: "network",
        needs_admin: true,
        needs_reboot: true,
        kind: reg(HKLM, r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Multimedia\SystemProfile", "NetworkThrottlingIndex", 0xFFFF_FFFF, Some(10), false),
    },
    Tweak {
        id: "delivery_optimization",
        label: "Partage P2P des mises à jour coupé",
        description: "Windows Update n'envoie plus vos mises à jour à d'autres PC : bande passante montante libérée.",
        category: "network",
        needs_admin: true,
        needs_reboot: false,
        kind: reg(HKLM, r"SOFTWARE\Policies\Microsoft\Windows\DeliveryOptimization", "DODownloadMode", 0, None, false),
    },
];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TweakState {
    pub id: &'static str,
    pub label: &'static str,
    pub description: &'static str,
    pub category: &'static str,
    pub enabled: bool,
    pub needs_admin: bool,
    pub needs_reboot: bool,
    /// Lecture impossible (ex. powercfg absent) : on affiche l'erreur au lieu de tout bloquer.
    pub error: Option<String>,
}

fn state(t: &Tweak) -> TweakState {
    let read = t.read();
    TweakState {
        id: t.id,
        label: t.label,
        description: t.description,
        category: t.category,
        enabled: *read.as_ref().unwrap_or(&false),
        needs_admin: t.needs_admin,
        needs_reboot: t.needs_reboot,
        error: read.err().map(|e| e.to_string()),
    }
}

pub fn list() -> Vec<TweakState> {
    TWEAKS.iter().map(state).collect()
}

pub fn find(id: &str) -> Option<&'static Tweak> {
    TWEAKS.iter().find(|t| t.id == id)
}

pub fn set(id: &str, enabled: bool) -> Result<TweakState, AppError> {
    let tweak = find(id).ok_or_else(|| AppError::NotFound(format!("tweak « {id} »")))?;
    if tweak.needs_admin {
        // Filet de sécurité avant de toucher HKLM / services ; un échec ne bloque pas.
        if crate::settings::load().restore_point_before_changes {
            actions::ensure_restore_point();
        }
    }
    tweak.write(enabled)?;
    Ok(state(tweak))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_are_unique_and_categories_known() {
        let mut ids: Vec<_> = TWEAKS.iter().map(|t| t.id).collect();
        ids.sort();
        ids.dedup();
        assert_eq!(ids.len(), TWEAKS.len());
        for t in TWEAKS {
            assert!(["privacy", "performance", "network"].contains(&t.category), "{}", t.id);
        }
    }
}
