//! Lecture du format KeyValues de Valve (`.vdf`, `.acf`).

/// Nœud KeyValues : chaîne ou bloc ordonné de paires.
#[derive(Debug, Clone, PartialEq)]
pub enum Vdf {
    Str(String),
    Map(Vec<(String, Vdf)>),
}

impl Vdf {
    /// Descend par clés (insensible à la casse).
    pub fn path(&self, keys: &[&str]) -> Option<&Vdf> {
        keys.iter().try_fold(self, |node, key| match node {
            Vdf::Map(items) => items.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, v)| v),
            Vdf::Str(_) => None,
        })
    }

    pub fn str(&self) -> Option<&str> {
        match self {
            Vdf::Str(s) => Some(s),
            Vdf::Map(_) => None,
        }
    }

    pub fn entries(&self) -> &[(String, Vdf)] {
        match self {
            Vdf::Map(items) => items,
            Vdf::Str(_) => &[],
        }
    }
}

enum Token {
    Str(String),
    Open,
    Close,
}

fn tokenize(text: &str) -> Vec<Token> {
    let mut tokens = Vec::new();
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '{' => tokens.push(Token::Open),
            '}' => tokens.push(Token::Close),
            '/' if chars.peek() == Some(&'/') => {
                // Commentaire jusqu'à la fin de ligne.
                for c in chars.by_ref() {
                    if c == '\n' {
                        break;
                    }
                }
            }
            '"' => {
                let mut s = String::new();
                while let Some(c) = chars.next() {
                    match c {
                        '"' => break,
                        '\\' => s.extend(chars.next()),
                        _ => s.push(c),
                    }
                }
                tokens.push(Token::Str(s));
            }
            _ => {}
        }
    }
    tokens
}

/// Analyse un fichier complet ; la racine est un bloc contenant les paires de premier niveau.
pub fn parse(text: &str) -> Vdf {
    let tokens = tokenize(text);
    let mut pos = 0;
    Vdf::Map(parse_block(&tokens, &mut pos))
}

fn parse_block(tokens: &[Token], pos: &mut usize) -> Vec<(String, Vdf)> {
    let mut items = Vec::new();
    while *pos < tokens.len() {
        match &tokens[*pos] {
            Token::Close => {
                *pos += 1;
                break;
            }
            Token::Open => *pos += 1, // accolade orpheline : ignorée
            Token::Str(key) => {
                *pos += 1;
                match tokens.get(*pos) {
                    Some(Token::Str(v)) => {
                        items.push((key.clone(), Vdf::Str(v.clone())));
                        *pos += 1;
                    }
                    Some(Token::Open) => {
                        *pos += 1;
                        items.push((key.clone(), Vdf::Map(parse_block(tokens, pos))));
                    }
                    _ => {}
                }
            }
        }
    }
    items
}

/// Toutes les paires `clé valeur` du fichier, aplaties, dans l'ordre.
pub fn pairs(text: &str) -> Vec<(String, String)> {
    fn walk(node: &Vdf, out: &mut Vec<(String, String)>) {
        for (k, v) in node.entries() {
            match v {
                Vdf::Str(s) => out.push((k.clone(), s.clone())),
                map => walk(map, out),
            }
        }
    }
    let mut out = Vec::new();
    walk(&parse(text), &mut out);
    out
}

/// Première valeur pour `key` (insensible à la casse) : les clés de premier niveau
/// précèdent les blocs imbriqués dans les manifestes Steam.
pub fn get<'a>(pairs: &'a [(String, String)], key: &str) -> Option<&'a str> {
    pairs.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, v)| v.as_str())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_library_paths_with_escaped_backslashes() {
        let text = r#"
"libraryfolders"
{
	"0"
	{
		"path"		"C:\\Program Files (x86)\\Steam"
		"apps"
		{
			"228980"		"394532473"
		}
	}
	"1"
	{
		"path"		"D:\\SteamLibrary"
	}
}"#;
        let paths: Vec<_> = pairs(text).into_iter().filter(|(k, _)| k == "path").map(|(_, v)| v).collect();
        assert_eq!(paths, [r"C:\Program Files (x86)\Steam", r"D:\SteamLibrary"]);
    }

    #[test]
    fn reads_top_level_acf_keys() {
        let text = r#"
"AppState"
{
	"appid"		"730"
	"name"		"Counter-Strike 2"
	"installdir"		"Counter-Strike Global Offensive"
	"UserConfig"
	{
		"name"		"autre"
	}
}"#;
        let p = pairs(text);
        assert_eq!(get(&p, "appid"), Some("730"));
        assert_eq!(get(&p, "name"), Some("Counter-Strike 2"));
        assert_eq!(get(&p, "InstallDir"), Some("Counter-Strike Global Offensive"));
    }

    #[test]
    fn navigates_nested_blocks() {
        let text = r#""UserLocalConfigStore" { "Software" { "Valve" { "Steam" { "apps" {
            "730" { "LastPlayed" "1700000000" "Playtime" "1234" } // commentaire
        } } } } }"#;
        let root = parse(text);
        let apps = root.path(&["UserLocalConfigStore", "Software", "valve", "Steam", "apps"]).unwrap();
        let cs = apps.path(&["730"]).unwrap();
        assert_eq!(cs.path(&["Playtime"]).and_then(Vdf::str), Some("1234"));
        assert_eq!(cs.path(&["lastplayed"]).and_then(Vdf::str), Some("1700000000"));
    }
}
