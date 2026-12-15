//! Fournisseurs en ligne de commande, déjà connectés dans le terminal de l'utilisateur
//! (aucune clé API côté Horizon X).

use crate::{error::AppError, sys};
use winreg::{RegKey, enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE}};
use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
    process::Stdio,
    thread,
    time::{Duration, Instant},
};

const TIMEOUT: Duration = Duration::from_secs(240);

/// Chemin complet de la CLI : `where` renvoie aussi les scripts npm sans extension,
/// inutilisables par CreateProcess, d'où le filtre .exe/.cmd.
pub fn locate(bin: &str) -> Option<String> {
    let out = sys::command("where").arg(bin).env("PATH", fresh_path()).output().ok()?;
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .map(str::trim)
        .find(|l| l.ends_with(".exe") || l.ends_with(".cmd"))
        .map(str::to_owned)
}

/// PATH relu dans le registre : une CLI installée pendant que l'app tourne est trouvée sans redémarrage.
fn fresh_path() -> String {
    let read = |hive, key: &str| -> String {
        RegKey::predef(hive).open_subkey(key).and_then(|k| k.get_value::<String, _>("Path")).map(|v| expand(&v)).unwrap_or_default()
    };
    let machine = read(HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment");
    let user = read(HKEY_CURRENT_USER, "Environment");
    format!("{machine};{user};{}", std::env::var("PATH").unwrap_or_default())
}

/// Développe les `%VAR%` d'une valeur REG_EXPAND_SZ.
fn expand(value: &str) -> String {
    let mut out = String::new();
    let mut parts = value.split('%');
    out += parts.next().unwrap_or_default();
    let mut in_var = true;
    for part in parts {
        match (in_var, std::env::var(part)) {
            (true, Ok(v)) => out += &v,
            (true, Err(_)) => {
                out.push('%');
                out += part;
                // Pas une variable : le `%` suivant ouvre peut-être la vraie.
                continue;
            }
            (false, _) => out += part,
        }
        in_var = !in_var;
    }
    out
}

/// Lance une CLI et renvoie sa sortie standard. Le prompt passe par stdin quand c'est possible :
/// jamais dans une ligne de commande interprétée par cmd.exe.
/// `research` (Claude Code seulement) ajoute WebSearch : jamais WebFetch, Bash, Edit ni Write.
pub fn ask(provider: &str, bin: &str, model: Option<&str>, prompt: &str, images: &[PathBuf], work_dir: &Path, research: bool) -> Result<String, AppError> {
    let path = locate(bin).ok_or_else(|| AppError::NotFound(format!("CLI « {bin} » introuvable dans le PATH")))?;
    let mut cmd = sys::command(&path);
    let mut stdin: Option<String> = Some(prompt.to_owned());
    let image_list = images.iter().map(|p| p.display().to_string()).collect::<Vec<_>>();

    match provider {
        "claude" => {
            // Sans les réglages utilisateur (plugins, hooks, MCP) : réponse en ~1 s au lieu d'une minute.
            cmd.args(["-p", "--output-format", "text", "--setting-sources", "", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence"]);
            let tools = claude_tools(!images.is_empty(), research);
            cmd.args(["--tools", &tools]);
            if !tools.is_empty() {
                cmd.args(["--allowedTools", &tools]);
            }
            if !images.is_empty() {
                // Read limité au dossier des pièces jointes.
                cmd.arg("--add-dir").arg(work_dir);
            }
            if let Some(m) = model {
                cmd.args(["--model", m]);
            }
        }
        "gemini" => {
            // -p est ajouté après stdin ; les @chemins y joignent les images.
            let refs: String = image_list.iter().map(|p| format!(" @{p}")).collect();
            // « plan » : mode lecture seule, aucun outil d'écriture ni de commande.
            cmd.args(["--approval-mode", "plan", "-p", &format!("Réponds au dernier message de l'utilisateur.{refs}")]);
            if let Some(m) = model {
                cmd.args(["-m", m]);
            }
        }
        "codex" => {
            cmd.args(["exec", "--skip-git-repo-check", "--sandbox", "read-only"]);
            for img in &image_list {
                cmd.args(["-i", img]);
            }
            if let Some(m) = model {
                cmd.args(["-m", m]);
            }
            cmd.arg("-");
        }
        "opencode" => {
            // Prompt long : passé en fichier joint plutôt qu'en argument.
            let file = work_dir.join("prompt.md");
            std::fs::write(&file, prompt)?;
            // Le prompt contient des fichiers et pièces jointes non fiables : édition, shell et web interdits.
            let config = work_dir.join("opencode.json");
            std::fs::write(&config, r#"{"permission":{"edit":"deny","bash":"deny","webfetch":"deny"}}"#)?;
            cmd.env("OPENCODE_CONFIG", &config);
            cmd.args(["run", "-f"]).arg(&file);
            for img in &image_list {
                cmd.args(["-f", img]);
            }
            if let Some(m) = model {
                cmd.args(["-m", m]);
            }
            cmd.arg("Réponds au dernier message de l'utilisateur dans le fichier prompt.md joint.");
            stdin = None;
        }
        "aider" => {
            let file = work_dir.join("prompt.md");
            std::fs::write(&file, prompt)?;
            cmd.args(["--message-file"]).arg(&file).args(["--no-git", "--no-auto-commits", "--no-pretty", "--no-stream", "--chat-mode", "ask"]);
            // Pas de --yes-always : toute demande de confirmation reçoit « non » (stdin fermé).
            if let Some(m) = model {
                cmd.args(["--model", m]);
            }
            stdin = None;
        }
        // Antigravity (agy) : aucun mode lecture seule documenté, donc non proposé.
        other => return Err(AppError::Invalid(format!("fournisseur CLI « {other} » non pris en charge"))),
    }
    // Une recherche web enchaîne plusieurs requêtes : délai doublé.
    run(cmd, stdin, provider, if research { TIMEOUT * 2 } else { TIMEOUT })
}

/// Outils autorisés pour Claude Code : uniquement de la lecture.
fn claude_tools(images: bool, research: bool) -> String {
    let mut tools = Vec::new();
    if images {
        tools.push("Read");
    }
    // Pas de WebFetch : une page piégée pourrait faire sortir le contexte local par une URL.
    if research {
        tools.push("WebSearch");
    }
    tools.join(",")
}

fn run(mut cmd: std::process::Command, input: Option<String>, label: &str, timeout: Duration) -> Result<String, AppError> {
    cmd.current_dir(std::env::temp_dir())
        .stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = cmd.spawn()?;
    if let (Some(text), Some(mut pipe)) = (input, child.stdin.take()) {
        thread::spawn(move || {
            let _ = pipe.write_all(text.as_bytes());
        });
    }
    // Lecteurs séparés : un tube plein bloquerait la CLI avant sa fin.
    let reader = |mut pipe: Box<dyn Read + Send>| {
        thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = pipe.read_to_end(&mut buf);
            String::from_utf8_lossy(&buf).into_owned()
        })
    };
    let stdout = reader(Box::new(child.stdout.take().expect("stdout piped")));
    let stderr = reader(Box::new(child.stderr.take().expect("stderr piped")));

    let start = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if start.elapsed() > timeout {
            let _ = child.kill();
            return Err(AppError::Io(format!("{label} n'a pas répondu en {} s", timeout.as_secs())));
        }
        thread::sleep(Duration::from_millis(150));
    };
    let out = stdout.join().unwrap_or_default();
    let err = stderr.join().unwrap_or_default();
    if !status.success() || out.trim().is_empty() {
        let detail = if err.trim().is_empty() { &out } else { &err };
        let tail: String = detail.trim().chars().rev().take(400).collect::<Vec<_>>().into_iter().rev().collect();
        let lower = tail.to_lowercase();
        let hint = if tail.contains("401") || lower.contains("login") || lower.contains("auth") {
            format!("non connecté : lance `{label}` dans un terminal pour te connecter.\n")
        } else if lower.contains("model") {
            "modèle refusé : choisis un autre modèle ou vérifie la config de la CLI.\n".to_owned()
        } else {
            String::new()
        };
        return Err(AppError::Io(format!("{label} : {hint}{tail}")));
    }
    Ok(out.trim().to_owned())
}

#[cfg(test)]
mod tests {
    use super::{claude_tools, expand};

    #[test]
    fn claude_gets_read_only_tools() {
        assert_eq!(claude_tools(false, false), "");
        assert_eq!(claude_tools(true, true), "Read,WebSearch");
        for t in claude_tools(true, true).split(',') {
            assert!(!["Bash", "Edit", "Write", "NotebookEdit", "WebFetch"].contains(&t));
        }
    }

    #[test]
    fn expands_known_variables_only() {
        let home = std::env::var("USERPROFILE").unwrap();
        assert_eq!(expand(r"%USERPROFILE%\bin;C:\x"), format!(r"{home}\bin;C:\x"));
        assert_eq!(expand("50%NOPE_HX%"), "50%NOPE_HX%");
    }
}
