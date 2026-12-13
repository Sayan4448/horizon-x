//! Mesures en temps réel (CPU, RAM, GPU, températures, processus).

mod pdh;

use crate::error::AppError;
use serde::Serialize;
use std::sync::Mutex;
use sysinfo::{Components, Pid, ProcessesToUpdate, System};

/// Processus système qu'on refuse de fermer : Windows planterait ou fermerait la session.
const PROTECTED: &[&str] = &[
    "system", "registry", "smss.exe", "csrss.exe", "wininit.exe", "winlogon.exe", "services.exe", "lsass.exe",
    "svchost.exe", "dwm.exe", "fontdrvhost.exe", "memory compression", "secure system", "explorer.exe",
];

pub struct Monitor {
    sys: System,
    gpu: Option<pdh::GpuCounters>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessInfo {
    pub pid: u32,
    pub name: String,
    pub memory_bytes: u64,
    pub cpu_percent: f32,
    pub protected: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Live {
    pub cpu_percent: f32,
    pub cpu_mhz: u64,
    pub ram_used_bytes: u64,
    pub ram_total_bytes: u64,
    pub gpu_percent: Option<f32>,
    pub vram_used_bytes: Option<u64>,
    pub temperatures: Vec<(String, f32)>,
    pub processes: Vec<ProcessInfo>,
}

impl Monitor {
    pub fn new() -> Result<Self, AppError> {
        let mut sys = System::new().map_err(|e| AppError::Io(e.to_string()))?;
        sys.refresh_cpu_all();
        Ok(Self { sys, gpu: pdh::GpuCounters::open() })
    }

    pub fn sample(&mut self, with_processes: bool) -> Live {
        self.sys.refresh_cpu_usage();
        self.sys.refresh_cpu_frequency();
        self.sys.refresh_memory();
        let (gpu_percent, vram_used_bytes) = self.gpu.as_mut().map_or((None, None), |g| g.sample());
        let temperatures = Components::new_with_refreshed_list()
            .map(|c| c.iter().filter_map(|c| Some((c.label().to_owned(), c.temperature()?))).collect())
            .unwrap_or_default();
        let threads = self.sys.cpus().len().max(1) as f32;
        let processes = if with_processes {
            self.sys.refresh_processes(ProcessesToUpdate::All, true);
            let mut list: Vec<ProcessInfo> = self
                .sys
                .processes()
                .values()
                .map(|p| {
                    let name = p.name().to_string_lossy().into_owned();
                    ProcessInfo {
                        pid: p.pid().as_u32(),
                        protected: PROTECTED.contains(&name.to_ascii_lowercase().as_str()),
                        name,
                        memory_bytes: p.memory(),
                        // sysinfo donne le % d'un cœur ; ramené au CPU entier comme le Gestionnaire des tâches.
                        cpu_percent: p.cpu_usage() / threads,
                    }
                })
                .collect();
            list.sort_by(|a, b| b.memory_bytes.cmp(&a.memory_bytes));
            list.truncate(12);
            list
        } else {
            Vec::new()
        };
        Live {
            cpu_percent: self.sys.global_cpu_usage(),
            cpu_mhz: self.sys.cpus().iter().map(|c| c.frequency()).max().unwrap_or(0),
            ram_used_bytes: self.sys.used_memory(),
            ram_total_bytes: self.sys.total_memory(),
            gpu_percent,
            vram_used_bytes,
            temperatures,
            processes,
        }
    }

    pub fn kill(&mut self, pid: u32) -> Result<(), AppError> {
        if pid == std::process::id() {
            return Err(AppError::Invalid("impossible de fermer Horizon X lui-même".into()));
        }
        self.sys.refresh_processes(ProcessesToUpdate::All, true);
        let p = self.sys.process(Pid::from_u32(pid)).ok_or_else(|| AppError::NotFound(format!("processus {pid}")))?;
        if PROTECTED.contains(&p.name().to_string_lossy().to_ascii_lowercase().as_str()) {
            return Err(AppError::Invalid("processus système protégé".into()));
        }
        if p.kill() { Ok(()) } else { Err(AppError::NeedsAdmin("fermeture du processus refusée".into())) }
    }
}

/// Créé au premier relevé : la mesure du CPU a besoin de l'état du relevé précédent.
#[derive(Default)]
pub struct SharedMonitor(Mutex<Option<Monitor>>);

impl SharedMonitor {
    pub fn with<T>(&self, f: impl FnOnce(&mut Monitor) -> Result<T, AppError>) -> Result<T, AppError> {
        let mut guard = self.0.lock().map_err(|_| AppError::Io("moniteur indisponible".into()))?;
        if guard.is_none() {
            *guard = Some(Monitor::new()?);
        }
        f(guard.as_mut().expect("initialisé juste au-dessus"))
    }
}
