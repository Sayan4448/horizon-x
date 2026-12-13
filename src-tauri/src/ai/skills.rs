//! Skills : agents spécialisés décrits dans `src-tauri/skills/*.md` (en-tête name/description,
//! puis consigne système). Embarqués à la compilation.

use serde::Serialize;

const SOURCES: &[(&str, &str)] = &[
    ("game-optimizer", include_str!("../../skills/skill-game-optimizer.md")),
    ("mc-cleaner", include_str!("../../skills/skill-mc-cleaner.md")),
    ("pc-cleaner", include_str!("../../skills/skill-pc-cleaner.md")),
    ("hardware-advisor", include_str!("../../skills/skill-hardware-advisor.md")),
    ("crash-debugger", include_str!("../../skills/skill-crash-debugger.md")),
];

/// Consigne commune à toutes les conversations.
pub const BASE_PROMPT: &str = "Tu es le copilote technique intégré à Horizon X, une application Windows qui lance les jeux, gère les instances Minecraft et optimise le PC.
Réponds dans la langue de l'utilisateur (français par défaut), de façon concise et concrète, en Markdown simple (titres, listes, gras, `code`).
Tu n'exécutes rien toi-même et n'utilises aucun outil : tu proposes, l'utilisateur valide d'un clic.
Jetons d'action (chacun seul sur sa ligne, uniquement avec des ID présents dans le contexte) :
- [[tweak:ID]] : interrupteur d'une optimisation Windows.
- [[action:ID]] : bouton d'une action (nettoyage, DNS…).
- [[mc-optimize:ID_INSTANCE]] : ouvre l'optimiseur d'une instance Minecraft.
- [[amazon:RECHERCHE]] : lien de recherche Amazon.fr pour une pièce.
Pour proposer la réécriture d'un fichier listé dans « Fichiers », renvoie son contenu complet dans un bloc ```file:CHEMIN_EXACT``` ; tout autre chemin sera refusé.";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Skill {
    pub id: &'static str,
    pub name: String,
    pub description: String,
    #[serde(skip)]
    pub prompt: String,
}

fn parse(id: &'static str, source: &str) -> Skill {
    let (header, body) = source
        .strip_prefix("---")
        .and_then(|rest| rest.split_once("\n---"))
        .unwrap_or(("", source));
    let field = |key: &str| {
        header
            .lines()
            .find_map(|l| l.strip_prefix(key).and_then(|v| v.strip_prefix(':')))
            .map(|v| v.trim().to_owned())
            .unwrap_or_default()
    };
    Skill { id, name: field("name"), description: field("description"), prompt: body.trim().to_owned() }
}

pub fn all() -> Vec<Skill> {
    SOURCES.iter().map(|(id, src)| parse(id, src)).collect()
}

pub fn get(id: &str) -> Option<Skill> {
    SOURCES.iter().find(|(i, _)| *i == id).map(|(i, src)| parse(i, src))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_skill_has_header_and_prompt() {
        let skills = all();
        assert_eq!(skills.len(), 5);
        for s in skills {
            assert!(!s.name.is_empty() && !s.description.is_empty() && s.prompt.len() > 100, "{}", s.id);
            assert!(!s.prompt.starts_with("---"));
        }
    }
}
