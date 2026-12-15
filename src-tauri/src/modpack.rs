//! Constructeur de modpacks Minecraft : valide la proposition de l'IA (bloc `horizon-modpack`),
//! résout les mods via l'API Modrinth (dépendances requises, mods de performance), puis télécharge
//! UNIQUEMENT depuis `cdn.modrinth.com` avec vérification sha512. N'écrase ni ne supprime jamais
//! un fichier existant. Ne lance ni Java ni le jeu.

use crate::error::AppError;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha512};
use std::{
    collections::HashSet,
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    time::Duration,
};

const API: &str = "https://api.modrinth.com/v2";
const CDN_HOST: &str = "cdn.modrinth.com";
const MAX_PROPOSED: usize = 100;
const MAX_TOTAL: usize = 150;
const MAX_DEPTH: u8 = 4;
const MAX_FILE_BYTES: u64 = 200 * 1024 * 1024;
const UA: &str = concat!("HorizonX/", env!("CARGO_PKG_VERSION"), " (modpack builder)");

fn invalid<T>(m: impl Into<String>) -> Result<T, AppError> {
    Err(AppError::Invalid(m.into()))
}

// ───────────────────────── Proposition de l'IA ─────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ProposedMod {
    pub slug: String,
    #[serde(default)]
    pub why: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Proposal {
    #[serde(default)]
    pub name: String,
    pub mods: Vec<ProposedMod>,
}

/// Slug ou identifiant de projet Modrinth : sûr à insérer dans une URL.
pub fn valid_slug(s: &str) -> bool {
    (2..=64).contains(&s.len())
        && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        && !s.starts_with(['-', '_'])
}

pub fn valid_mc_version(v: &str) -> bool {
    let parts: Vec<&str> = v.split('.').collect();
    (2..=3).contains(&parts.len()) && parts.iter().all(|p| !p.is_empty() && p.len() <= 3 && p.chars().all(|c| c.is_ascii_digit()))
}

pub fn valid_loader(l: &str) -> bool {
    matches!(l, "fabric" | "neoforge" | "quilt" | "forge")
}

/// Extrait le bloc ```horizon-modpack``` (ou la réponse entière si c'est du JSON) et le valide.
pub fn parse(text: &str) -> Result<Proposal, AppError> {
    let json = match text.find("```horizon-modpack") {
        Some(i) => {
            let rest = &text[i + "```horizon-modpack".len()..];
            rest.split("```").next().unwrap_or("").trim()
        }
        None => text.trim(),
    };
    let mut p: Proposal = serde_json::from_str(json).map_err(|e| AppError::Invalid(format!("bloc horizon-modpack illisible : {e}")))?;
    p.name = p.name.chars().filter(|c| !c.is_control()).take(60).collect::<String>().trim().to_owned();
    let mut seen = HashSet::new();
    let mut kept = Vec::new();
    for m in p.mods {
        let slug = m.slug.trim().to_ascii_lowercase();
        if !valid_slug(&slug) {
            return invalid(format!("slug de mod invalide : « {} »", m.slug.chars().take(40).collect::<String>()));
        }
        if seen.insert(slug.clone()) {
            kept.push(ProposedMod { slug, why: m.why.chars().filter(|c| !c.is_control()).take(200).collect() });
        }
    }
    if kept.is_empty() {
        return invalid("aucun mod dans la proposition");
    }
    if kept.len() > MAX_PROPOSED {
        return invalid(format!("trop de mods ({}, maximum {MAX_PROPOSED})", kept.len()));
    }
    p.mods = kept;
    Ok(p)
}

// ───────────────────────── Plan résolu ─────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedMod {
    pub slug: String,
    pub project_id: String,
    pub title: String,
    pub version: String,
    pub filename: String,
    pub url: String,
    pub sha512: String,
    pub size: u64,
    /// "ai" | "dependency" | "performance"
    pub reason: String,
    pub required_by: Option<String>,
    pub game_versions: Vec<String>,
    pub loaders: Vec<String>,
    pub incompatible: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Missing {
    pub slug: String,
    pub reason: String,
    /// Mod de performance ajouté d'office : son absence n'est pas une erreur.
    pub optional: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub mc_version: String,
    pub loader: String,
    pub mods: Vec<PlannedMod>,
    pub missing: Vec<Missing>,
    pub total_size: u64,
}

fn perf_mods(loader: &str) -> &'static [&'static str] {
    match loader {
        "fabric" | "quilt" => &["sodium", "lithium", "ferrite-core", "modernfix", "entityculling"],
        "neoforge" => &["sodium", "ferrite-core", "modernfix", "entityculling"],
        _ => &["ferrite-core", "modernfix", "entityculling"],
    }
}

/// Chargeurs acceptés : Quilt exécute aussi les mods Fabric.
fn loader_set(loader: &str) -> Vec<String> {
    if loader == "quilt" { vec!["quilt".into(), "fabric".into()] } else { vec![loader.to_owned()] }
}

/// Hôte autorisé pour un téléchargement : HTTPS vers cdn.modrinth.com, sans identifiants ni port.
pub fn cdn_url_ok(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else { return false };
    let (host, path) = rest.split_once('/').unwrap_or((rest, ""));
    host == CDN_HOST && !path.is_empty() && !url.contains('@') && !url.contains('\\')
}

/// Nom de fichier .jar simple (aucun séparateur, aucun `..`).
pub fn filename_ok(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    (5..=150).contains(&name.len())
        && lower.ends_with(".jar")
        && !name.contains("..")
        && name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | '+' | '(' | ')' | ' '))
        && !name.starts_with(['.', ' '])
}

#[cfg(test)]
pub fn sha512_hex(data: &[u8]) -> String {
    let mut h = Sha512::new();
    h.update(data);
    h.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

fn hex128(s: &str) -> bool {
    s.len() == 128 && s.chars().all(|c| c.is_ascii_hexdigit())
}

/// Meilleure version : la plus récente en `release`, sinon la plus récente (l'API les renvoie par date décroissante).
pub fn pick_version(versions: &Value) -> Option<&Value> {
    let list = versions.as_array()?;
    list.iter().find(|v| v["version_type"] == "release").or_else(|| list.first())
}

fn str_of(v: &Value) -> String {
    v.as_str().unwrap_or_default().to_owned()
}

fn str_list(v: &Value) -> Vec<String> {
    v.as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_owned)).collect()).unwrap_or_default()
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(120)))
        .max_redirects(0)
        .user_agent(UA)
        .build()
        .new_agent()
}

fn get_json(agent: &ureq::Agent, url: &str, query: &[(&str, String)]) -> Result<Option<Value>, AppError> {
    let mut req = agent.get(url);
    for (k, v) in query {
        req = req.query(k, v);
    }
    match req.call() {
        Ok(mut resp) => resp
            .body_mut()
            .read_json::<Value>()
            .map(Some)
            .map_err(|e| AppError::Io(format!("réponse Modrinth illisible : {e}"))),
        Err(ureq::Error::StatusCode(404)) => Ok(None),
        Err(ureq::Error::StatusCode(429)) => Err(AppError::Io("Modrinth limite le débit (429) : réessaie dans une minute".into())),
        Err(e) => Err(AppError::Io(format!("Modrinth injoignable : {e}"))),
    }
}

struct Resolver {
    agent: ureq::Agent,
    mc: String,
    loader: String,
    mods: Vec<PlannedMod>,
    ids: HashSet<String>,
    missing: Vec<Missing>,
}

impl Resolver {
    fn miss(&mut self, slug: &str, reason: &str, optional: bool) {
        if !self.missing.iter().any(|m| m.slug == slug) {
            self.missing.push(Missing { slug: slug.to_owned(), reason: reason.to_owned(), optional });
        }
    }

    fn resolve(&mut self, ident: &str, reason: &str, required_by: Option<&str>, depth: u8) -> Result<(), AppError> {
        let optional = reason == "performance";
        if !valid_slug(ident) {
            self.miss(ident, "identifiant invalide", optional);
            return Ok(());
        }
        if self.mods.len() >= MAX_TOTAL {
            self.miss(ident, "limite de mods atteinte", optional);
            return Ok(());
        }
        let Some(project) = get_json(&self.agent, &format!("{API}/project/{ident}"), &[])? else {
            self.miss(ident, "mod introuvable sur Modrinth", optional);
            return Ok(());
        };
        let pid = str_of(&project["id"]);
        let slug = str_of(&project["slug"]);
        if !valid_slug(&pid) || !valid_slug(&slug) {
            self.miss(ident, "réponse Modrinth inattendue", optional);
            return Ok(());
        }
        if project["project_type"] != "mod" {
            self.miss(&slug, "ce n'est pas un mod (modpack, resource pack…)", optional);
            return Ok(());
        }
        if self.ids.contains(&pid) {
            return Ok(());
        }
        let loaders = serde_json::to_string(&loader_set(&self.loader)).unwrap_or_default();
        let games = serde_json::to_string(&[&self.mc]).unwrap_or_default();
        let versions = get_json(&self.agent, &format!("{API}/project/{pid}/version"), &[("loaders", loaders), ("game_versions", games)])?
            .unwrap_or(Value::Null);
        let Some(version) = pick_version(&versions) else {
            self.miss(&slug, &format!("aucune version pour {} {}", self.loader, self.mc), optional);
            return Ok(());
        };
        let files = version["files"].as_array().cloned().unwrap_or_default();
        let Some(file) = files.iter().find(|f| f["primary"] == true).or_else(|| files.first()) else {
            self.miss(&slug, "version sans fichier", optional);
            return Ok(());
        };
        let (url, filename, sha512, size) = (str_of(&file["url"]), str_of(&file["filename"]), str_of(&file["hashes"]["sha512"]), file["size"].as_u64().unwrap_or(0));
        if !cdn_url_ok(&url) {
            self.miss(&slug, "URL de téléchargement refusée (hors cdn.modrinth.com)", optional);
            return Ok(());
        }
        if !filename_ok(&filename) || !hex128(&sha512) || size == 0 || size > MAX_FILE_BYTES {
            self.miss(&slug, "fichier refusé (nom, empreinte ou taille invalide)", optional);
            return Ok(());
        }
        self.ids.insert(pid.clone());
        let deps = version["dependencies"].as_array().cloned().unwrap_or_default();
        let incompatible = deps
            .iter()
            .filter(|d| d["dependency_type"] == "incompatible")
            .filter_map(|d| d["project_id"].as_str().map(str::to_owned))
            .collect();
        self.mods.push(PlannedMod {
            slug: slug.clone(),
            project_id: pid,
            title: str_of(&project["title"]),
            version: str_of(&version["version_number"]),
            filename,
            url,
            sha512,
            size,
            reason: reason.to_owned(),
            required_by: required_by.map(str::to_owned),
            game_versions: str_list(&version["game_versions"]),
            loaders: str_list(&version["loaders"]),
            incompatible,
        });
        if depth < MAX_DEPTH {
            for d in deps.iter().filter(|d| d["dependency_type"] == "required") {
                match d["project_id"].as_str() {
                    Some(id) => self.resolve(id, "dependency", Some(&slug), depth + 1)?,
                    None => self.miss(&format!("dépendance de {slug}"), "projet de dépendance inconnu", false),
                }
            }
        }
        Ok(())
    }
}

/// Résout la liste proposée + mods de performance pour ce MC/chargeur. Réseau (Modrinth, lecture seule).
pub fn resolve(mc_version: &str, loader: &str, proposed: &[ProposedMod]) -> Result<Plan, AppError> {
    if !valid_mc_version(mc_version) {
        return invalid("version de Minecraft invalide (ex. 1.21.1)");
    }
    if !valid_loader(loader) {
        return invalid("chargeur inconnu (fabric, neoforge, quilt, forge)");
    }
    if proposed.is_empty() || proposed.len() > MAX_PROPOSED {
        return invalid("liste de mods vide ou trop longue");
    }
    let mut r = Resolver { agent: agent(), mc: mc_version.to_owned(), loader: loader.to_owned(), mods: vec![], ids: HashSet::new(), missing: vec![] };
    for m in proposed {
        r.resolve(&m.slug, "ai", None, 0)?;
    }
    for slug in perf_mods(loader) {
        r.resolve(slug, "performance", None, 0)?;
    }
    let total_size = r.mods.iter().map(|m| m.size).sum();
    Ok(Plan { mc_version: mc_version.to_owned(), loader: loader.to_owned(), mods: r.mods, missing: r.missing, total_size })
}

// ───────────────────────── Test (hors ligne) ─────────────────────────

/// Vérifie le plan : versions/chargeur compatibles, aucune incompatibilité déclarée, pas de doublon de fichier.
pub fn check(plan: &Plan) -> Vec<String> {
    let mut issues = Vec::new();
    let accepted = loader_set(&plan.loader);
    for m in &plan.mods {
        if !m.game_versions.iter().any(|v| *v == plan.mc_version) {
            issues.push(format!("{} : version {} non déclarée compatible avec Minecraft {}", m.title, m.version, plan.mc_version));
        }
        if !m.loaders.iter().any(|l| accepted.contains(l)) {
            issues.push(format!("{} : chargeur {} non pris en charge par cette version", m.title, plan.loader));
        }
        for other in &plan.mods {
            if m.incompatible.contains(&other.project_id) {
                issues.push(format!("{} est déclaré incompatible avec {}", m.title, other.title));
            }
        }
    }
    let mut names = HashSet::new();
    for m in &plan.mods {
        if !names.insert(m.filename.to_ascii_lowercase()) {
            issues.push(format!("fichier en double : {}", m.filename));
        }
    }
    issues
}

// ───────────────────────── Installation ─────────────────────────

#[derive(Debug, Clone, Serialize)]
pub struct Progress {
    pub index: usize,
    pub total: usize,
    pub name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallReport {
    pub written: Vec<String>,
    /// Déjà présents : laissés intacts.
    pub skipped: Vec<String>,
    pub failed: Vec<String>,
    pub mods_dir: String,
}

/// Dossier cible : existant, absolu, ni racine de disque ni dossier système.
pub fn validate_folder(folder: &Path) -> Result<PathBuf, AppError> {
    let dir = folder.canonicalize().map_err(|_| AppError::NotFound(format!("dossier introuvable : {}", folder.display())))?;
    if !dir.is_dir() {
        return invalid("la cible n'est pas un dossier");
    }
    let shown = dir.to_string_lossy().trim_start_matches(r"\\?\").to_owned();
    let norm = shown.replace('/', "\\").trim_end_matches('\\').to_ascii_lowercase();
    if norm.len() <= 2 {
        return invalid("choisis un dossier de jeu, pas la racine d'un disque");
    }
    for var in ["WINDIR", "ProgramFiles", "ProgramFiles(x86)", "ProgramData"] {
        if let Ok(p) = std::env::var(var) {
            let p = p.replace('/', "\\").trim_end_matches('\\').to_ascii_lowercase();
            if !p.is_empty() && (norm == p || norm.starts_with(&format!("{p}\\"))) {
                return invalid("dossier système refusé");
            }
        }
    }
    Ok(PathBuf::from(shown))
}

fn download(agent: &ureq::Agent, m: &PlannedMod, dest: &Path) -> Result<(), String> {
    let part = dest.with_extension("jar.horizon-part");
    let mut out = fs::OpenOptions::new().write(true).create_new(true).open(&part).map_err(|e| format!("écriture impossible : {e}"))?;
    let result = (|| -> Result<(), String> {
        let mut resp = agent.get(&m.url).call().map_err(|e| format!("téléchargement : {e}"))?;
        let mut reader = resp.body_mut().as_reader().take(m.size + 1);
        let (mut hasher, mut total, mut buf) = (Sha512::new(), 0u64, vec![0u8; 64 * 1024]);
        loop {
            let n = reader.read(&mut buf).map_err(|e| format!("lecture : {e}"))?;
            if n == 0 {
                break;
            }
            total += n as u64;
            hasher.update(&buf[..n]);
            out.write_all(&buf[..n]).map_err(|e| format!("écriture : {e}"))?;
        }
        if total != m.size {
            return Err(format!("taille reçue {total} ≠ {} annoncée", m.size));
        }
        let got: String = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();
        if !got.eq_ignore_ascii_case(&m.sha512) {
            return Err("empreinte sha512 incorrecte, fichier rejeté".into());
        }
        Ok(())
    })();
    drop(out);
    match result {
        // rename n'écrase pas un fichier créé entre-temps sous Windows ; sous Unix on revérifie.
        Ok(()) if dest.exists() => {
            let _ = fs::remove_file(&part);
            Err("existe déjà".into())
        }
        Ok(()) => fs::rename(&part, dest).map_err(|e| {
            let _ = fs::remove_file(&part);
            format!("renommage : {e}")
        }),
        Err(e) => {
            let _ = fs::remove_file(&part);
            Err(e)
        }
    }
}

/// Télécharge les mods du plan dans `<folder>/mods`. Revalide tout (le plan vient du frontend).
pub fn install(plan: &Plan, folder: &Path, mut on_progress: impl FnMut(Progress)) -> Result<InstallReport, AppError> {
    if !valid_mc_version(&plan.mc_version) || !valid_loader(&plan.loader) || plan.mods.is_empty() || plan.mods.len() > MAX_TOTAL {
        return invalid("plan invalide");
    }
    for m in &plan.mods {
        if !cdn_url_ok(&m.url) || !filename_ok(&m.filename) || !hex128(&m.sha512) || m.size == 0 || m.size > MAX_FILE_BYTES {
            return invalid(format!("mod refusé : {}", m.slug));
        }
    }
    let root = validate_folder(folder)?;
    let mods_dir = root.join("mods");
    fs::create_dir_all(&mods_dir)?;
    let agent = agent();
    let mut report = InstallReport { written: vec![], skipped: vec![], failed: vec![], mods_dir: mods_dir.display().to_string() };
    for (i, m) in plan.mods.iter().enumerate() {
        on_progress(Progress { index: i + 1, total: plan.mods.len(), name: m.title.clone() });
        let dest = mods_dir.join(&m.filename);
        if dest.exists() {
            report.skipped.push(m.filename.clone());
            continue;
        }
        match download(&agent, m, &dest) {
            Ok(()) => report.written.push(m.filename.clone()),
            Err(e) => report.failed.push(format!("{} : {e}", m.title)),
        }
    }
    write_readme(&root, plan, &report);
    Ok(report)
}

/// README de la liste installée ; n'écrase jamais un README existant.
fn write_readme(root: &Path, plan: &Plan, report: &InstallReport) {
    let mut text = format!("# Modpack Horizon X\n\nMinecraft {} · {}\n\n", plan.mc_version, plan.loader);
    for m in &plan.mods {
        let ok = report.written.contains(&m.filename) || report.skipped.contains(&m.filename);
        text += &format!("- {} {} ({}){}\n", m.title, m.version, m.reason, if ok { "" } else { " — NON INSTALLÉ" });
    }
    text += "\nSources : Modrinth (modrinth.com). Les mods sont dans le dossier `mods`.\n";
    if let Ok(mut f) = fs::OpenOptions::new().write(true).create_new(true).open(root.join("HORIZON-MODPACK.md")) {
        let _ = f.write_all(text.as_bytes());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_fenced_block_and_dedups() {
        let t = "Voici :\n```horizon-modpack\n{\"name\":\"Pack\",\"mods\":[{\"slug\":\"Sodium\",\"why\":\"fps\"},{\"slug\":\"sodium\"},{\"slug\":\"lithium\"}]}\n```\nfin";
        let p = parse(t).unwrap();
        assert_eq!(p.mods.len(), 2);
        assert_eq!(p.mods[0].slug, "sodium");
    }

    #[test]
    fn rejects_bad_slugs_and_empty() {
        assert!(parse(r#"{"mods":[{"slug":"../etc"}]}"#).is_err());
        assert!(parse(r#"{"mods":[{"slug":"a/b"}]}"#).is_err());
        assert!(parse(r#"{"mods":[]}"#).is_err());
        assert!(parse("pas du json").is_err());
        let many: Vec<_> = (0..101).map(|i| json!({"slug": format!("mod{i:03}")})).collect();
        assert!(parse(&json!({"mods": many}).to_string()).is_err());
    }

    #[test]
    fn version_and_loader_validation() {
        assert!(valid_mc_version("1.21.1") && valid_mc_version("1.20"));
        assert!(!valid_mc_version("1.21.1&x=1") && !valid_mc_version("latest") && !valid_mc_version("1"));
        assert!(valid_loader("fabric") && !valid_loader("fabric\"]"));
    }

    #[test]
    fn cdn_allowlist() {
        assert!(cdn_url_ok("https://cdn.modrinth.com/data/AANobbMI/versions/x/sodium.jar"));
        assert!(!cdn_url_ok("http://cdn.modrinth.com/data/x.jar"));
        assert!(!cdn_url_ok("https://cdn.modrinth.com.evil.com/x.jar"));
        assert!(!cdn_url_ok("https://evil.com/cdn.modrinth.com/x.jar"));
        assert!(!cdn_url_ok("https://cdn.modrinth.com@evil.com/x.jar"));
        assert!(!cdn_url_ok("https://cdn.modrinth.com:8443/x.jar"));
        assert!(!cdn_url_ok("https://cdn.modrinth.com"));
    }

    #[test]
    fn filename_safety() {
        assert!(filename_ok("sodium-fabric-0.6.0+mc1.21.1.jar"));
        assert!(!filename_ok("..\\evil.jar") && !filename_ok("a/b.jar") && !filename_ok("x.exe") && !filename_ok("a..b.jar"));
    }

    #[test]
    fn sha512_known_vector() {
        let abc = "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f";
        assert_eq!(sha512_hex(b"abc"), abc);
        assert!(hex128(abc) && !hex128("abc"));
    }

    #[test]
    fn picks_release_over_beta() {
        let v = json!([{"version_type":"beta","id":"1"},{"version_type":"release","id":"2"},{"version_type":"release","id":"3"}]);
        assert_eq!(pick_version(&v).unwrap()["id"], "2");
        let only_beta = json!([{"version_type":"beta","id":"1"}]);
        assert_eq!(pick_version(&only_beta).unwrap()["id"], "1");
        assert!(pick_version(&json!([])).is_none());
    }

    fn pm(slug: &str, pid: &str, incompatible: &[&str]) -> PlannedMod {
        PlannedMod {
            slug: slug.into(), project_id: pid.into(), title: slug.into(), version: "1".into(), filename: format!("{slug}.jar"),
            url: "https://cdn.modrinth.com/x.jar".into(), sha512: "0".repeat(128), size: 10, reason: "ai".into(), required_by: None,
            game_versions: vec!["1.21.1".into()], loaders: vec!["fabric".into()], incompatible: incompatible.iter().map(|s| s.to_string()).collect(),
        }
    }

    #[test]
    fn check_flags_conflicts_and_mismatch() {
        let mut plan = Plan { mc_version: "1.21.1".into(), loader: "fabric".into(), mods: vec![pm("a", "A", &["B"]), pm("b", "B", &[])], missing: vec![], total_size: 20 };
        assert_eq!(check(&plan).len(), 1);
        plan.mods[1].game_versions = vec!["1.20.1".into()];
        assert_eq!(check(&plan).len(), 2);
        plan.mods = vec![pm("a", "A", &[])];
        assert!(check(&plan).is_empty());
    }

    #[test]
    fn install_rejects_foreign_urls_before_touching_disk() {
        let mut bad = pm("a", "A", &[]);
        bad.url = "https://evil.example/x.jar".into();
        let plan = Plan { mc_version: "1.21.1".into(), loader: "fabric".into(), mods: vec![bad], missing: vec![], total_size: 10 };
        assert!(install(&plan, Path::new("."), |_| {}).is_err());
    }

    #[test]
    fn folder_must_not_be_drive_root() {
        assert!(validate_folder(Path::new("C:\\")).is_err());
        assert!(validate_folder(Path::new("C:\\definitely\\not\\here")).is_err());
    }

    /// Lecture seule de l'API Modrinth réelle : `cargo test -- --ignored`.
    #[test]
    #[ignore]
    fn live_modrinth_lookup() {
        let plan = resolve("1.21.1", "fabric", &[ProposedMod { slug: "sodium".into(), why: String::new() }]).unwrap();
        assert!(plan.mods.iter().any(|m| m.slug == "sodium"));
        assert!(plan.mods.iter().all(|m| cdn_url_ok(&m.url)));
        assert!(check(&plan).is_empty(), "{:?}", check(&plan));
    }
}
