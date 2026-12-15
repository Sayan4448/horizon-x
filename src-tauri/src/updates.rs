//! Page « Mises à jour » : logiciels à mettre à jour via winget, et sauvegardes de jeux
//! détectées puis exportées en .zip. Aucune sauvegarde n'est jamais supprimée ni écrasée.

use crate::{error::AppError, scanner, sys};
use serde::Serialize;
use std::{
    collections::HashMap,
    fs::{self, File, OpenOptions},
    io::{self, BufWriter},
    path::{Path, PathBuf},
    process::Stdio,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

// ---------------------------------------------------------------- Logiciels (winget)

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Package {
    pub name: String,
    pub id: String,
    pub version: String,
    pub available: String,
    pub source: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpgradeList {
    /// false = winget absent (App Installer non installé).
    pub winget: bool,
    pub packages: Vec<Package>,
}

/// Ids du dernier listage : seuls ceux-là peuvent être passés à `winget upgrade`.
static KNOWN_IDS: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// « Aucune mise à jour applicable » : le paquet est déjà à jour, ce n'est pas un échec.
const UPDATE_NOT_APPLICABLE: u32 = 0x8A15_002B;

fn winget(args: &[&str]) -> io::Result<std::process::Output> {
    sys::command("winget").args(args).stdin(Stdio::null()).output()
}

pub fn list() -> Result<UpgradeList, AppError> {
    const BASE: [&str; 3] = ["upgrade", "--accept-source-agreements", "--disable-interactivity"];
    // JSON d'abord (versions récentes de winget), sinon tableau texte.
    let json = match winget(&[&BASE[..], &["--output", "json"]].concat()) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(UpgradeList { winget: false, packages: Vec::new() }),
        r => r?,
    };
    let packages = match parse_json(&String::from_utf8_lossy(&json.stdout)) {
        Some(p) => p,
        None => {
            let out = winget(&BASE)?;
            let text = String::from_utf8_lossy(&out.stdout);
            if !out.status.success() && !text.lines().any(is_rule) {
                return Err(AppError::Io(format!("winget : {}", last_message(&text).unwrap_or("échec"))));
            }
            parse_table(&text)
        }
    };
    *KNOWN_IDS.lock().unwrap_or_else(|e| e.into_inner()) = packages.iter().map(|p| p.id.clone()).collect();
    Ok(UpgradeList { winget: true, packages })
}

/// Met à jour un paquet listé auparavant. winget peut ouvrir l'UAC selon l'installeur.
pub fn upgrade(id: &str) -> Result<(), AppError> {
    // Frontière de confiance : l'id doit venir du dernier listage (et donc avoir passé `valid_id`).
    if !KNOWN_IDS.lock().unwrap_or_else(|e| e.into_inner()).iter().any(|k| k == id) {
        return Err(AppError::Invalid(format!("paquet inconnu : {id}")));
    }
    let out = winget(&[
        "upgrade",
        "--id",
        id,
        "-e",
        "--silent",
        "--accept-source-agreements",
        "--accept-package-agreements",
        "--disable-interactivity",
    ])?;
    let code = out.status.code().unwrap_or(-1) as u32;
    if out.status.success() || code == UPDATE_NOT_APPLICABLE {
        return Ok(());
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let msg = last_message(&text).unwrap_or("échec");
    Err(AppError::Io(format!("{msg} (code 0x{code:08X})")))
}

pub fn open_store() -> Result<(), AppError> {
    sys::command("explorer.exe").arg("ms-windows-store://pdp/?productid=9NBLGGH4NNS1").spawn()?;
    Ok(())
}

/// Lignes de la sortie, sans les étapes de progression réécrites par `\r`.
fn clean_lines(text: &str) -> impl Iterator<Item = &str> {
    text.lines().map(|l| l.trim_end_matches('\r').rsplit('\r').next().unwrap_or(""))
}

fn is_rule(line: &str) -> bool {
    let line = line.trim_end_matches('\r');
    line.len() >= 10 && line.chars().all(|c| c == '-')
}

/// Dernière ligne lisible (message d'erreur de winget), hors barres de progression.
fn last_message(text: &str) -> Option<&str> {
    clean_lines(text)
        .map(str::trim)
        .filter(|l| l.chars().any(char::is_alphabetic) && !l.contains(['█', '▒']))
        .last()
}

/// Id winget plausible : commence par une lettre ou un chiffre, sans espace ni caractère de shell.
fn valid_id(id: &str) -> bool {
    id.chars().next().is_some_and(|c| c.is_ascii_alphanumeric())
        && id.chars().all(|c| c.is_ascii_alphanumeric() || "._-+".contains(c))
        // Id complet : `Editeur.Produit` (winget) ou 12 caractères majuscules (msstore).
        && (id.contains('.') || (id.len() == 12 && !id.chars().any(|c| c.is_ascii_lowercase())))
}

fn valid(p: &Package) -> bool {
    !p.name.is_empty() && valid_id(&p.id) && !p.version.is_empty() && p.available.chars().any(|c| c.is_ascii_digit())
}

/// Tableau texte de `winget upgrade`, quelle que soit la langue : les colonnes sont prises
/// sur la ligne d'en-tête au-dessus des tirets. Plusieurs tableaux possibles (paquets à cibler).
pub fn parse_table(text: &str) -> Vec<Package> {
    let lines: Vec<&str> = clean_lines(text).collect();
    let mut out = Vec::new();
    let mut cols: Option<Vec<usize>> = None;
    for (i, line) in lines.iter().enumerate() {
        if is_rule(line) {
            cols = i.checked_sub(1).map(|h| header_columns(lines[h])).filter(|c| c.len() >= 4);
            continue;
        }
        let Some(c) = &cols else { continue };
        match parse_row(line, c) {
            Some(p) => out.push(p),
            None if line.contains('…') => {} // id tronqué : inutilisable, on l'ignore
            None => cols = None,                         // fin du tableau (résumé, ligne vide…)
        }
    }
    out
}

/// Position (en caractères) du début de chaque titre de colonne.
fn header_columns(header: &str) -> Vec<usize> {
    let chars: Vec<char> = header.chars().collect();
    (0..chars.len())
        .filter(|&i| !chars[i].is_whitespace() && (i == 0 || chars[i - 1].is_whitespace()))
        .collect()
}

fn parse_row(line: &str, cols: &[usize]) -> Option<Package> {
    let chars: Vec<char> = line.chars().collect();
    let cell = |k: usize| -> String {
        let start = cols[k].min(chars.len());
        let end = cols.get(k + 1).map_or(chars.len(), |&e| e.min(chars.len()));
        chars[start..end.max(start)].iter().collect::<String>().trim().to_string()
    };
    let p = Package {
        name: cell(0),
        id: cell(1),
        version: cell(2),
        available: cell(3),
        source: if cols.len() > 4 { cell(4) } else { String::new() },
    };
    // Un caractère double largeur dans le nom décale les colonnes : repli sur les mots.
    if valid(&p) { Some(p) } else { parse_tokens(line, cols.len()) }
}

/// Lecture de droite à gauche : [source] disponible version id, le reste est le nom.
fn parse_tokens(line: &str, ncols: usize) -> Option<Package> {
    let mut toks: Vec<String> = Vec::new();
    for t in line.split_whitespace() {
        match toks.last_mut() {
            // Version « < 1.2 » ou « > 1.2 » : deux mots, une seule cellule.
            Some(prev) if prev == "<" || prev == ">" => {
                prev.push(' ');
                prev.push_str(t);
            }
            _ => toks.push(t.to_string()),
        }
    }
    let source = if ncols > 4 { toks.pop()? } else { String::new() };
    let available = toks.pop()?;
    let version = toks.pop()?;
    let id = toks.pop()?;
    let p = Package { name: toks.join(" "), id, version, available, source };
    valid(&p).then_some(p)
}

/// shortcut: schéma JSON supposé (winget 1.30 n'a pas `--output json` pour `upgrade`) ;
/// à vérifier quand une version de winget le proposera.
fn parse_json(text: &str) -> Option<Vec<Package>> {
    let v: serde_json::Value = serde_json::from_str(text.trim()).ok()?;
    let items = match &v {
        serde_json::Value::Array(a) => a,
        serde_json::Value::Object(o) => o.iter().find(|(k, _)| k.eq_ignore_ascii_case("packages"))?.1.as_array()?,
        _ => return None,
    };
    let field = |item: &serde_json::Value, keys: &[&str]| -> String {
        let obj = item.as_object();
        keys.iter()
            .find_map(|k| obj?.iter().find(|(name, _)| name.eq_ignore_ascii_case(k))?.1.as_str())
            .unwrap_or_default()
            .to_string()
    };
    Some(
        items
            .iter()
            .map(|i| Package {
                name: field(i, &["Name"]),
                id: field(i, &["Id", "PackageIdentifier"]),
                version: field(i, &["Version", "InstalledVersion"]),
                available: field(i, &["Available", "AvailableVersion"]),
                source: field(i, &["Source"]),
            })
            .filter(valid)
            .collect(),
    )
}

// ---------------------------------------------------------------- Sauvegardes de jeux

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveDir {
    pub path: PathBuf,
    pub size_bytes: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameSaves {
    pub game_id: String,
    pub name: String,
    pub store: scanner::Store,
    pub dirs: Vec<SaveDir>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavesScan {
    pub games: Vec<GameSaves>,
    /// Dossier d'export par défaut : Documents\Horizon X\Sauvegardes.
    pub default_dest: PathBuf,
}

/// Dossiers détectés au dernier scan : seuls ceux-là peuvent être exportés.
static KNOWN_SAVES: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

/// Dossier Documents réel (peut être redirigé vers OneDrive).
fn documents() -> Option<PathBuf> {
    use winreg::{RegKey, enums::HKEY_CURRENT_USER};
    let key = r"Software\Microsoft\Windows\CurrentVersion\Explorer\Shell Folders";
    RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(key)
        .and_then(|k| k.get_value::<String, _>("Personal"))
        .map(PathBuf::from)
        .ok()
        .or_else(|| std::env::var_os("USERPROFILE").map(|p| PathBuf::from(p).join("Documents")))
        .filter(|p| p.is_dir())
}

/// Dossiers où les jeux rangent leurs sauvegardes, sous `<racine>\<jeu>` ou `<racine>\<éditeur>\<jeu>`.
fn save_roots() -> Vec<PathBuf> {
    let env = |k: &str| std::env::var_os(k).map(PathBuf::from);
    let docs = documents();
    let local = env("LOCALAPPDATA");
    [
        docs.as_ref().map(|d| d.join("My Games")),
        docs,
        env("USERPROFILE").map(|p| p.join("Saved Games")),
        env("APPDATA"),
        local.as_ref().and_then(|l| Some(l.parent()?.join("LocalLow"))),
        local,
    ]
    .into_iter()
    .flatten()
    .filter(|p| p.is_dir())
    .collect()
}

/// « Counter-Strike 2 » -> « counterstrike2 » : comparaison insensible à la ponctuation.
fn key(name: &str) -> String {
    name.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

/// Nom normalisé -> dossiers, pour les enfants et petits-enfants de chaque racine.
fn index_roots(roots: &[PathBuf]) -> HashMap<String, Vec<PathBuf>> {
    let subdirs = |dir: &Path| -> Vec<PathBuf> {
        fs::read_dir(dir)
            .into_iter()
            .flatten()
            .flatten()
            .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
            .map(|e| e.path())
            .collect()
    };
    // Dossiers d'anti-triche, de caches ou de journaux qui portent le nom des jeux sans être des sauvegardes.
    const NOT_SAVES: &[&str] = &["battleye", "easyanticheat", "easyanticheateos", "crashdumps", "crashreportclient", "d3dscache", "nvidia", "temp"];
    let mut index: HashMap<String, Vec<PathBuf>> = HashMap::new();
    for root in roots {
        for child in subdirs(root) {
            if child.file_name().is_some_and(|n| NOT_SAVES.contains(&key(&n.to_string_lossy()).as_str())) {
                continue;
            }
            for dir in std::iter::once(child.clone()).chain(subdirs(&child)) {
                if let Some(name) = dir.file_name() {
                    index.entry(key(&name.to_string_lossy())).or_default().push(dir);
                }
            }
        }
    }
    index
}

/// Dossiers de sauvegarde probables d'un jeu (hors dossier d'installation et racines elles-mêmes).
fn find_save_dirs(game: &scanner::Game, roots: &[PathBuf], index: &HashMap<String, Vec<PathBuf>>, steam: Option<&Path>) -> Vec<PathBuf> {
    let mut keys = vec![key(&game.name)];
    keys.extend(game.install_dir.file_name().map(|n| key(&n.to_string_lossy())));
    keys.retain(|k| k.chars().count() >= 4); // trop court = faux positifs
    keys.dedup();
    let mut found: Vec<PathBuf> = keys.iter().filter_map(|k| index.get(k)).flatten().cloned().collect();
    if let (Some(appid), Some(steam)) = (game.id.strip_prefix("steam:"), steam) {
        let accounts = fs::read_dir(steam.join("userdata")).into_iter().flatten().flatten();
        found.extend(accounts.map(|a| a.path().join(appid).join("remote")).filter(|p| p.is_dir()));
    }
    found.retain(|p| !roots.contains(p) && !p.starts_with(&game.install_dir));
    found.sort();
    found.dedup();
    // Un dossier contenu dans un autre déjà retenu ferait doublon dans l'export.
    let all = found.clone();
    found.retain(|p| !all.iter().any(|o| o != p && p.starts_with(o)));
    found
}

fn dir_size(dir: &Path) -> u64 {
    let mut total = 0;
    let mut stack = vec![dir.to_path_buf()];
    while let Some(d) = stack.pop() {
        for e in fs::read_dir(&d).into_iter().flatten().flatten() {
            match e.file_type() {
                Ok(t) if t.is_symlink() => {}
                Ok(t) if t.is_dir() => stack.push(e.path()),
                Ok(_) => total += e.metadata().map_or(0, |m| m.len()),
                Err(_) => {}
            }
        }
    }
    total
}

pub fn default_dest() -> PathBuf {
    documents()
        .or_else(|| std::env::var_os("USERPROFILE").map(PathBuf::from))
        .unwrap_or_default()
        .join(r"Horizon X\Sauvegardes")
}

pub fn scan_saves() -> SavesScan {
    let roots = save_roots();
    let index = index_roots(&roots);
    let steam = scanner::steam_root();
    let games: Vec<GameSaves> = scanner::scan_all()
        .into_iter()
        .map(|g| {
            let dirs = find_save_dirs(&g, &roots, &index, steam.as_deref())
                .into_iter()
                .map(|path| SaveDir { size_bytes: dir_size(&path), path })
                .filter(|d| d.size_bytes > 0)
                .collect();
            GameSaves { game_id: g.id, name: g.name, store: g.store, dirs }
        })
        .collect();
    *KNOWN_SAVES.lock().unwrap_or_else(|e| e.into_inner()) =
        games.iter().flat_map(|g| g.dirs.iter().map(|d| d.path.clone())).collect();
    SavesScan { games, default_dest: default_dest() }
}

/// Nom de fichier sûr : retire les caractères interdits par Windows.
fn sanitize(s: &str) -> String {
    let s: String = s.chars().map(|c| if c.is_control() || r#"<>:"/\|?*"#.contains(c) { '_' } else { c }).collect();
    s.trim().trim_end_matches('.').to_string()
}

/// Secondes Unix -> (année, mois, jour, heure, minute, seconde) UTC.
fn civil(secs: u64) -> (u16, u8, u8, u8, u8, u8) {
    let (days, rem) = ((secs / 86_400) as i64, secs % 86_400);
    // Algorithme « days from civil » inversé de Howard Hinnant.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = (doy - (153 * mp + 2) / 5 + 1) as u8;
    let month = if mp < 10 { mp + 3 } else { mp - 9 } as u8;
    let year = (yoe + era * 400 + i64::from(month <= 2)) as u16;
    (year, month, day, (rem / 3600) as u8, (rem % 3600 / 60) as u8, (rem % 60) as u8)
}

fn unix(t: SystemTime) -> u64 {
    t.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

/// Exporte un dossier de sauvegarde détecté dans une nouvelle archive .zip de `dest`.
/// Ne remplace jamais un fichier existant ; renvoie le chemin de l'archive.
pub fn export(source: &Path, game_name: &str, dest: &Path) -> Result<PathBuf, AppError> {
    if !KNOWN_SAVES.lock().unwrap_or_else(|e| e.into_inner()).iter().any(|p| p == source) {
        return Err(AppError::Invalid(format!("dossier de sauvegarde inconnu : {}", source.display())));
    }
    if !dest.is_absolute() {
        return Err(AppError::Invalid(format!("dossier de destination invalide : {}", dest.display())));
    }
    fs::create_dir_all(dest)?;
    // shortcut: horodatage UTC (pas de fuseau sans dépendance), suffisant pour trier les archives.
    let (y, mo, d, h, mi, s) = civil(unix(SystemTime::now()));
    let folder = source.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let stem = format!("{} - {} - {y:04}-{mo:02}-{d:02}_{h:02}{mi:02}{s:02}", sanitize(game_name), sanitize(&folder));
    let (file, path) = create_unique(dest, &stem)?;
    let result = write_zip(file, source);
    if result.is_err() {
        // Archive partielle créée à l'instant par nous : jamais une sauvegarde.
        let _ = fs::remove_file(&path);
    }
    result.map(|()| path)
}

fn create_unique(dest: &Path, stem: &str) -> Result<(File, PathBuf), AppError> {
    for n in 1..1000 {
        let name = if n == 1 { format!("{stem}.zip") } else { format!("{stem} ({n}).zip") };
        let path = dest.join(name);
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(f) => return Ok((f, path)),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.into()),
        }
    }
    Err(AppError::Io("trop d'archives portent déjà ce nom".into()))
}

fn write_zip(file: File, root: &Path) -> Result<(), AppError> {
    use zip::{CompressionMethod, DateTime, ZipWriter, write::SimpleFileOptions};
    let zerr = |e: zip::result::ZipError| AppError::Io(e.to_string());
    let mut zip = ZipWriter::new(BufWriter::new(file));
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        for entry in fs::read_dir(&dir)? {
            let entry = entry?;
            let kind = entry.file_type()?;
            if kind.is_symlink() {
                continue;
            }
            let path = entry.path();
            let rel = path.strip_prefix(root).unwrap_or(&path).to_string_lossy().replace('\\', "/");
            let meta = entry.metadata()?;
            let mut opts = SimpleFileOptions::default()
                .compression_method(CompressionMethod::Deflated)
                .large_file(meta.len() >= u64::from(u32::MAX));
            if let Some(t) = meta.modified().ok().map(unix).map(civil) {
                if let Ok(dt) = DateTime::from_date_and_time(t.0, t.1, t.2, t.3, t.4, t.5) {
                    opts = opts.last_modified_time(dt);
                }
            }
            if kind.is_dir() {
                zip.add_directory(rel, opts).map_err(zerr)?;
                stack.push(path);
            } else {
                zip.start_file(rel, opts).map_err(zerr)?;
                io::copy(&mut File::open(&path)?, &mut zip)?;
            }
        }
    }
    zip.finish().map_err(zerr)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const EN: &str = "Name                              Id                       Version         Available     Source\r\n\
------------------------------------------------------------------------------------------------\r\n\
Git                               Git.Git                  2.55.0.2        2.56.1.2      winget\r\n\
HWiNFO\u{AE} 64                         REALiX.HWiNFO            8.48            8.60          winget\r\n\
Ubisoft Connect                   Ubisoft.Connect          < 175.4.0.13459 175.4.0.13459 winget\r\n\
\u{5FAE}\u{4FE1}                              Tencent.WeChat           3.9.12          4.0.1         winget\r\n\
3 upgrades available.\r\n\
3 package(s) have version numbers that cannot be determined. Use --include-unknown to see all results.\r\n";

    const FR: &str = "   - \r   \\ \rNom                      ID                    Version   Disponible Source\n\
--------------------------------------------------------------------------\n\
Mozilla Firefox (x64 fr) Mozilla.Firefox.fr    146.0     146.0.1    winget\n\
Écran de veille élégant  Exemple.Ecran          1.0       1.2        winget\n\
2 mises à niveau disponibles.\n\
Les packages suivants ont une mise à niveau disponible, mais nécessitent un ciblage explicite pour la mise à niveau :\n\
Nom        ID                 Version Disponible Source\n\
-----------------------------------------------------\n\
Discord    Discord.Discord    1.0.9   1.0.9200   winget\n\
Store App  9NBLGGH4NNS1       1.2     1.3        msstore\n";

    fn pkg(name: &str, id: &str, version: &str, available: &str) -> Package {
        Package { name: name.into(), id: id.into(), version: version.into(), available: available.into(), source: "winget".into() }
    }

    #[test]
    fn parses_english_table() {
        assert_eq!(
            parse_table(EN),
            vec![
                pkg("Git", "Git.Git", "2.55.0.2", "2.56.1.2"),
                pkg("HWiNFO\u{AE} 64", "REALiX.HWiNFO", "8.48", "8.60"),
                pkg("Ubisoft Connect", "Ubisoft.Connect", "< 175.4.0.13459", "175.4.0.13459"),
                // Nom en caractères double largeur : colonnes décalées, repli sur les mots.
                pkg("\u{5FAE}\u{4FE1}", "Tencent.WeChat", "3.9.12", "4.0.1"),
            ]
        );
    }

    #[test]
    fn parses_french_tables_and_progress() {
        let mut store = pkg("Store App", "9NBLGGH4NNS1", "1.2", "1.3");
        store.source = "msstore".into();
        assert_eq!(
            parse_table(FR),
            vec![
                pkg("Mozilla Firefox (x64 fr)", "Mozilla.Firefox.fr", "146.0", "146.0.1"),
                pkg("Écran de veille élégant", "Exemple.Ecran", "1.0", "1.2"),
                pkg("Discord", "Discord.Discord", "1.0.9", "1.0.9200"),
                store,
            ]
        );
    }

    #[test]
    fn empty_and_garbage_output() {
        assert!(parse_table("Aucune mise à jour disponible.\r\n").is_empty());
        assert!(parse_table("").is_empty());
        // Id tronqué par une console étroite : ignoré, la suite du tableau est gardée.
        let t = "Name  Id          Version Available Source\n------------------------------------------\nFoo   Foo.Ba…     1.0     2.0       winget\nBar   Bar.Bar     1.0     2.0       winget\n";
        assert_eq!(parse_table(t), vec![pkg("Bar", "Bar.Bar", "1.0", "2.0")]);
    }

    #[test]
    fn rejects_unsafe_ids() {
        assert!(valid_id("Microsoft.VCRedist.2015+.x64"));
        assert!(valid_id("9NBLGGH4NNS1"));
        for bad in ["-h", "Foo.Bar&calc", "a b.c", "to", "", "Foo.Bar\"", "--id"] {
            assert!(!valid_id(bad), "{bad}");
        }
    }

    #[test]
    fn parses_json_output() {
        let json = r#"[{"Name":"Git","Id":"Git.Git","Version":"2.55.0","Available":"2.56.1","Source":"winget"},{"Name":"x","Id":"bad id","Version":"1","Available":"2"}]"#;
        let mut git = pkg("Git", "Git.Git", "2.55.0", "2.56.1");
        git.source = "winget".into();
        assert_eq!(parse_json(json), Some(vec![git]));
        assert_eq!(parse_json("Argument name was not recognized"), None);
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("hx-updates-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn game(id: &str, name: &str, install: PathBuf) -> scanner::Game {
        scanner::Game {
            id: id.into(),
            name: name.into(),
            store: scanner::Store::Steam,
            install_dir: install,
            launch_uri: String::new(),
            art: scanner::Art::default(),
            playtime_minutes: None,
            last_played: None,
        }
    }

    #[test]
    fn finds_save_dirs() {
        let base = temp_dir("detect");
        let my_games = base.join(r"Documents\My Games");
        let local_low = base.join("LocalLow");
        let steam = base.join("Steam");
        for d in [
            my_games.join("Counter-Strike 2"),                // Documents\My Games\<jeu>
            local_low.join(r"Team Cherry\Hollow Knight"),     // <éditeur>\<jeu>
            local_low.join(r"Team Cherry\Hollow Knight\sub"), // contenu dans le précédent : pas de doublon
            local_low.join("Fez"),                            // nom trop court pour comparer : ignoré
            local_low.join(r"BattlEye\Hollow Knight"),        // anti-triche : pas une sauvegarde
            steam.join(r"userdata\12345\730\remote"),         // Steam Cloud local
            base.join(r"Games\Counter-Strike 2"),             // dossier d'installation : exclu
        ] {
            fs::create_dir_all(&d).unwrap();
        }
        let roots = vec![my_games.clone(), local_low.clone(), base.join("Games")];
        let index = index_roots(&roots);

        let cs = game("steam:730", "Counter-Strike 2", base.join(r"Games\Counter-Strike 2"));
        assert_eq!(
            find_save_dirs(&cs, &roots, &index, Some(&steam)),
            vec![my_games.join("Counter-Strike 2"), steam.join(r"userdata\12345\730\remote")]
        );
        let hk = game("steam:367520", "Hollow Knight", base.join(r"Other\hk"));
        assert_eq!(find_save_dirs(&hk, &roots, &index, Some(&steam)), vec![local_low.join(r"Team Cherry\Hollow Knight")]);
        let fez = game("epic:fez", "Fez", base.join("Other"));
        assert!(find_save_dirs(&fez, &roots, &index, None).is_empty());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn exports_zip_without_overwriting() {
        let base = temp_dir("export");
        let save = base.join("Hollow Knight");
        fs::create_dir_all(save.join("slots")).unwrap();
        fs::write(save.join("user1.dat"), b"progress").unwrap();
        fs::write(save.join(r"slots\a.sav"), b"slot").unwrap();
        let dest = base.join("out");

        assert!(export(&save, "Hollow Knight", &dest).is_err(), "dossier non détecté refusé");
        KNOWN_SAVES.lock().unwrap().push(save.clone());
        let a = export(&save, "Hollow Knight: GOTY", &dest).unwrap();
        let b = export(&save, "Hollow Knight: GOTY", &dest).unwrap();
        assert_ne!(a, b, "une seconde archive ne remplace pas la première");
        assert!(a.file_name().unwrap().to_string_lossy().starts_with("Hollow Knight_ GOTY - Hollow Knight - "));

        let mut archive = zip::ZipArchive::new(File::open(&a).unwrap()).unwrap();
        let mut names: Vec<String> = archive.file_names().map(String::from).collect();
        names.sort();
        assert_eq!(names, ["slots/", "slots/a.sav", "user1.dat"]);
        let mut content = String::new();
        io::Read::read_to_string(&mut archive.by_name("user1.dat").unwrap(), &mut content).unwrap();
        assert_eq!(content, "progress");
        assert!(save.join("user1.dat").is_file(), "la sauvegarde d'origine est intacte");
        let _ = fs::remove_dir_all(&base);
    }

    /// Listage réel (lecture seule, n'installe rien) : `cargo test live_winget -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn live_winget_list() {
        let list = list().unwrap();
        println!("{} paquets : {:#?}", list.packages.len(), list.packages.iter().take(3).collect::<Vec<_>>());
        assert!(list.winget);
    }

    /// Détection réelle (lecture seule) : `cargo test live_saves -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn live_saves_scan() {
        let scan = scan_saves();
        for g in scan.games.iter().filter(|g| !g.dirs.is_empty()) {
            println!("{} : {:?}", g.name, g.dirs.iter().map(|d| (&d.path, d.size_bytes)).collect::<Vec<_>>());
        }
        println!("{} jeux, export par défaut : {}", scan.games.len(), scan.default_dest.display());
    }

    #[test]
    fn civil_dates() {
        assert_eq!(civil(0), (1970, 1, 1, 0, 0, 0));
        assert_eq!(civil(951_782_400), (2000, 2, 29, 0, 0, 0));
        assert_eq!(civil(1_797_335_445), (2026, 12, 15, 11, 50, 45));
    }
}
