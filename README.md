<div align="center">

**Français** · [English](README.en.md)

<img src="docs/banner.png" alt="Horizon X — games · tweaks · ai" width="100%">

### Launcher de jeux, optimiseur Windows et copilote IA, dans une seule app légère.

[![Dernière version](https://img.shields.io/github/v/release/Sayan4448/horizon-x?label=version&color=8b6cff&style=flat-square)](https://github.com/Sayan4448/horizon-x/releases/latest)
[![Téléchargements](https://img.shields.io/github/downloads/Sayan4448/horizon-x/total?label=t%C3%A9l%C3%A9chargements&color=3ee0d0&style=flat-square)](https://github.com/Sayan4448/horizon-x/releases)
[![Windows 10/11](https://img.shields.io/badge/Windows-10%20%2F%2011-0078D4?style=flat-square&logo=windows11&logoColor=white)](https://github.com/Sayan4448/horizon-x/releases/latest)
[![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square&logo=tauri&logoColor=white)](https://tauri.app)

<a href="https://github.com/Sayan4448/horizon-x/releases/latest">
  <img src="https://img.shields.io/badge/T%C3%A9l%C3%A9charger%20pour%20Windows-8b6cff?style=for-the-badge&logo=windows11&logoColor=white" alt="Télécharger pour Windows" height="44">
</a>

</div>

---

## Sommaire

- [Bibliothèque](#-bibliothèque)
- [Optimiseur PC](#-optimiseur-pc)
- [Specs et monitoring](#-specs-et-monitoring)
- [Assistant IA](#-assistant-ia)
- [Installation et mises à jour](#-installation-et-mises-à-jour)
- [Sécurité et confidentialité](#-sécurité-et-confidentialité)
- [Développer](#-développer)

## 🎮 Bibliothèque

Tous vos jeux Steam et Epic Games, détectés automatiquement, dans une seule grille.

- Posters et bannières récupérés depuis les stores, temps de jeu et dernier lancement.
- Recherche instantanée et filtre par store.
- Lancement en un clic, avec le **mode Boost** en option juste avant le jeu.

<img src="docs/screenshots/library.png" alt="Bibliothèque de jeux Horizon X" width="100%">

## ⚡ Optimiseur PC

Des réglages Windows expliqués un par un, que vous activez et désactivez librement.

- **Performances** : Mode Jeu, planification GPU accélérée (HAGS), plan « Performances optimales », capture Game Bar, priorité multimédia, applications en arrière-plan.
- **Confidentialité** : télémétrie, service DiagTrack, identifiant publicitaire, expériences personnalisées, historique d'activités, recherche Bing du menu Démarrer.
- **Réseau** : DNS en un clic (Cloudflare, Google, AdGuard, Quad9, NextDNS) avec mesure de latence, algorithme de Nagle, bridage réseau, partage P2P des mises à jour.
- **Nettoyage** : fichiers temporaires, cache shader GPU, journaux et vidages de crash, cache DNS.
- **Mode Boost** : ferme les programmes gourmands de votre choix avant de lancer un jeu.
- **Processus** : les plus gourmands en mémoire, fermeture en un clic (les processus système sont protégés).

<img src="docs/screenshots/optimizer.png" alt="Optimiseur PC Horizon X" width="100%">

## 📊 Specs et monitoring

- Processeur, carte graphique, mémoire, VRAM et disques en un coup d'œil.
- Courbes en temps réel (CPU, GPU, RAM, VRAM) et températures quand Windows les expose.
- **Diagnostic de goulot d'étranglement** : quel composant limite votre PC, et quelle mise à niveau serait la plus rentable.

<img src="docs/screenshots/specs.png" alt="Specs et monitoring Horizon X" width="100%">

## ✨ Assistant IA

Un copilote technique qui connaît votre configuration et vos jeux.

- **Fournisseurs au choix** : Claude Code, Gemini CLI, Codex, OpenCode, Aider (CLI déjà installées), Ollama et LM Studio (local), Groq, OpenRouter, Mistral, DeepSeek et xAI (API cloud).
- **Skills** prêts à l'emploi : optimiser un jeu, conseil matériel, nettoyer le PC, diagnostiquer un crash.
- Ciblez un jeu avec `@`, joignez un log ou une capture d'écran.
- Les réponses contiennent des **boutons d'action** (réglage, nettoyage) : rien ne s'applique sans votre clic.
- Les CLI sont lancées en **lecture seule** : l'IA lit, elle n'exécute pas de commandes sur votre PC.
- Les clés API sont rangées dans le **Gestionnaire d'identification Windows**, jamais en clair sur le disque.

<img src="docs/screenshots/assistant.png" alt="Assistant IA Horizon X" width="100%">

## 📦 Installation et mises à jour

1. Téléchargez `Horizon X_x.y.z_x64-setup.exe` depuis la [dernière version](https://github.com/Sayan4448/horizon-x/releases/latest).
2. Lancez l'installateur : l'assistant de premier démarrage vous guide ensuite.

**Mise à jour automatique** : au démarrage, Horizon X vérifie s'il existe une nouvelle version sur GitHub Releases. Si oui, un badge apparaît ; un clic télécharge la mise à jour, vérifie sa signature et relance l'app.

L'interface est disponible en **français** et en **anglais** (langue de Windows par défaut, modifiable dans les paramètres).

> [!NOTE]
> L'installateur n'est pas signé par un certificat de code : Windows SmartScreen peut afficher « Windows a protégé votre ordinateur ». Cliquez sur **Informations complémentaires** puis **Exécuter quand même**.

## 🔒 Sécurité et confidentialité

- **Réglages réversibles** : chaque optimisation se désactive depuis le même interrupteur, qui rend à Windows son comportement par défaut (le plan d'alimentation précédent est restauré).
- **Point de restauration** : Horizon X peut créer un point de restauration Windows avant les modifications (option activée par défaut).
- **Sauvegardes** : un fichier modifié par l'IA est d'abord copié en `.horizon-bak`.
- **Droits administrateur** demandés seulement quand un réglage l'exige.
- **Pas de télémétrie ni de compte.** Horizon X ne se connecte qu'aux services utiles à ses fonctions : CDN Steam/Epic pour les posters, GitHub pour les mises à jour, serveurs DNS pour la mesure de latence, et les API d'IA que **vous** choisissez. Vos messages ne partent que vers le fournisseur sélectionné.

## 🛠️ Développer

Prérequis : [Node.js](https://nodejs.org) 22+, [Rust](https://rustup.rs) stable et les [prérequis Tauri pour Windows](https://tauri.app/start/prerequisites/).

```powershell
npm install
npm run tauri dev
```

Publier une version (met à jour le numéro, crée le tag `vX.Y.Z` et le pousse ; GitHub Actions construit l'installateur, sa signature de mise à jour et le fichier `latest.json` lu par l'app) :

```powershell
npm run release -- X.Y.Z
```

| Dossier | Contenu |
| --- | --- |
| `src/` | Interface React 19 + TypeScript + Tailwind CSS 4 |
| `src-tauri/` | Backend Rust (Tauri 2) : scan des jeux, réglages Windows, monitoring, IA |
| `docs/` | Bannière, captures et scripts qui les génèrent |

Les visuels se régénèrent avec `python docs/make_banner.py` et `node docs/capture/shoot.mjs docs/screenshots` (serveur `npx vite --port 1440` lancé, données fictives).

Un bug, une idée ? [Ouvrez une issue](https://github.com/Sayan4448/horizon-x/issues/new/choose). L'historique des versions est dans le [CHANGELOG](CHANGELOG.md).
