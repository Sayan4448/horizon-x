//! Installation, connexion et réglage des fournisseurs IA depuis l'Assistant.
//! Seuls les installateurs officiels sont lancés (winget, npm, pip), sans shell et avec des
//! arguments fixes : Horizon X ne télécharge aucun binaire lui-même.

use super::{Transport, cli, def, http, models};
use crate::{error::AppError, hardware, settings, sys};
use serde::Serialize;
use std::{
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::mpsc,
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

const INSTALL_TIMEOUT: Duration = Duration::from_secs(20 * 60);
/// Fenêtre de console visible, pour les connexions interactives.
const CREATE_NEW_CONSOLE: u32 = 0x0000_0010;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Installer {
    Winget(&'static str),
    Npm(&'static str),
    Pip(&'static str),
}

pub fn installer(id: &str) -> Option<Installer> {
    Some(match id {
        "claude" => Installer::Winget("Anthropic.ClaudeCode"),
        "opencode" => Installer::Winget("SST.opencode"),
        "ollama" => Installer::Winget("Ollama.Ollama"),
        "lmstudio" => Installer::Winget("ElementLabs.LMStudio"),
        "gemini" => Installer::Npm("@google/gemini-cli"),
        "codex" => Installer::Npm("@openai/codex"),
        "aider" => Installer::Pip("aider-install"),
        _ => return None,
    })
}

impl Installer {
    /// Outil requis, paquet officiel et arguments fixes.
    pub fn command(self) -> (&'static str, &'static str, Vec<&'static str>) {
        match self {
            Self::Winget(id) => ("winget", id, vec!["install", "--id", id, "-e", "--accept-source-agreements", "--accept-package-agreements"]),
            Self::Npm(pkg) => ("npm", pkg, vec!["install", "-g", pkg]),
            Self::Pip(pkg) => ("pip", pkg, vec!["install", pkg]),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallPlan {
    /// `winget`, `npm` ou `pip`.
    pub tool: &'static str,
    pub package: &'static str,
    /// Ligne de commande affichée avant confirmation.
    pub command: String,
    pub tool_found: bool,
}

#[derive(Debug, Serialize)]
pub struct InstallResult {
    pub ok: bool,
    /// Fin de la sortie de l'installateur.
    pub output: String,
}

pub fn install_plan(id: &str) -> Option<InstallPlan> {
    let (tool, package, args) = installer(id)?.command();
    Some(InstallPlan { tool, package, command: format!("{tool} {}", args.join(" ")), tool_found: cli::locate(tool).is_some() })
}

pub fn install(id: &str) -> Result<InstallResult, AppError> {
    let inst = installer(id).ok_or_else(|| AppError::Invalid(format!("aucun installateur officiel pour « {id} »")))?;
    let (tool, _, args) = inst.command();
    let tool_path = cli::locate(tool).ok_or_else(|| AppError::NotFound(format!("« {tool} » introuvable : installe-le d'abord")))?;
    let mut cmd = sys::command(&tool_path);
    cmd.args(&args);
    let (mut ok, mut output) = exec(cmd, INSTALL_TIMEOUT)?;
    // aider-install pose seulement l'installateur : il faut le lancer pour installer aider.
    if ok && matches!(inst, Installer::Pip(_)) {
        let sibling = Path::new(&tool_path).with_file_name("aider-install.exe");
        let runner = if sibling.exists() { Some(sibling.display().to_string()) } else { cli::locate("aider-install") };
        match runner {
            Some(path) => {
                let (ok2, out2) = exec(sys::command(&path), INSTALL_TIMEOUT)?;
                ok = ok2;
                output = tail(&format!("{output}\n{out2}"), 3000);
            }
            None => {
                ok = false;
                output += "\naider-install installé mais introuvable : lance « aider-install » dans un terminal.";
            }
        }
    }
    // winget refuse parfois un paquet déjà installé : la présence de l'outil fait foi.
    if !ok && matches!(inst, Installer::Winget(_)) && installed(id) {
        ok = true;
    }
    Ok(InstallResult { ok, output })
}

fn installed(id: &str) -> bool {
    match def(id).map(|d| d.transport) {
        Ok(Transport::Cli(bin)) => cli::locate(bin).is_some(),
        Ok(Transport::Ollama) => cli::locate("ollama").is_some(),
        Ok(Transport::LmStudio) => cli::locate("lms").is_some(),
        _ => false,
    }
}

/// Lance un programme et renvoie (succès, fin de stdout + stderr) ; tué après `timeout`.
fn exec(mut cmd: Command, timeout: Duration) -> Result<(bool, String), AppError> {
    cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let child = cmd.spawn()?;
    let pid = child.id();
    let (tx, rx) = mpsc::channel();
    thread::spawn(move || {
        let _ = tx.send(child.wait_with_output());
    });
    match rx.recv_timeout(timeout) {
        Ok(out) => {
            let out = out?;
            let text = format!("{}\n{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
            Ok((out.status.success(), tail(text.trim(), 3000)))
        }
        Err(_) => {
            let _ = sys::run("taskkill", &["/PID", &pid.to_string(), "/T", "/F"]);
            Err(AppError::Io(format!("délai dépassé ({} s)", timeout.as_secs())))
        }
    }
}

fn tail(s: &str, n: usize) -> String {
    let count = s.chars().count();
    s.chars().skip(count.saturating_sub(n)).collect()
}

// ---------- Connexion des CLI ----------

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliStatus {
    pub path: Option<String>,
    pub version: Option<String>,
    /// None : état inconnu.
    pub logged_in: Option<bool>,
    /// Un bouton « Se connecter » a un sens (commande de login officielle).
    pub can_login: bool,
}

/// Commande de connexion officielle, interactive : lancée dans une console visible.
fn login_args(id: &str) -> Option<&'static [&'static str]> {
    Some(match id {
        // Claude Code et Gemini CLI demandent la connexion au premier lancement.
        "claude" | "gemini" => &[],
        "codex" => &["login"],
        "opencode" => &["auth", "login"],
        _ => return None,
    })
}

fn home() -> PathBuf {
    std::env::var_os("USERPROFILE").map(PathBuf::from).unwrap_or_default()
}

fn env_set(names: &[&str]) -> bool {
    names.iter().any(|n| std::env::var(n).is_ok_and(|v| !v.trim().is_empty()))
}

/// Détection simple : fichier d'identifiants de la CLI ou clé dans l'environnement.
fn logged_in(id: &str) -> Option<bool> {
    let h = home();
    let file = |p: &[&str]| p.iter().fold(h.clone(), |acc, part| acc.join(part)).exists();
    Some(match id {
        "claude" => file(&[".claude", ".credentials.json"]) || env_set(&["ANTHROPIC_API_KEY"]),
        "gemini" => file(&[".gemini", "oauth_creds.json"]) || env_set(&["GEMINI_API_KEY", "GOOGLE_API_KEY"]),
        "codex" => file(&[".codex", "auth.json"]) || env_set(&["OPENAI_API_KEY"]),
        "opencode" => file(&[".local", "share", "opencode", "auth.json"]),
        "aider" => {
            file(&[".aider.conf.yml"])
                || env_set(&["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "DEEPSEEK_API_KEY", "OPENROUTER_API_KEY", "GROQ_API_KEY"])
        }
        _ => return None,
    })
}

pub fn cli_status(id: &str) -> Result<CliStatus, AppError> {
    let Transport::Cli(bin) = def(id)?.transport else {
        return Err(AppError::Invalid(format!("« {id} » n'est pas une CLI")));
    };
    let path = cli::locate(bin);
    let version = path.as_ref().and_then(|p| {
        let mut cmd = sys::command(p);
        cmd.arg("--version");
        let (ok, out) = exec(cmd, Duration::from_secs(20)).ok()?;
        ok.then(|| out.lines().map(str::trim).find(|l| !l.is_empty()).unwrap_or_default().chars().take(80).collect())
    });
    Ok(CliStatus { logged_in: path.as_ref().and_then(|_| logged_in(id)), can_login: path.is_some() && login_args(id).is_some(), path, version })
}

/// Ouvre une console visible avec la commande de connexion : l'utilisateur s'y connecte lui-même.
pub fn login(id: &str) -> Result<(), AppError> {
    let Transport::Cli(bin) = def(id)?.transport else {
        return Err(AppError::Invalid(format!("« {id} » n'est pas une CLI")));
    };
    let args = login_args(id).ok_or_else(|| AppError::Invalid(format!("pas de connexion interactive pour « {id} »")))?;
    let path = cli::locate(bin).ok_or_else(|| AppError::NotFound(format!("CLI « {bin} » introuvable")))?;
    Command::new(path).args(args).current_dir(home()).creation_flags(CREATE_NEW_CONSOLE).spawn()?;
    Ok(())
}

// ---------- Pages de clés API ----------

pub fn key_page(id: &str) -> Option<&'static str> {
    Some(match id {
        "groq" => "https://console.groq.com/keys",
        "openrouter" => "https://openrouter.ai/keys",
        "mistral" => "https://console.mistral.ai/api-keys",
        "deepseek" => "https://platform.deepseek.com/api_keys",
        "xai" => "https://console.x.ai/",
        _ => return None,
    })
}

pub fn open_key_page(id: &str) -> Result<(), AppError> {
    let url = key_page(id).ok_or_else(|| AppError::Invalid(format!("pas de page de clé pour « {id} »")))?;
    sys::command("explorer.exe").arg(url).spawn()?;
    Ok(())
}

// ---------- Test de connexion ----------

#[derive(Debug, Serialize)]
pub struct TestResult {
    pub reply: String,
    pub ms: u64,
}

pub fn test(id: &str) -> Result<TestResult, AppError> {
    let provider = def(id)?;
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let work_dir = std::env::temp_dir().join("horizon-x-ai").join(format!("test-{stamp}"));
    std::fs::create_dir_all(&work_dir)?;
    let chat = [
        http::ChatMessage { role: "system", text: "Test de connexion : réponds uniquement « OK ».".into(), images: Vec::new() },
        http::ChatMessage { role: "user", text: "ping".into(), images: Vec::new() },
    ];
    let start = Instant::now();
    let reply = super::dispatch(provider, &chat, &[], &work_dir, false);
    let _ = std::fs::remove_dir_all(&work_dir);
    Ok(TestResult { reply: reply?.chars().take(200).collect(), ms: start.elapsed().as_millis() as u64 })
}

// ---------- Modèles conseillés ----------

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Recommended {
    pub model: String,
    /// Codes traduits côté interface : default, known, free, fast, fits, tooBig, vision.
    pub reasons: Vec<&'static str>,
    /// Mémoire estimée (Go) pour un modèle local.
    pub size_gb: Option<f64>,
    /// Conseillé (raison positive) plutôt que simplement listé.
    pub recommended: bool,
}

/// Modèles documentés des CLI (alias acceptés par `--model`) : elles ne listent rien elles-mêmes.
fn cli_known(id: &str) -> &'static [&'static str] {
    match id {
        "claude" => &["sonnet", "opus", "haiku"],
        "gemini" => &["gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.5-flash-lite"],
        "codex" => &["gpt-5-codex", "gpt-5"],
        "aider" => &["sonnet", "deepseek", "flash"],
        _ => &[],
    }
}

/// Taille en milliards de paramètres lue dans le nom (`llama3.1:8b`, `mixtral-8x7b`, `gpt-oss-120b`).
fn params_b(name: &str) -> Option<f64> {
    let s = name.to_ascii_lowercase();
    let b = s.as_bytes();
    for (i, &c) in b.iter().enumerate() {
        if c != b'b' || i == 0 || b.get(i + 1).is_some_and(|n| n.is_ascii_alphanumeric()) {
            continue;
        }
        let Some(start) = (0..i).rev().take_while(|&j| b[j].is_ascii_digit() || b[j] == b'.').last() else {
            continue;
        };
        if start > 0 && b[start - 1].is_ascii_alphabetic() && b[start - 1] != b'x' && b[start - 1] != b'e' {
            continue;
        }
        let Ok(mut value) = s[start..i].parse::<f64>() else {
            continue;
        };
        // Mélange d'experts « 8x7b ».
        if start >= 2 && b[start - 1] == b'x' {
            let m_start = (0..start - 1).rev().take_while(|&j| b[j].is_ascii_digit()).last();
            if let Some(m) = m_start.and_then(|m| s[m..start - 1].parse::<f64>().ok()) {
                value *= m;
            }
        }
        return Some(value);
    }
    None
}

fn is_vision(name: &str) -> bool {
    let s = name.to_ascii_lowercase();
    ["vision", "-vl", "vl-", "vl:", "llava", "gemma3", "gemma-3", "pixtral", "gpt-4o", "gemini", "llama-4", "llama4", "moondream", "minicpm-v", "qwen2.5vl"]
        .iter()
        .any(|k| s.contains(k))
}

fn is_chat(name: &str) -> bool {
    let s = name.to_ascii_lowercase();
    !["embed", "whisper", "tts", "guard", "moderation", "rerank", "orpheus", "playai"].iter().any(|k| s.contains(k))
}

/// Mémoire (Go) pour un modèle quantifié Q4 : ~0,6 Go par milliard de paramètres + contexte.
fn local_size_gb(params: f64) -> f64 {
    (params * 0.6 + 1.0).round()
}

/// Classe les modèles réellement listés par le fournisseur. `budget_gb` : mémoire pour un modèle local.
pub fn rank(id: &str, models: &[String], default: &str, budget_gb: Option<f64>, vision: bool) -> Vec<Recommended> {
    let mut list: Vec<String> = models.iter().filter(|m| is_chat(m)).cloned().collect();
    if !default.is_empty() && !list.iter().any(|m| m == default) {
        list.insert(0, default.to_owned());
    }
    let mut scored: Vec<(i32, Recommended)> = list
        .into_iter()
        .map(|model| {
            let (mut score, mut reasons, mut size_gb) = (0, Vec::new(), None);
            if model == default {
                score += 100;
                reasons.push("default");
            }
            let params = params_b(&model);
            match id {
                "openrouter" if model.ends_with(":free") => {
                    score += 50 + params.map_or(0, |p| p.min(400.0) as i32 / 10);
                    reasons.push("free");
                }
                "groq" if params.is_some_and(|p| p >= 30.0) => {
                    score += 40 + params.map_or(0, |p| p.min(400.0) as i32 / 10);
                    reasons.push("fast");
                }
                "ollama" | "lmstudio" => {
                    if let (Some(p), Some(budget)) = (params, budget_gb) {
                        let need = local_size_gb(p);
                        size_gb = Some(need);
                        if need <= budget {
                            // Le plus gros modèle qui tient est le plus capable.
                            score += 30 + (need / budget * 30.0) as i32;
                            reasons.push("fits");
                        } else {
                            score -= 50;
                            reasons.push("tooBig");
                        }
                    }
                }
                _ => {}
            }
            if vision {
                if is_vision(&model) {
                    score += 80;
                    reasons.push("vision");
                } else {
                    score -= 30;
                }
            }
            let recommended = score > 0;
            (score, Recommended { model, reasons, size_gb, recommended })
        })
        .collect();
    scored.sort_by(|a, b| b.0.cmp(&a.0));
    scored.into_iter().map(|(_, r)| r).collect()
}

/// Mémoire utilisable par un modèle local : VRAM de la meilleure carte, sinon la moitié de la RAM.
fn budget_gb() -> Option<f64> {
    let specs = hardware::specs().ok()?;
    let gb = |b: u64| b as f64 / 1024f64.powi(3);
    let vram = specs.gpus.iter().filter_map(|g| g.vram_bytes).max().map(gb).filter(|v| *v >= 2.0);
    Some(vram.unwrap_or(gb(specs.ram_bytes) / 2.0))
}

pub fn recommended(id: &str, vision: bool) -> Result<Vec<Recommended>, AppError> {
    let d = def(id)?;
    let (default, budget) = match d.transport {
        Transport::Cli(_) => {
            return Ok(cli_known(id)
                .iter()
                .map(|m| Recommended { model: (*m).to_owned(), reasons: vec!["known"], size_gb: None, recommended: true })
                .collect());
        }
        Transport::Ollama | Transport::LmStudio => ("", budget_gb()),
        Transport::OpenAi(_, default) => (default, None),
    };
    Ok(rank(id, &models(id)?, default, budget, vision))
}

/// Modèle Ollama à télécharger selon la mémoire (famille Gemma 3, qui lit aussi les images).
pub fn pull_suggestion_for(budget_gb: f64) -> &'static str {
    match budget_gb {
        b if b >= 20.0 => "gemma3:27b",
        b if b >= 10.0 => "gemma3:12b",
        b if b >= 4.0 => "gemma3:4b",
        _ => "gemma3:1b",
    }
}

pub fn pull_suggestion() -> &'static str {
    pull_suggestion_for(budget_gb().unwrap_or(0.0))
}

#[derive(Debug, Serialize)]
pub struct PullProgress {
    pub status: String,
    pub completed: Option<u64>,
    pub total: Option<u64>,
}

pub fn pull(model: &str, on: impl FnMut(PullProgress)) -> Result<(), AppError> {
    let valid = !model.is_empty() && model.len() < 120 && model.chars().all(|c| c.is_ascii_alphanumeric() || ":._-/".contains(c));
    if !valid {
        return Err(AppError::Invalid(format!("nom de modèle invalide : {model}")));
    }
    http::ollama_pull(&settings::load().ollama_url, model, on)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(v: &[Recommended]) -> Vec<&str> {
        v.iter().map(|r| r.model.as_str()).collect()
    }

    #[test]
    fn install_commands_are_fixed_and_official() {
        let (tool, pkg, args) = installer("opencode").unwrap().command();
        assert_eq!((tool, pkg), ("winget", "SST.opencode"));
        assert_eq!(args, ["install", "--id", "SST.opencode", "-e", "--accept-source-agreements", "--accept-package-agreements"]);
        assert_eq!(installer("claude"), Some(Installer::Winget("Anthropic.ClaudeCode")));
        assert_eq!(installer("ollama"), Some(Installer::Winget("Ollama.Ollama")));
        assert_eq!(installer("lmstudio"), Some(Installer::Winget("ElementLabs.LMStudio")));
        assert_eq!(installer("gemini").unwrap().command().2, ["install", "-g", "@google/gemini-cli"]);
        assert_eq!(installer("codex").unwrap().command().2, ["install", "-g", "@openai/codex"]);
        assert_eq!(installer("aider").unwrap().command(), ("pip", "aider-install", vec!["install", "aider-install"]));
        // Cloud : rien à installer.
        assert!(installer("groq").is_none());
    }

    #[test]
    fn params_parsed_from_names() {
        assert_eq!(params_b("llama3.1:8b"), Some(8.0));
        assert_eq!(params_b("llama-3.3-70b-versatile"), Some(70.0));
        assert_eq!(params_b("deepseek-r1:1.5b"), Some(1.5));
        assert_eq!(params_b("mixtral-8x7b-32768"), Some(56.0));
        assert_eq!(params_b("openai/gpt-oss-120b"), Some(120.0));
        assert_eq!(params_b("llama3:latest"), None);
        assert_eq!(params_b("mistral-small-latest"), None);
        assert_eq!(params_b("nomic-embed-text"), None);
        assert_eq!(params_b("search-web"), None);
    }

    #[test]
    fn openrouter_prefers_free_models() {
        let list: Vec<String> = ["openai/gpt-4o", "meta-llama/llama-3.3-70b-instruct:free", "mistralai/mistral-7b-instruct:free"].map(String::from).into();
        let r = rank("openrouter", &list, "", None, false);
        assert_eq!(names(&r), ["meta-llama/llama-3.3-70b-instruct:free", "mistralai/mistral-7b-instruct:free", "openai/gpt-4o"]);
        assert!(r[0].reasons.contains(&"free") && !r[2].recommended);
    }

    #[test]
    fn groq_default_first_then_big_models_and_no_audio() {
        let list: Vec<String> = ["llama-3.1-8b-instant", "whisper-large-v3", "openai/gpt-oss-120b", "llama-3.3-70b-versatile"].map(String::from).into();
        let r = rank("groq", &list, "llama-3.3-70b-versatile", None, false);
        assert_eq!(names(&r), ["llama-3.3-70b-versatile", "openai/gpt-oss-120b", "llama-3.1-8b-instant"]);
    }

    #[test]
    fn local_models_fit_vram() {
        let list: Vec<String> = ["llama3.1:70b", "qwen2.5:14b", "llama3.2:3b"].map(String::from).into();
        let r = rank("ollama", &list, "", Some(12.0), false);
        assert_eq!(names(&r), ["qwen2.5:14b", "llama3.2:3b", "llama3.1:70b"]);
        assert_eq!(r[2].reasons, ["tooBig"]);
        assert!(!r[2].recommended);
    }

    #[test]
    fn vision_models_lead_when_images_attached() {
        let list: Vec<String> = ["llama3.1:8b", "gemma3:4b"].map(String::from).into();
        let r = rank("ollama", &list, "", Some(8.0), true);
        assert_eq!(r[0].model, "gemma3:4b");
        assert!(r[0].reasons.contains(&"vision"));
    }

    #[test]
    fn documented_default_added_even_if_unlisted() {
        let r = rank("mistral", &[], "mistral-small-latest", None, false);
        assert_eq!(names(&r), ["mistral-small-latest"]);
    }

    #[test]
    fn pull_suggestion_scales_with_memory() {
        assert_eq!(pull_suggestion_for(24.0), "gemma3:27b");
        assert_eq!(pull_suggestion_for(12.0), "gemma3:12b");
        assert_eq!(pull_suggestion_for(6.0), "gemma3:4b");
        assert_eq!(pull_suggestion_for(2.0), "gemma3:1b");
    }

    #[test]
    fn only_cli_providers_have_login() {
        assert!(login_args("codex").is_some() && login_args("opencode").is_some());
        assert!(login_args("aider").is_none() && login_args("groq").is_none());
    }
}
