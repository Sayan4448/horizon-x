use crate::error::AppError;
use serde::Serialize;
use sysinfo::{DiskKind, Disks, System};
use winreg::{RegKey, enums::*};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Gpu {
    pub name: String,
    pub vram_bytes: Option<u64>,
    pub driver: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Disk {
    pub mount: String,
    pub kind: &'static str,
    pub total_bytes: u64,
    pub free_bytes: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Specs {
    pub cpu: String,
    pub cpu_mhz: u64,
    pub physical_cores: Option<usize>,
    pub threads: usize,
    pub ram_bytes: u64,
    pub ram_used_bytes: u64,
    pub gpus: Vec<Gpu>,
    pub disks: Vec<Disk>,
    pub os: String,
    pub host: String,
    pub uptime_secs: u64,
}

pub fn specs() -> Result<Specs, AppError> {
    let mut sys = System::new().map_err(|e| AppError::Io(e.to_string()))?;
    sys.refresh_cpu_all();
    sys.refresh_memory();
    let disks = Disks::new_with_refreshed_list()
        .map(|d| {
            d.iter()
                .map(|d| Disk {
                    mount: d.mount_point().to_string_lossy().into_owned(),
                    kind: match d.kind() {
                        DiskKind::SSD => "SSD",
                        DiskKind::HDD => "HDD",
                        _ => "Disque",
                    },
                    total_bytes: d.total_space(),
                    free_bytes: d.available_space(),
                })
                .collect()
        })
        .unwrap_or_default();
    let cpu = sys.cpus().first();
    Ok(Specs {
        cpu: cpu.map(|c| c.brand().trim().to_owned()).unwrap_or_default(),
        cpu_mhz: cpu.map(|c| c.frequency()).unwrap_or_default(),
        physical_cores: System::physical_core_count().ok(),
        threads: sys.cpus().len(),
        ram_bytes: sys.total_memory(),
        ram_used_bytes: sys.used_memory(),
        gpus: gpus(),
        disks,
        os: System::long_os_version().unwrap_or_default(),
        host: System::host_name().unwrap_or_default(),
        uptime_secs: System::uptime().unwrap_or_default(),
    })
}

/// Cartes graphiques, lues dans la classe de périphériques « Display » du registre
/// (sysinfo ne fournit pas le GPU).
fn gpus() -> Vec<Gpu> {
    const CLASS: &str = r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}";
    let Ok(class) = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(CLASS) else {
        return Vec::new();
    };
    let mut gpus: Vec<Gpu> = class
        .enum_keys()
        .flatten()
        .filter(|k| k.chars().all(|c| c.is_ascii_digit()))
        .filter_map(|k| class.open_subkey(k).ok())
        .filter_map(|key| {
            let name: String = key.get_value("DriverDesc").ok()?;
            // Adaptateurs logiciels : pas de vrai GPU derrière.
            if name.contains("Microsoft Basic") || name.contains("Remote") || name.contains("Virtual") {
                return None;
            }
            let vram = key
                .get_value::<u64, _>("HardwareInformation.qwMemorySize")
                .ok()
                .or_else(|| key.get_value::<u32, _>("HardwareInformation.MemorySize").ok().map(u64::from))
                .or_else(|| {
                    let raw = key.get_raw_value("HardwareInformation.MemorySize").ok()?;
                    Some(u32::from_le_bytes(raw.bytes.get(..4)?.try_into().ok()?) as u64)
                });
            Some(Gpu { name, vram_bytes: vram, driver: key.get_value("DriverVersion").ok() })
        })
        .collect();
    gpus.dedup_by(|a, b| a.name == b.name);
    gpus
}
