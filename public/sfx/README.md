# Effets sonores d'interface

Déposez ici vos propres sons : Horizon X les joue à la place des sons de remplacement synthétisés.
Un son absent garde son remplacement ; aucun redémarrage du code n'est nécessaire, seulement de l'application.

| Fichier | Quand |
| --- | --- |
| `hover.wav` | survol d'un bouton, d'un lien ou d'un poster (limité : pas de rafale) |
| `click.wav` | clic sur un bouton, navigation dans la barre latérale |
| `switch.wav` | changement de jeu à la une, d'onglet, de section ou de langue |
| `launch.wav` | bouton Jouer (À la une ou poster) |
| `toggle-on.wav` | interrupteur activé |
| `toggle-off.wav` | interrupteur désactivé |
| `success.wav` | action réussie (point de restauration, assistant de démarrage terminé) |
| `error.wav` | échec (lancement, scan, action) |
| `notify.wav` | information (rescan de la bibliothèque terminé) |

- Format : `.wav` ou `.ogg` (le `.wav` est essayé en premier). Nom exact, en minuscules.
- Gardez-les courts (50–600 ms) et normalisés bas : le volume global de l'app est déjà plafonné.
- Les sons sont désactivés par défaut : Paramètres › Général › Effets sonores.

Code : `src/lib/sfx.ts`. Un élément choisit son son avec `data-sfx="switch"` (ou `"none"`),
son survol avec `data-sfx-hover`.
