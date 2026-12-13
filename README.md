# Horizon X

Launcher de jeux et optimiseur Windows, avec un copilote IA.

- **Bibliothèque** : jeux Steam et Epic détectés automatiquement, posters, temps de jeu, lancement en un clic.
- **Optimiseur PC** : réglages Windows réversibles (télémétrie, Mode Jeu, HAGS, plan d'alimentation, Nagle…), nettoyage, DNS en un clic, mode Boost.
- **Specs** : monitoring en temps réel (CPU, GPU, RAM, VRAM) et diagnostic de goulot d'étranglement.
- **Assistant IA** : Claude Code, Gemini CLI, Codex, OpenCode, modèles locaux (Ollama, LM Studio) et API cloud.
- **Mise à jour automatique** depuis les Releases GitHub.

## Installer

Téléchargez `Horizon X_x.y.z_x64-setup.exe` dans les [Releases](https://github.com/Sayan4448/horizon-x/releases/latest).

## Développer

```powershell
npm install
npm run tauri dev
```

Stack : Tauri 2, Rust, React 19, TypeScript, Tailwind CSS 4.

## Publier une version

```powershell
npm run release -- 1.0.1
```

Le script met le numéro à jour, crée le tag `v1.0.1` et le pousse ; GitHub Actions construit l'installateur signé et le fichier `latest.json` lu par l'application.
