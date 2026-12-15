//! Optimisation d'un jeu appliquée en un clic. L'IA (skill game-optimizer) renvoie un bloc
//! ```horizon-tune``` de changements typés ; tout est revalidé ici (fichiers montrés à l'IA,
//! options de lancement filtrées, tweaks connus) avant d'écrire, et la dernière application
//! peut être annulée depuis ses sauvegardes `.horizon-bak`.

use crate::{ai::context, error::AppError, scanner, settings, tweaks};
use serde::{Deserialize, Deserializer, Serialize};
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
};
use sysinfo::{ProcessesToUpdate, System};

const MAX_CHANGES: usize = 40;
const MAX_LAUNCH_OPTION: usize = 120;
const MAX_KEY: usize = 128;
const MAX_VALUE: usize = 256;
const FILE_EXT: &[&str] = &["ini", "cfg", "json", "txt"];
const BACKUP_SUFFIX: &str = ".horizon-bak";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Change {
    File {
        path: String,
        key: String,
        #[serde(deserialize_with = "scalar")]
        value: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        section: Option<String>,
    },
    LaunchOption {
        #[serde(deserialize_with = "scalar")]
        value: String,
    },
    Tweak {
        id: String,
    },
}

/// Changement proposé, avec son explication pour l'interface.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Proposal {
    #[serde(flatten)]
    pub change: Change,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub why: String,
    /// `fps`, `quality` ou `latency`.
    #[serde(default)]
    pub impact: String,
}

#[derive(Debug, Serialize)]
pub struct Plan {
    pub changes: Vec<Proposal>,
    /// Changements écartés, avec la raison.
    pub rejected: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct Outcome {
    pub ok: bool,
    pub message: String,
}

/// Ce que la dernière application a modifié : sauvegardes à restaurer, tweaks à désactiver.
#[derive(Debug, Default, Serialize, Deserialize)]
struct Record {
    files: Vec<(PathBuf, PathBuf)>,
    vdf: Option<(PathBuf, PathBuf)>,
    tweaks: Vec<String>,
}

/// L'IA écrit parfois `"value": 0` au lieu de `"0"`.
fn scalar<'de, D: Deserializer<'de>>(d: D) -> Result<String, D::Error> {
    match serde_json::Value::deserialize(d)? {
        serde_json::Value::String(s) => Ok(s),
        v @ (serde_json::Value::Number(_) | serde_json::Value::Bool(_)) => Ok(v.to_string()),
        _ => Err(serde::de::Error::custom("valeur attendue : texte, nombre ou booléen")),
    }
}

fn impact(raw: &str) -> &'static str {
    match raw.trim().to_lowercase().as_str() {
        "quality" | "qualité" | "qualite" => "quality",
        "latency" | "latence" => "latency",
        _ => "fps",
    }
}

/// Contenu du bloc ```horizon-tune``` d'une réponse, ou le texte entier s'il n'y en a pas.
fn extract_block(text: &str) -> &str {
    let Some(start) = text.find("```horizon-tune") else { return text };
    let body = &text[start + "```horizon-tune".len()..];
    let body = body.split_once('\n').map_or("", |(_, b)| b);
    body.find("```").map_or(body, |end| &body[..end])
}

fn steam_app(game_id: &str) -> Option<&str> {
    game_id.strip_prefix("steam:").filter(|a| !a.is_empty() && a.chars().all(|c| c.is_ascii_digit()))
}

/// Valeur de réglage : chiffres, lettres et ponctuation inoffensive seulement
/// (pas de `;`, `//`, `\\`, `$`, `%`, guillemets, qui pourraient enchaîner des commandes dans un .cfg).
fn safe_value(s: &str) -> bool {
    s.chars().all(|c| c.is_ascii_alphanumeric() || " .,_:+-".contains(c)) && !s.contains("//")
}

/// Commandes `+` autorisées dans les options de lancement : réglages de rendu, jamais de
/// connexion, d'exécution de script ou de réglage serveur.
const PLUS_ALLOWED: &[&str] = &["+fps_max", "+cl_forcepreload", "+mat_queue_mode", "+cl_showfps", "+r_dynamic"];
/// Options `-` refusées : changent de jeu/mod, désactivent l'anti-triche ou ouvrent un débogage.
const DASH_DENIED: &[&str] = &["-insecure", "-game", "-hijack", "-allowdebug", "-condebug", "-netconport", "-tools", "-dev", "-console"];

fn launch_token_ok(t: &str) -> bool {
    let lower = t.to_ascii_lowercase();
    if lower.starts_with('+') {
        PLUS_ALLOWED.contains(&lower.as_str())
    } else if lower.starts_with('-') {
        !DASH_DENIED.contains(&lower.split('=').next().unwrap_or_default())
    } else {
        // argument d'une option (ex. `-threads 8`, `+fps_max 0`) : court et alphanumérique
        t.len() <= 16 && t.chars().all(|c| c.is_ascii_alphanumeric() || c == '.')
    }
}

fn bad_text(s: &str, extra: &[char]) -> bool {
    s.chars().any(|c| c.is_control() || extra.contains(&c))
}

/// Contrôle d'un changement : chemin parmi les fichiers montrés à l'IA, option de lancement
/// sans caractère d'interpréteur, tweak existant. Renvoie le changement nettoyé.
fn validate(change: &Change, steam: bool, allowed: &dyn Fn(&Path) -> bool) -> Result<Change, String> {
    match change {
        Change::File { path, key, value, section } => {
            let path = path.trim();
            let ext = Path::new(path).extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
            if !FILE_EXT.contains(&ext.as_str()) {
                return Err(format!("type de fichier non pris en charge : {path}"));
            }
            if !allowed(Path::new(path)) {
                return Err(format!("fichier non montré à l'IA : {path}"));
            }
            let key = key.trim();
            if key.is_empty() || key.len() > MAX_KEY || !key.chars().all(|c| c.is_ascii_alphanumeric() || "_.-".contains(c)) {
                return Err(format!("clé invalide : {key}"));
            }
            if value.len() > MAX_VALUE || !safe_value(value.trim()) {
                return Err(format!("valeur invalide pour {key}"));
            }
            let section = section.as_deref().map(str::trim).filter(|s| !s.is_empty());
            if section.is_some_and(|s| s.len() > MAX_KEY || bad_text(s, &['[', ']', '"'])) {
                return Err(format!("section invalide pour {key}"));
            }
            Ok(Change::File { path: path.to_owned(), key: key.to_owned(), value: value.trim().to_owned(), section: section.map(str::to_owned) })
        }
        Change::LaunchOption { value } => {
            if !steam {
                return Err("options de lancement : jeux Steam uniquement".into());
            }
            let value = value.split_whitespace().collect::<Vec<_>>().join(" ");
            // Pas de `%command%`, `;`, `&`, `|`, guillemets, chemins ni `:` (adresse IP/port) :
            // Steam passe ces options au jeu, et `+connect`/`+exec` seraient persistants.
            let safe = value.chars().all(|c| c.is_ascii_alphanumeric() || " -+_.=,".contains(c));
            if value.is_empty() || value.len() > MAX_LAUNCH_OPTION || !safe || !value.starts_with(['-', '+'])
                || !value.split(' ').all(launch_token_ok)
            {
                return Err(format!("option de lancement refusée : {value}"));
            }
            Ok(Change::LaunchOption { value })
        }
        Change::Tweak { id } => {
            let id = id.trim();
            tweaks::find(id).map(|_| Change::Tweak { id: id.to_owned() }).ok_or_else(|| format!("optimisation inconnue : {id}"))
        }
    }
}

/// Lit le bloc horizon-tune d'une réponse et ne garde que les changements valides pour ce jeu.
pub fn parse(game_id: &str, text: &str) -> Result<Plan, AppError> {
    parse_with(game_id, text, &context::is_allowed)
}

fn parse_with(game_id: &str, text: &str, allowed: &dyn Fn(&Path) -> bool) -> Result<Plan, AppError> {
    let json: serde_json::Value =
        serde_json::from_str(extract_block(text).trim()).map_err(|e| AppError::Invalid(format!("bloc horizon-tune illisible : {e}")))?;
    let items = match json {
        serde_json::Value::Array(a) => a,
        serde_json::Value::Object(mut o) => match o.remove("changes") {
            Some(serde_json::Value::Array(a)) => a,
            _ => return Err(AppError::Invalid("bloc horizon-tune : liste « changes » attendue".into())),
        },
        _ => return Err(AppError::Invalid("bloc horizon-tune : liste attendue".into())),
    };
    let steam = steam_app(game_id).is_some();
    let mut plan = Plan { changes: Vec::new(), rejected: Vec::new() };
    for item in items.into_iter().take(MAX_CHANGES) {
        match serde_json::from_value::<Proposal>(item) {
            Ok(p) => match validate(&p.change, steam, allowed) {
                Ok(change) if !plan.changes.iter().any(|c| c.change == change) => {
                    plan.changes.push(Proposal { change, label: p.label.trim().to_owned(), why: p.why.trim().to_owned(), impact: impact(&p.impact).to_owned() })
                }
                Ok(_) => {}
                Err(e) => plan.rejected.push(e),
            },
            Err(e) => plan.rejected.push(format!("changement mal formé : {e}")),
        }
    }
    Ok(plan)
}

// ---------- Édition clé=valeur ciblée ----------

#[derive(Clone, Copy, PartialEq, Debug)]
enum Sep {
    Eq,
    Colon,
    Space,
    SpaceQuoted,
}

fn strip_prefix_ci<'a>(s: &'a str, prefix: &str) -> Option<&'a str> {
    (s.len() >= prefix.len() && s.is_char_boundary(prefix.len()) && s[..prefix.len()].eq_ignore_ascii_case(prefix)).then(|| &s[prefix.len()..])
}

/// Nouvelle ligne si `line` définit `key` (séparateur `=`, `:` ou espace ; clé éventuellement
/// entre guillemets). Le séparateur, l'indentation et les guillemets de la valeur sont gardés.
fn replace_value(line: &str, key: &str, value: &str) -> Option<String> {
    let rest = line.trim_start();
    let after_key = match rest.strip_prefix('"') {
        Some(r) => strip_prefix_ci(r, key)?.strip_prefix('"')?,
        None => strip_prefix_ci(rest, key)?,
    };
    let trimmed = after_key.trim_start();
    let ws = after_key.len() - trimmed.len();
    let sep_len = if let Some(after) = trimmed.strip_prefix(['=', ':']) {
        ws + 1 + (after.len() - after.trim_start().len())
    } else if ws > 0 && !trimmed.is_empty() {
        ws
    } else {
        // Pas de séparateur : autre clé qui commence pareil (fps_max_menu pour fps_max).
        return None;
    };
    let old = &after_key[sep_len..];
    let prefix = &line[..line.len() - old.len()];
    Some(match old.strip_prefix('"').and_then(|o| o.find('"').map(|i| &o[i + 1..])) {
        Some(suffix) => format!("{prefix}\"{value}\"{suffix}"),
        None => format!("{prefix}{value}"),
    })
}

/// Séparateur utilisé par le fichier, d'après sa première ligne clé/valeur.
fn separator(text: &str, ext: &str) -> Sep {
    for l in text.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with(['[', ';', '#', '/'])) {
        let Some(i) = l.find(['=', ':', ' ', '\t']) else { continue };
        let next = l[i..].trim_start();
        return match next.chars().next() {
            Some('=') => Sep::Eq,
            Some(':') => Sep::Colon,
            _ if next.starts_with('"') => Sep::SpaceQuoted,
            _ => Sep::Space,
        };
    }
    if ext == "cfg" { Sep::Space } else { Sep::Eq }
}

fn entry(key: &str, value: &str, sep: Sep) -> String {
    match sep {
        Sep::Eq => format!("{key}={value}"),
        Sep::Colon => format!("{key}:{value}"),
        Sep::Space => format!("{key} {value}"),
        Sep::SpaceQuoted => format!("{key} \"{value}\""),
    }
}

fn is_header(line: &str) -> Option<&str> {
    line.trim().strip_prefix('[').and_then(|r| r.strip_suffix(']')).map(str::trim)
}

/// Remplace (ou ajoute) une seule clé dans un fichier .ini/.cfg/.txt, ligne par ligne.
fn set_line_kv(text: &str, ext: &str, section: Option<&str>, key: &str, value: &str) -> Result<String, String> {
    let nl = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let mut lines: Vec<String> = text.split(nl).map(str::to_owned).collect();
    let mut current: Option<String> = None;
    let mut section_end: Option<usize> = None;
    for i in 0..lines.len() {
        if let Some(name) = is_header(&lines[i]) {
            current = Some(name.to_owned());
            if section.is_some_and(|s| s.eq_ignore_ascii_case(name)) {
                section_end = Some(i + 1);
            }
            continue;
        }
        let in_scope = section.is_none_or(|s| current.as_deref().is_some_and(|c| c.eq_ignore_ascii_case(s)));
        if !in_scope {
            continue;
        }
        if section.is_some() && !lines[i].trim().is_empty() {
            section_end = Some(i + 1);
        }
        if let Some(new) = replace_value(&lines[i], key, value) {
            lines[i] = new;
            return Ok(lines.join(nl));
        }
    }
    // Clé absente : ajoutée dans sa section, ou en fin de fichier.
    let line = entry(key, value, separator(text, ext));
    let end = if lines.last().is_some_and(|l| l.is_empty()) { lines.len() - 1 } else { lines.len() };
    match (section, section_end) {
        (Some(_), Some(at)) => lines.insert(at, line),
        (Some(s), None) => {
            lines.insert(end, line);
            lines.insert(end, format!("[{s}]"));
        }
        (None, _) if lines.iter().any(|l| is_header(l).is_some()) => {
            return Err(format!("{key} absent : section à préciser"));
        }
        (None, _) => lines.insert(end, line),
    }
    Ok(lines.join(nl))
}

/// Indice juste après le `:` qui suit la clé `"key"` à partir de `from`.
fn json_key(text: &str, from: usize, key: &str) -> Option<usize> {
    let needle = format!("\"{key}\"");
    let mut at = from;
    while let Some(i) = text[at..].find(&needle) {
        let after = at + i + needle.len();
        let rest = text[after..].trim_start();
        if let Some(r) = rest.strip_prefix(':') {
            return Some(text.len() - r.len());
        }
        at = after;
    }
    None
}

/// Fin d'une valeur JSON scalaire commençant à `i` ; None pour un objet ou une liste.
fn json_scalar_end(text: &str, i: usize) -> Option<usize> {
    let bytes = text.as_bytes();
    if bytes.get(i) == Some(&b'"') {
        let mut j = i + 1;
        while j < bytes.len() {
            match bytes[j] {
                b'\\' => j += 2,
                b'"' => return Some(j + 1),
                _ => j += 1,
            }
        }
        return None;
    }
    let len = text[i..].find([',', '}', ']', ' ', '\t', '\r', '\n']).unwrap_or(text.len() - i);
    (len > 0 && !text[i..].starts_with(['{', '['])).then_some(i + len)
}

/// Remplace la valeur scalaire d'une clé JSON existante (dans l'objet `section` s'il est donné),
/// sans réécrire le reste du fichier.
fn set_json(text: &str, section: Option<&str>, key: &str, value: &str) -> Result<String, String> {
    let from = match section {
        Some(s) => json_key(text, 0, s).ok_or_else(|| format!("objet « {s} » absent du fichier"))?,
        None => 0,
    };
    let colon = json_key(text, from, key).ok_or_else(|| format!("{key} absent du fichier JSON"))?;
    let start = colon + (text[colon..].len() - text[colon..].trim_start().len());
    let end = json_scalar_end(text, start).ok_or_else(|| format!("{key} n'est pas une valeur simple"))?;
    let keep_raw = !text[start..].starts_with('"')
        && serde_json::from_str::<serde_json::Value>(value).is_ok_and(|v| v.is_number() || v.is_boolean() || v.is_null());
    let new = if keep_raw { value.to_owned() } else { serde_json::Value::String(value.to_owned()).to_string() };
    let out = format!("{}{new}{}", &text[..start], &text[end..]);
    serde_json::from_str::<serde_json::Value>(&out).map_err(|_| "JSON invalide après modification".to_owned())?;
    Ok(out)
}

fn set_kv(text: &str, ext: &str, section: Option<&str>, key: &str, value: &str) -> Result<String, String> {
    if ext == "json" { set_json(text, section, key, value) } else { set_line_kv(text, ext, section, key, value) }
}

// ---------- Options de lancement Steam (localconfig.vdf) ----------

enum Tok {
    /// Positions des guillemets ouvrant et fermant.
    Str(usize, usize),
    Open(usize),
    Close(usize),
}

fn vdf_tokens(text: &str) -> Vec<Tok> {
    let b = text.as_bytes();
    let mut toks = Vec::new();
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'{' => toks.push(Tok::Open(i)),
            b'}' => toks.push(Tok::Close(i)),
            b'/' if b.get(i + 1) == Some(&b'/') => {
                while i < b.len() && b[i] != b'\n' {
                    i += 1;
                }
            }
            b'"' => {
                let open = i;
                i += 1;
                while i < b.len() && b[i] != b'"' {
                    i += if b[i] == b'\\' { 2 } else { 1 };
                }
                toks.push(Tok::Str(open, i.min(b.len())));
            }
            _ => {}
        }
        i += 1;
    }
    toks
}

fn matching_close(toks: &[Tok], open: usize) -> Option<usize> {
    let mut depth = 0;
    for (j, t) in toks.iter().enumerate().skip(open) {
        match t {
            Tok::Open(_) => depth += 1,
            Tok::Close(_) => {
                depth -= 1;
                if depth == 0 {
                    return Some(j);
                }
            }
            Tok::Str(..) => {}
        }
    }
    None
}

/// Enfant `key` du bloc de jetons [from, to) : (indice du jeton clé, indice du `}` si c'est un bloc).
fn vdf_child(text: &str, toks: &[Tok], from: usize, to: usize, key: &str) -> Option<(usize, Option<usize>)> {
    let mut j = from;
    while j < to {
        let Tok::Str(o, c) = toks[j] else {
            j += 1;
            continue;
        };
        let found = text[o + 1..c].eq_ignore_ascii_case(key);
        match toks.get(j + 1) {
            Some(Tok::Str(..)) => {
                if found {
                    return Some((j, None));
                }
                j += 2;
            }
            Some(Tok::Open(_)) => {
                let close = matching_close(toks, j + 1)?;
                if found {
                    return Some((j, Some(close)));
                }
                j = close + 1;
            }
            _ => return None,
        }
    }
    None
}

/// Indentation de la ligne qui contient la position `pos`.
fn indent_at(text: &str, pos: usize) -> &str {
    let start = text[..pos].rfind('\n').map_or(0, |i| i + 1);
    let line = &text[start..pos];
    &line[..line.len() - line.trim_start().len()]
}

/// Ajoute des options à `LaunchOptions` de l'app dans un localconfig.vdf, en laissant le reste
/// du fichier intact. Les options déjà présentes ne sont pas dupliquées.
fn set_launch_options(text: &str, appid: &str, opts: &[String]) -> Result<String, String> {
    let toks = vdf_tokens(text);
    let mut range = (0, toks.len());
    for key in ["UserLocalConfigStore", "Software", "Valve", "Steam", "apps"] {
        match vdf_child(text, &toks, range.0, range.1, key) {
            Some((k, Some(close))) => range = (k + 2, close),
            _ => return Err(format!("bloc « {key} » introuvable dans localconfig.vdf")),
        }
    }
    let Some((app_key, Some(app_close))) = vdf_child(text, &toks, range.0, range.1, appid) else {
        // Jeu jamais configuré : nouveau bloc juste avant la fin de « apps ».
        let Tok::Close(at) = toks[range.1] else { unreachable!() };
        let line_start = text[..at].rfind('\n').map_or(0, |i| i + 1);
        let ind = format!("{}\t", indent_at(text, at));
        let block = format!("{ind}\"{appid}\"\n{ind}{{\n{ind}\t\"LaunchOptions\"\t\t\"{}\"\n{ind}}}\n", opts.join(" "));
        return Ok(format!("{}{block}{}", &text[..line_start], &text[line_start..]));
    };
    match vdf_child(text, &toks, app_key + 2, app_close, "LaunchOptions") {
        Some((k, None)) => {
            let Tok::Str(o, c) = toks[k + 1] else { unreachable!() };
            let existing = text[o + 1..c].trim();
            let padded = format!(" {existing} ");
            let added: Vec<&str> = opts.iter().map(String::as_str).filter(|x| !padded.contains(&format!(" {x} "))).collect();
            if added.is_empty() {
                return Ok(text.to_owned());
            }
            let joined = if existing.is_empty() { added.join(" ") } else { format!("{existing} {}", added.join(" ")) };
            Ok(format!("{}{joined}{}", &text[..o + 1], &text[c..]))
        }
        _ => {
            let Tok::Open(at) = toks[app_key + 1] else { unreachable!() };
            let Tok::Str(key_pos, _) = toks[app_key] else { unreachable!() };
            let ind = format!("{}\t", indent_at(text, key_pos));
            Ok(format!("{}\n{ind}\"LaunchOptions\"\t\t\"{}\"{}", &text[..at + 1], opts.join(" "), &text[at + 1..]))
        }
    }
}

fn steam_running() -> bool {
    // État inconnu : on fait comme si Steam tournait (il réécrirait localconfig.vdf en quittant).
    let Ok(mut sys) = System::new() else { return true };
    sys.refresh_processes(ProcessesToUpdate::All, true);
    sys.processes().values().any(|p| p.name().to_string_lossy().eq_ignore_ascii_case("steam.exe"))
}

/// localconfig.vdf du compte Steam actif.
fn localconfig() -> Result<PathBuf, AppError> {
    let root = scanner::steam_root().ok_or_else(|| AppError::NotFound("dossier Steam".into()))?;
    // shortcut: compte = localconfig.vdf modifié en dernier ; lire loginusers.vdf (MostRecent) si plusieurs comptes posent problème.
    fs::read_dir(root.join("userdata"))?
        .flatten()
        .map(|e| e.path().join("config").join("localconfig.vdf"))
        .filter(|p| p.is_file())
        .max_by_key(|p| fs::metadata(p).and_then(|m| m.modified()).ok())
        .ok_or_else(|| AppError::NotFound("localconfig.vdf (lance Steam une fois)".into()))
}

// ---------- Application et annulation ----------

fn backup_path(path: &Path) -> PathBuf {
    let mut bak = path.as_os_str().to_owned();
    bak.push(BACKUP_SUFFIX);
    PathBuf::from(bak)
}

fn record_file() -> PathBuf {
    settings::data_dir().join("last-tune.json")
}

/// Applique les modifications d'un fichier ; sauvegarde avant écriture si `backup`.
/// Renvoie le résultat de chaque modification et la sauvegarde faite.
fn apply_file(path: &Path, edits: &[(Option<String>, String, String)], backup: bool) -> (Vec<Result<String, String>>, Option<PathBuf>) {
    let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let mut text = match fs::read_to_string(path) {
        Ok(t) => t,
        Err(e) => return (edits.iter().map(|_| Err(format!("lecture impossible : {e}"))).collect(), None),
    };
    let results: Vec<Result<String, String>> = edits
        .iter()
        .map(|(section, key, value)| {
            set_kv(&text, &ext, section.as_deref(), key, value).map(|t| {
                text = t;
                format!("{key} = {value}")
            })
        })
        .collect();
    if results.iter().all(Result::is_err) {
        return (results, None);
    }
    let bak = backup_path(path);
    if backup {
        if let Err(e) = fs::copy(path, &bak) {
            return (results.into_iter().map(|_| Err(format!("sauvegarde impossible : {e}"))).collect(), None);
        }
    }
    if let Err(e) = fs::write(path, &text) {
        return (results.into_iter().map(|_| Err(format!("écriture impossible : {e}"))).collect(), None);
    }
    (results, backup.then_some(bak))
}

/// Applique la sélection : un résultat par changement, dans l'ordre reçu.
pub fn apply(game_id: &str, changes: Vec<Change>) -> Result<Vec<Outcome>, AppError> {
    let appid = steam_app(game_id);
    let backup = settings::load().backup_game_files;
    let mut out: Vec<Option<Outcome>> = changes.iter().map(|_| None).collect();
    let fail = |m: String| Some(Outcome { ok: false, message: m });
    let mut record = Record::default();

    let mut files: BTreeMap<PathBuf, Vec<(usize, (Option<String>, String, String))>> = BTreeMap::new();
    let mut launch: Vec<(usize, String)> = Vec::new();
    let mut tweak_ids: Vec<(usize, String)> = Vec::new();
    for (i, change) in changes.iter().enumerate() {
        match validate(change, appid.is_some(), &context::is_allowed) {
            Ok(Change::File { path, key, value, section }) => files.entry(PathBuf::from(path)).or_default().push((i, (section, key, value))),
            Ok(Change::LaunchOption { value }) => launch.push((i, value)),
            Ok(Change::Tweak { id }) => tweak_ids.push((i, id)),
            Err(e) => out[i] = fail(e),
        }
    }

    for (path, edits) in &files {
        let (results, bak) = apply_file(path, &edits.iter().map(|(_, e)| e.clone()).collect::<Vec<_>>(), backup);
        for ((i, _), r) in edits.iter().zip(results) {
            out[*i] = Some(match r {
                Ok(m) => Outcome { ok: true, message: if backup { m } else { format!("{m} (sans sauvegarde)") } },
                Err(e) => Outcome { ok: false, message: e },
            });
        }
        if let Some(bak) = bak {
            record.files.push((path.clone(), bak));
        }
    }

    if let (Some(appid), false) = (appid, launch.is_empty()) {
        let opts: Vec<String> = launch.iter().map(|(_, v)| v.clone()).collect();
        let result = if steam_running() {
            Err("Steam est ouvert : ferme-le, puis réapplique".to_owned())
        } else {
            localconfig().map_err(|e| e.to_string()).and_then(|vdf| {
                let text = fs::read_to_string(&vdf).map_err(|e| e.to_string())?;
                let new = set_launch_options(&text, appid, &opts)?;
                let bak = backup_path(&vdf);
                fs::copy(&vdf, &bak).map_err(|e| format!("sauvegarde impossible : {e}"))?;
                fs::write(&vdf, new).map_err(|e| e.to_string())?;
                record.vdf = Some((vdf, bak));
                Ok(())
            })
        };
        for (i, v) in &launch {
            out[*i] = Some(match &result {
                Ok(()) => Outcome { ok: true, message: format!("option de lancement {v}") },
                Err(e) => Outcome { ok: false, message: e.clone() },
            });
        }
    }

    let states = tweaks::list();
    for (i, id) in tweak_ids {
        if states.iter().any(|s| s.id == id && s.enabled) {
            out[i] = Some(Outcome { ok: true, message: format!("{id} déjà active") });
            continue;
        }
        out[i] = Some(match tweaks::set(&id, true) {
            Ok(s) => {
                record.tweaks.push(id);
                Outcome { ok: true, message: format!("{} activée", s.label) }
            }
            Err(e) => Outcome { ok: false, message: e.to_string() },
        });
    }

    // L'annulation vise la dernière application qui a changé quelque chose.
    if !record.files.is_empty() || record.vdf.is_some() || !record.tweaks.is_empty() {
        let json = serde_json::to_string_pretty(&record).map_err(|e| AppError::Io(e.to_string()))?;
        fs::write(record_file(), json)?;
    }
    Ok(out.into_iter().map(|o| o.unwrap_or(Outcome { ok: false, message: "non traité".into() })).collect())
}

pub fn can_undo() -> bool {
    record_file().is_file()
}

/// Restaure les sauvegardes de la dernière application et désactive ses tweaks.
pub fn undo() -> Result<Vec<String>, AppError> {
    let path = record_file();
    let record: Record = fs::read_to_string(&path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .ok_or_else(|| AppError::NotFound("aucune optimisation à annuler".into()))?;
    if record.vdf.is_some() && steam_running() {
        return Err(AppError::Invalid("Steam est ouvert : ferme-le pour annuler les options de lancement".into()));
    }
    let mut done = Vec::new();
    for (file, bak) in record.files.iter().chain(&record.vdf) {
        match fs::copy(bak, file) {
            Ok(_) => done.push(format!("{} restauré", file.display())),
            Err(e) => done.push(format!("{} : restauration impossible ({e})", file.display())),
        }
    }
    for id in &record.tweaks {
        match tweaks::set(id, false) {
            Ok(s) => done.push(format!("{} désactivée", s.label)),
            Err(e) => done.push(format!("{id} : {e}")),
        }
    }
    fs::remove_file(path)?;
    Ok(done)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;

    fn file(path: &str, key: &str, value: &str) -> Change {
        Change::File { path: path.into(), key: key.into(), value: value.into(), section: None }
    }

    #[test]
    fn parses_and_validates_tune_block() {
        let shown = |p: &Path| p == Path::new(r"C:\Games\cfg\video.ini");
        let tweak = tweaks::list()[0].id;
        let answer = format!(
            r#"Voici le plan.
```horizon-tune
{{"changes": [
  {{"kind": "file", "path": "C:\\Games\\cfg\\video.ini", "section": "Display", "key": "VSync", "value": 0, "label": "VSync off", "why": "latence", "impact": "latence"}},
  {{"kind": "file", "path": "C:\\Windows\\system.ini", "key": "x", "value": "1"}},
  {{"kind": "file", "path": "C:\\Games\\cfg\\video.ini", "key": "bad\nkey", "value": "1"}},
  {{"kind": "launch_option", "value": "-novid  -high"}},
  {{"kind": "launch_option", "value": "%command% & calc"}},
  {{"kind": "launch_option", "value": "-a; del"}},
  {{"kind": "tweak", "id": "{tweak}"}},
  {{"kind": "tweak", "id": "nope"}},
  {{"kind": "shell", "cmd": "x"}}
]}}
```"#
        );
        let plan = parse_with("steam:730", &answer, &shown).unwrap();
        assert_eq!(plan.changes.len(), 3, "{:?}", plan.rejected);
        assert_eq!(plan.rejected.len(), 6);
        assert_eq!(
            plan.changes[0].change,
            Change::File { path: r"C:\Games\cfg\video.ini".into(), key: "VSync".into(), value: "0".into(), section: Some("Display".into()) }
        );
        assert_eq!(plan.changes[0].impact, "latency");
        assert_eq!(plan.changes[1].change, Change::LaunchOption { value: "-novid -high".into() });
        assert_eq!(plan.changes[2].change, Change::Tweak { id: tweak.into() });

        // Options de lancement : Steam uniquement ; liste nue acceptée.
        let epic = parse_with("epic:Fortnite", r#"[{"kind":"launch_option","value":"-dx12"}]"#, &shown).unwrap();
        assert!(epic.changes.is_empty() && epic.rejected.len() == 1);
        assert!(parse_with("steam:730", "pas de json", &shown).is_err());
        // Extension non prise en charge même si montrée.
        assert!(validate(&file(r"C:\x\a.xml", "k", "v"), true, &|_| true).is_err());
        let long = format!("-{}", "a".repeat(MAX_LAUNCH_OPTION));
        assert!(validate(&Change::LaunchOption { value: long }, true, &|_| true).is_err());
        assert!(validate(&Change::LaunchOption { value: "+fps_max 0".into() }, true, &|_| true).is_ok());
        assert!(validate(&Change::LaunchOption { value: "novid".into() }, true, &|_| true).is_err());
        // tune_apply reçoit les propositions telles que l'interface les affiche.
        let sent: Change = serde_json::from_str(r#"{"kind":"launch_option","value":"-novid","label":"x","why":"y","impact":"fps"}"#).unwrap();
        assert_eq!(sent, Change::LaunchOption { value: "-novid".into() });
    }

    #[test]
    fn edits_ini_keys_in_place() {
        let ini = "; réglages\r\n[Display]\r\nVSync=1\r\nResolution = 1920x1080 ; natif\r\n\r\n[Audio]\r\nVSync=1\r\n";
        let out = set_kv(ini, "ini", Some("display"), "vsync", "0").unwrap();
        assert_eq!(out, ini.replacen("VSync=1", "VSync=0", 1));
        let out = set_kv(&out, "ini", Some("Display"), "Resolution", "1280x720").unwrap();
        assert!(out.contains("Resolution = 1280x720\r\n"));
        // Clé absente : ajoutée à la fin de sa section ; section absente : créée.
        let out = set_kv(&out, "ini", Some("Display"), "FrameLimit", "0").unwrap();
        assert!(out.contains("Resolution = 1280x720\r\nFrameLimit=0\r\n\r\n[Audio]"));
        let out = set_kv(&out, "ini", Some("Engine"), "Threads", "8").unwrap();
        assert!(out.ends_with("VSync=1\r\n[Engine]\r\nThreads=8\r\n"), "{out}");
        assert!(set_kv(&out, "ini", None, "Nouveau", "1").is_err());
    }

    #[test]
    fn edits_cfg_and_txt_keys() {
        let cfg = "fps_max_menu \"120\"\nfps_max \"300\" // limite\ncl_showfps 0\n";
        let out = set_kv(cfg, "cfg", None, "fps_max", "0").unwrap();
        assert_eq!(out, "fps_max_menu \"120\"\nfps_max \"0\" // limite\ncl_showfps 0\n");
        let out = set_kv(&out, "cfg", None, "cl_showfps", "1").unwrap();
        assert!(out.contains("cl_showfps 1\n"));
        let out = set_kv(&out, "cfg", None, "mat_queue_mode", "2").unwrap();
        assert!(out.ends_with("cl_showfps 1\nmat_queue_mode \"2\"\n"), "{out}");

        let txt = "version:3700\nrenderDistance:24\ngraphicsMode:1\n";
        let out = set_kv(txt, "txt", None, "renderDistance", "12").unwrap();
        assert_eq!(out, "version:3700\nrenderDistance:12\ngraphicsMode:1\n");
        assert!(set_kv(txt, "txt", None, "maxFps", "260").unwrap().ends_with("graphicsMode:1\nmaxFps:260\n"));
    }

    #[test]
    fn edits_json_scalars_only() {
        let json = "{\n  \"graphics\": { \"vsync\": true, \"quality\": \"high\" },\n  \"fov\": 90\n}";
        let out = set_kv(json, "json", Some("graphics"), "vsync", "false").unwrap();
        assert!(out.contains("\"vsync\": false, \"quality\": \"high\""));
        let out = set_kv(&out, "json", None, "quality", "low").unwrap();
        assert!(out.contains("\"quality\": \"low\""));
        let out = set_kv(&out, "json", None, "fov", "100").unwrap();
        assert!(out.contains("\"fov\": 100\n}"));
        assert!(set_kv(json, "json", None, "graphics", "1").is_err());
        assert!(set_kv(json, "json", None, "absent", "1").is_err());
    }

    const VDF: &str = "\"UserLocalConfigStore\"\n{\n\t\"Software\"\n\t{\n\t\t\"Valve\"\n\t\t{\n\t\t\t\"Steam\"\n\t\t\t{\n\t\t\t\t\"apps\"\n\t\t\t\t{\n\t\t\t\t\t\"730\"\n\t\t\t\t\t{\n\t\t\t\t\t\t\"LastPlayed\"\t\t\"1700000000\"\n\t\t\t\t\t\t\"LaunchOptions\"\t\t\"-novid\"\n\t\t\t\t\t}\n\t\t\t\t\t\"570\"\n\t\t\t\t\t{\n\t\t\t\t\t\t\"Playtime\"\t\t\"12\"\n\t\t\t\t\t}\n\t\t\t\t}\n\t\t\t}\n\t\t}\n\t}\n\t\"friends\"\n\t{\n\t\t\"730\"\t\t\"x\"\n\t}\n}\n";

    fn launch_options(text: &str, appid: &str) -> Option<String> {
        let toks = vdf_tokens(text);
        let mut range = (0, toks.len());
        for key in ["UserLocalConfigStore", "Software", "Valve", "Steam", "apps", appid] {
            let (k, close) = vdf_child(text, &toks, range.0, range.1, key)?;
            range = (k + 2, close?);
        }
        let (k, _) = vdf_child(text, &toks, range.0, range.1, "LaunchOptions")?;
        let Tok::Str(o, c) = toks[k + 1] else { return None };
        Some(text[o + 1..c].to_owned())
    }

    #[test]
    fn rejects_dangerous_launch_options_and_values() {
        let ok = |v: &str| validate(&Change::LaunchOption { value: v.into() }, true, &|_| true).is_ok();
        assert!(ok("-novid -high +fps_max 0 -threads 8 -dx11"));
        for bad in ["+connect 1.2.3.4", "+exec evil.cfg", "+rcon_password x", "+sv_cheats 1", "-insecure", "-game csgo", "-novid +connect 1.2.3.4:27015"] {
            assert!(!ok(bad), "{bad}");
        }
        let file = |v: &str| validate(&Change::File { path: "a.cfg".into(), key: "fps_max".into(), value: v.into(), section: None }, true, &|_| true).is_ok();
        assert!(file("240") && file("1920x1080") && file("0.5") && file("High"));
        for bad in ["0; exec evil", "1 // x", "$HOME", "%APPDATA%", "a\\b"] {
            assert!(!file(bad), "{bad}");
        }
    }

    #[test]
    fn writes_launch_options_preserving_the_rest() {
        let opts = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        // Valeur existante : complétée sans doublon, rien d'autre ne bouge.
        let out = set_launch_options(VDF, "730", &opts(&["-novid", "+fps_max 0"])).unwrap();
        assert_eq!(out, VDF.replace("\"-novid\"", "\"-novid +fps_max 0\""));
        assert_eq!(set_launch_options(&out, "730", &opts(&["-novid"])).unwrap(), out);
        // Bloc du jeu sans LaunchOptions.
        let out = set_launch_options(VDF, "570", &opts(&["-high"])).unwrap();
        assert_eq!(launch_options(&out, "570").as_deref(), Some("-high"));
        assert_eq!(launch_options(&out, "730").as_deref(), Some("-novid"));
        assert!(out.contains("\"Playtime\"\t\t\"12\""));
        // Jeu absent de « apps » : bloc créé ; la clé « 730 » de friends reste intacte.
        let out = set_launch_options(VDF, "440", &opts(&["-dx9"])).unwrap();
        assert_eq!(launch_options(&out, "440").as_deref(), Some("-dx9"));
        assert!(out.ends_with("\t\"friends\"\n\t{\n\t\t\"730\"\t\t\"x\"\n\t}\n}\n"));
        assert!(set_launch_options("\"Autre\" { }", "730", &opts(&["-x"])).is_err());
    }

    #[test]
    fn apply_file_backs_up_then_edits() {
        let dir = env::temp_dir().join("horizon_gametune_test");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("GameUserSettings.ini");
        fs::write(&path, "[ScalabilityGroups]\nsg.ShadowQuality=3\n").unwrap();
        let edits = vec![
            (Some("ScalabilityGroups".into()), "sg.ShadowQuality".into(), "1".into()),
            (None, "Orphan".into(), "1".into()),
        ];
        let (results, bak) = apply_file(&path, &edits, true);
        assert!(results[0].is_ok() && results[1].is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "[ScalabilityGroups]\nsg.ShadowQuality=1\n");
        assert_eq!(fs::read_to_string(bak.unwrap()).unwrap(), "[ScalabilityGroups]\nsg.ShadowQuality=3\n");
        fs::remove_dir_all(&dir).unwrap();
    }
}
