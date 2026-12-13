//! Analyse et optimisation d'une instance : mods, options.txt, mémoire/JVM, fichiers inutiles.

use super::{Instance, launchers::ini_get};
use crate::{error::AppError, settings};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
};

/// Flags G1 d'Aikar, référence de la communauté pour les serveurs et clients moddés.
pub const RECOMMENDED_JVM_ARGS: &str = "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 \
-XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 \
-XX:G1HeapRegionSize=8M -XX:G1ReservePercent=20 -XX:G1HeapWastePercent=5 -XX:G1MixedGCCountTarget=4 \
-XX:InitiatingHeapOccupancyPercent=15 -XX:G1MixedGCLiveThresholdPercent=90 -XX:G1RSetUpdatingPauseTimePercent=5 \
-XX:SurvivorRatio=32 -XX:+PerfDisableSharedMem -XX:MaxTenuringThreshold=1";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModInfo {
    pub file: String,
    pub size: u64,
    pub enabled: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PerfMod {
    pub name: &'static str,
    pub url: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OptionLine {
    pub key: &'static str,
    pub label: &'static str,
    pub current: Option<String>,
    pub recommended: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JunkItem {
    pub label: String,
    pub path: PathBuf,
    pub size: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub mods: Vec<ModInfo>,
    pub perf_present: Vec<&'static str>,
    pub perf_missing: Vec<PerfMod>,
    pub issues: Vec<String>,
    pub options_file: bool,
    /// Réglages qui diffèrent du préréglage performance.
    pub options: Vec<OptionLine>,
    pub junk: Vec<JunkItem>,
    pub memory_mb: Option<u64>,
    pub recommended_memory_mb: u64,
    pub jvm_args: Option<String>,
    pub recommended_jvm_args: &'static str,
    /// La mémoire/JVM ne s'écrit que dans les instances Prism/MultiMC (les autres launchers réécrivent leur config).
    pub can_apply_memory: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyRequest {
    pub clean_junk: bool,
    pub apply_options: bool,
    pub apply_memory: bool,
}

/// (nom affiché, motifs dans le nom de fichier, slug Modrinth)
type PerfSpec = (&'static str, &'static [&'static str], &'static str);

const SODIUM: PerfSpec = ("Sodium", &["sodium"], "sodium");
const EMBEDDIUM: PerfSpec = ("Embeddium", &["embeddium"], "embeddium");
const LITHIUM: PerfSpec = ("Lithium", &["lithium"], "lithium");
const FERRITE: PerfSpec = ("FerriteCore", &["ferritecore", "ferrite-core"], "ferrite-core");
const MODERNFIX: PerfSpec = ("ModernFix", &["modernfix"], "modernfix");
const CULLING: PerfSpec = ("Entity Culling", &["entityculling", "entity-culling"], "entityculling");
const IMMEDIATELY: PerfSpec = ("ImmediatelyFast", &["immediatelyfast"], "immediatelyfast");

fn perf_specs(loader: &str, mc: &str) -> Vec<PerfSpec> {
    let l = loader.to_ascii_lowercase();
    // Sodium n'existe sur NeoForge qu'à partir de 1.21 ; avant, Embeddium le remplace.
    let modern = mc.split('.').nth(1).and_then(|m| m.parse::<u32>().ok()).is_some_and(|m| m >= 21) || !mc.starts_with("1.");
    if l.starts_with("fabric") || l.starts_with("quilt") {
        vec![SODIUM, LITHIUM, FERRITE, MODERNFIX, CULLING, IMMEDIATELY]
    } else if l.starts_with("neoforge") && modern {
        vec![SODIUM, FERRITE, MODERNFIX, CULLING, IMMEDIATELY]
    } else if l.starts_with("forge") || l.starts_with("neoforge") {
        vec![EMBEDDIUM, FERRITE, MODERNFIX, CULLING, IMMEDIATELY]
    } else {
        Vec::new()
    }
}

/// Valeur actuelle plafonnée à `max` (valeur absente ou illisible : `max`).
fn cap(v: Option<&str>, max: u32) -> String {
    v.and_then(|s| s.parse::<u32>().ok()).map_or(max, |c| c.min(max)).to_string()
}

/// Préréglage performance : (clé, libellé, valeur conseillée selon la valeur actuelle).
fn option_presets() -> Vec<(&'static str, &'static str, fn(Option<&str>) -> String)> {
    vec![
        ("renderDistance", "Distance d'affichage", |v| cap(v, 10)),
        ("simulationDistance", "Distance de simulation", |v| cap(v, 8)),
        ("graphicsMode", "Graphismes (0 = rapides)", |_| "0".into()),
        ("enableVsync", "Synchronisation verticale", |_| "false".into()),
        ("maxFps", "FPS max (260 = illimité)", |_| "260".into()),
        ("entityShadows", "Ombres des entités", |_| "false".into()),
        ("particles", "Particules (1 = réduites)", |_| "1".into()),
        ("biomeBlendRadius", "Fondu des biomes", |v| cap(v, 1)),
        ("entityDistanceScaling", "Distance des entités", |_| "0.75".into()),
    ]
}

fn parse_options(text: &str) -> HashMap<String, String> {
    text.lines().filter_map(|l| l.split_once(':')).map(|(k, v)| (k.to_owned(), v.to_owned())).collect()
}

/// Clé courte d'un mod depuis son nom de fichier : `sodium-fabric-0.6.0+mc1.21.jar` -> `sodium-fabric`.
fn mod_key(file: &str) -> String {
    let stem = file.trim_end_matches(".disabled").trim_end_matches(".jar").to_ascii_lowercase();
    let parts: Vec<&str> = stem
        .split(['-', '_', '+'])
        .take_while(|p| !p.starts_with(|c: char| c.is_ascii_digit()) && !(p.starts_with("mc") && p[2..].starts_with(|c: char| c.is_ascii_digit())) && !(p.starts_with('v') && p[1..].starts_with(|c: char| c.is_ascii_digit())))
        .collect();
    if parts.is_empty() { stem } else { parts.join("-") }
}

pub fn dir_size(path: &Path) -> u64 {
    match fs::symlink_metadata(path) {
        Ok(m) if m.is_dir() => fs::read_dir(path).map(|e| e.flatten().map(|e| dir_size(&e.path())).sum()).unwrap_or(0),
        Ok(m) => m.len(),
        Err(_) => 0,
    }
}

fn total_ram_mb() -> u64 {
    sysinfo::System::new().map(|mut s| {
        s.refresh_memory();
        s.total_memory() / (1024 * 1024)
    }).unwrap_or(8192)
}

fn recommended_memory(mods: usize, ram_mb: u64) -> u64 {
    let wanted = match mods {
        0..=10 => 3072,
        11..=60 => 4096,
        61..=150 => 6144,
        _ => 8192,
    };
    // Jamais plus de la moitié de la RAM : Windows et le jeu ont besoin du reste.
    let cap = (ram_mb / 2) / 512 * 512;
    wanted.min(cap.max(2048))
}

fn is_mmc(inst: &Instance) -> bool {
    matches!(inst.launcher, "prism" | "multimc")
}

/// Fichier instance.cfg d'une instance Prism/MultiMC (parent du dossier de jeu).
fn mmc_cfg(inst: &Instance) -> Option<PathBuf> {
    inst.game_dir.parent().map(|p| p.join("instance.cfg")).filter(|p| p.is_file())
}

fn current_memory(inst: &Instance) -> (Option<u64>, Option<String>) {
    if is_mmc(inst) {
        let Some(cfg) = mmc_cfg(inst).and_then(|p| fs::read_to_string(p).ok()) else { return (None, None) };
        let overridden = |k| ini_get(&cfg, k).as_deref() == Some("true");
        let mem = overridden("OverrideMemory").then(|| ini_get(&cfg, "MaxMemAlloc")).flatten().and_then(|v| v.parse().ok());
        let args = overridden("OverrideJavaArgs").then(|| ini_get(&cfg, "JvmArgs")).flatten().filter(|a| !a.is_empty());
        (mem, args)
    } else if inst.launcher == "curseforge" {
        let json: Option<serde_json::Value> =
            fs::read_to_string(inst.game_dir.join("minecraftinstance.json")).ok().and_then(|s| serde_json::from_str(&s).ok());
        let json = json.unwrap_or_default();
        (json["allocatedMemory"].as_u64(), json["javaArgsOverride"].as_str().map(str::to_owned))
    } else {
        (None, None)
    }
}

pub fn analyze(inst: &Instance) -> Result<Report, AppError> {
    let mut mods: Vec<ModInfo> = fs::read_dir(&inst.mods_dir)
        .map(|entries| {
            entries
                .flatten()
                .filter_map(|e| {
                    let file = e.file_name().to_string_lossy().into_owned();
                    let lower = file.to_ascii_lowercase();
                    let enabled = lower.ends_with(".jar");
                    (enabled || lower.ends_with(".jar.disabled"))
                        .then(|| ModInfo { size: e.metadata().map(|m| m.len()).unwrap_or(0), file, enabled })
                })
                .collect()
        })
        .unwrap_or_default();
    mods.sort_by(|a, b| b.size.cmp(&a.size));
    let active: Vec<String> = mods.iter().filter(|m| m.enabled).map(|m| m.file.to_ascii_lowercase()).collect();
    let has = |patterns: &[&str]| active.iter().any(|f| patterns.iter().any(|p| f.contains(p)));

    let loader = inst.loader.clone().unwrap_or_default();
    let mc = inst.mc_version.clone().unwrap_or_default();
    let (mut perf_present, mut perf_missing) = (Vec::new(), Vec::new());
    for (name, patterns, slug) in perf_specs(&loader, &mc) {
        if has(patterns) {
            perf_present.push(name);
        } else {
            perf_missing.push(PerfMod { name, url: format!("https://modrinth.com/mod/{slug}") });
        }
    }

    let mut issues = Vec::new();
    if has(&["optifine"]) && has(&["sodium", "embeddium", "rubidium"]) {
        issues.push("OptiFine est incompatible avec Sodium/Embeddium : gardez Sodium (plus rapide).".into());
    }
    if loader.starts_with("Vanilla") || loader.is_empty() {
        issues.push("Instance vanilla : Fabric + Sodium double souvent les FPS.".into());
    }
    let mut keys: HashMap<String, usize> = HashMap::new();
    for m in mods.iter().filter(|m| m.enabled) {
        *keys.entry(mod_key(&m.file)).or_default() += 1;
    }
    let mut dups: Vec<_> = keys.into_iter().filter(|(_, n)| *n > 1).collect();
    dups.sort();
    for (k, n) in dups {
        issues.push(format!("Doublon probable : « {k} » présent {n} fois (versions différentes ?)."));
    }
    let disabled = mods.iter().filter(|m| !m.enabled).count();
    if disabled > 0 {
        issues.push(format!("{disabled} mod(s) désactivé(s) (.disabled) encore dans le dossier."));
    }

    let options_path = inst.game_dir.join("options.txt");
    let options_text = fs::read_to_string(&options_path).ok();
    let current = options_text.as_deref().map(parse_options).unwrap_or_default();
    let options = option_presets()
        .into_iter()
        .filter_map(|(key, label, rec)| {
            let cur = current.get(key).cloned();
            let recommended = rec(cur.as_deref());
            (cur.as_deref() != Some(recommended.as_str())).then_some(OptionLine { key, label, current: cur, recommended })
        })
        .collect();

    let junk = [("Logs", "logs"), ("Rapports de crash", "crash-reports"), ("Sorties Mixin", ".mixin.out"), ("Debug", "debug")]
        .iter()
        .map(|(label, dir)| JunkItem { label: (*label).into(), path: inst.game_dir.join(dir), size: dir_size(&inst.game_dir.join(dir)) })
        .filter(|j| j.size > 0)
        .collect();

    let (memory_mb, jvm_args) = current_memory(inst);
    let recommended_memory_mb = recommended_memory(active.len(), total_ram_mb());
    if memory_mb.is_some_and(|m| m < recommended_memory_mb.min(4096)) && active.len() > 60 {
        issues.push(format!("{} mods avec seulement {} Mo de RAM : risque de saccades et de crash.", active.len(), memory_mb.unwrap_or(0)));
    }

    Ok(Report {
        mods,
        perf_present,
        perf_missing,
        issues,
        options_file: options_text.is_some(),
        options,
        junk,
        memory_mb,
        recommended_memory_mb,
        jvm_args,
        recommended_jvm_args: RECOMMENDED_JVM_ARGS,
        can_apply_memory: is_mmc(inst) && mmc_cfg(inst).is_some(),
    })
}

fn backup(path: &Path) -> Result<(), AppError> {
    if settings::load().backup_game_files && path.is_file() {
        let mut bak = path.as_os_str().to_owned();
        bak.push(".horizon-bak");
        fs::copy(path, PathBuf::from(bak))?;
    }
    Ok(())
}

/// Remplace ou ajoute des `clé<sep>valeur` dans un fichier texte ligne à ligne.
fn upsert(text: &str, sep: char, values: &[(&str, String)]) -> String {
    let mut lines: Vec<String> = text.lines().map(str::to_owned).collect();
    for (key, value) in values {
        let prefix = format!("{key}{sep}");
        match lines.iter_mut().find(|l| l.starts_with(&prefix)) {
            Some(line) => *line = format!("{prefix}{value}"),
            None => lines.push(format!("{prefix}{value}")),
        }
    }
    lines.join("\n") + "\n"
}

pub fn apply(inst: &Instance, req: &ApplyRequest) -> Result<Vec<String>, AppError> {
    let report = analyze(inst)?;
    let mut done = Vec::new();

    if req.clean_junk {
        let freed: u64 = report
            .junk
            .iter()
            .map(|j| {
                let _ = fs::remove_dir_all(&j.path);
                j.size.saturating_sub(dir_size(&j.path))
            })
            .sum();
        done.push(format!("Nettoyage : {:.1} Mo libérés", freed as f64 / 1_048_576.0));
    }

    if req.apply_options {
        let path = inst.game_dir.join("options.txt");
        if let Ok(text) = fs::read_to_string(&path) {
            backup(&path)?;
            let values: Vec<(&str, String)> = report.options.iter().map(|o| (o.key, o.recommended.clone())).collect();
            fs::write(&path, upsert(&text, ':', &values))?;
            done.push(format!("options.txt : {} réglage(s) optimisé(s)", values.len()));
        } else {
            done.push("options.txt absent : lancez l'instance une fois puis réessayez".into());
        }
    }

    if req.apply_memory {
        match mmc_cfg(inst).filter(|_| report.can_apply_memory) {
            Some(cfg) => {
                let text = fs::read_to_string(&cfg)?;
                backup(&cfg)?;
                let mem = report.recommended_memory_mb;
                let values = [
                    ("OverrideMemory", "true".to_owned()),
                    ("MaxMemAlloc", mem.to_string()),
                    ("MinMemAlloc", mem.min(1024).to_string()),
                    ("OverrideJavaArgs", "true".to_owned()),
                    ("JvmArgs", RECOMMENDED_JVM_ARGS.to_owned()),
                ];
                fs::write(&cfg, upsert(&text, '=', &values))?;
                done.push(format!("Mémoire : {mem} Mo + flags G1 (fermez le launcher avant de lancer)"));
            }
            None => done.push("Mémoire : à régler dans le launcher (écriture prise en charge pour Prism/MultiMC)".into()),
        }
    }
    Ok(done)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mod_keys_strip_versions() {
        assert_eq!(mod_key("sodium-fabric-0.6.0+mc1.21.1.jar"), "sodium-fabric");
        assert_eq!(mod_key("lithium-fabric-mc1.21.1-0.13.0.jar"), "lithium-fabric");
        assert_eq!(mod_key("ferritecore-7.0.0-neoforge.jar"), "ferritecore");
        assert_eq!(mod_key("jei_v15.2.jar.disabled"), "jei");
    }

    #[test]
    fn memory_never_exceeds_half_ram() {
        assert_eq!(recommended_memory(200, 32768), 8192);
        assert_eq!(recommended_memory(200, 8192), 4096);
        assert_eq!(recommended_memory(5, 4096), 2048);
    }

    #[test]
    fn upsert_replaces_and_appends() {
        let out = upsert("renderDistance:24\nfov:0.5\n", ':', &[("renderDistance", "10".into()), ("maxFps", "260".into())]);
        assert_eq!(out, "renderDistance:10\nfov:0.5\nmaxFps:260\n");
    }

    #[test]
    fn perf_mods_depend_on_loader() {
        let names = |l, mc| perf_specs(l, mc).iter().map(|s| s.0).collect::<Vec<_>>();
        assert!(names("Fabric 0.16", "1.21.1").contains(&"Sodium"));
        assert!(names("NeoForge 21.1", "1.21.1").contains(&"Sodium"));
        assert!(names("Forge 47.4", "1.20.1").contains(&"Embeddium"));
        assert!(names("Vanilla", "1.21.1").is_empty());
    }

    #[test]
    fn options_preset_caps_distances() {
        let presets = option_presets();
        let rd = presets.iter().find(|p| p.0 == "renderDistance").unwrap();
        assert_eq!((rd.2)(Some("32")), "10");
        assert_eq!((rd.2)(Some("6")), "6");
    }
}
