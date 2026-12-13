<div align="center">

[Français](README.md) · **English**

<img src="docs/banner.png" alt="Horizon X — games · tweaks · ai" width="100%">

### Game launcher, Windows optimizer and AI copilot, in one lightweight app.

[![Latest release](https://img.shields.io/github/v/release/Sayan4448/horizon-x?label=release&color=8b6cff&style=flat-square)](https://github.com/Sayan4448/horizon-x/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/Sayan4448/horizon-x/total?label=downloads&color=3ee0d0&style=flat-square)](https://github.com/Sayan4448/horizon-x/releases)
[![Windows 10/11](https://img.shields.io/badge/Windows-10%20%2F%2011-0078D4?style=flat-square&logo=windows11&logoColor=white)](https://github.com/Sayan4448/horizon-x/releases/latest)
[![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square&logo=tauri&logoColor=white)](https://tauri.app)

<a href="https://github.com/Sayan4448/horizon-x/releases/latest">
  <img src="https://img.shields.io/badge/Download%20for%20Windows-8b6cff?style=for-the-badge&logo=windows11&logoColor=white" alt="Download for Windows" height="44">
</a>

</div>

---

## Contents

- [Library](#-library)
- [PC Optimizer](#-pc-optimizer)
- [Specs and monitoring](#-specs-and-monitoring)
- [AI Assistant](#-ai-assistant)
- [Install and updates](#-install-and-updates)
- [Security and privacy](#-security-and-privacy)
- [Development](#-development)

## 🎮 Library

All your Steam and Epic Games titles, detected automatically, in a single grid.

- Covers and banners fetched from the stores, playtime and last played date.
- Instant search and per-store filter.
- One-click launch, with optional **Boost mode** right before the game starts.

<img src="docs/screenshots/library-en.png" alt="Horizon X game library" width="100%">

## ⚡ PC Optimizer

Windows tweaks explained one by one, which you turn on and off freely.

- **Performance**: Game Mode, hardware-accelerated GPU scheduling (HAGS), "Ultimate Performance" power plan, Game Bar capture, multimedia priority, background apps.
- **Privacy**: telemetry, DiagTrack service, advertising ID, tailored experiences, activity history, Bing search in the Start menu.
- **Network**: one-click DNS (Cloudflare, Google, AdGuard, Quad9, NextDNS) with latency test, Nagle's algorithm, network throttling, peer-to-peer update sharing.
- **Cleanup**: temporary files, GPU shader cache, logs and crash dumps, DNS cache.
- **Boost mode**: closes the resource-hungry programs you choose before a game starts.
- **Processes**: the heaviest ones by memory, closed in one click (system processes are protected).

<img src="docs/screenshots/optimizer-en.png" alt="Horizon X PC optimizer" width="100%">

## 📊 Specs and monitoring

- CPU, GPU, memory, VRAM and drives at a glance.
- Real-time graphs (CPU, GPU, RAM, VRAM) and temperatures when Windows exposes them.
- **Bottleneck diagnosis**: which component holds your PC back, and which upgrade would pay off most.

<img src="docs/screenshots/specs-en.png" alt="Horizon X specs and monitoring" width="100%">

## ✨ AI Assistant

A tech copilot that knows your hardware and your games.

- **Pick your provider**: Claude Code, Gemini CLI, Codex, OpenCode, Aider (CLIs you already installed), Ollama and LM Studio (local), Groq, OpenRouter, Mistral, DeepSeek and xAI (cloud APIs).
- Ready-made **skills**: optimise a game, hardware advice, clean the PC, debug a crash.
- Target a game with `@`, attach a log or a screenshot.
- Answers include **action buttons** (tweak, cleanup): nothing is applied until you click.
- CLIs run in **read-only** mode: the AI reads, it does not run commands on your PC.
- API keys are stored in the **Windows Credential Manager**, never in plain text on disk.

<img src="docs/screenshots/assistant-en.png" alt="Horizon X AI assistant" width="100%">

## 📦 Install and updates

1. Download `Horizon X_x.y.z_x64-setup.exe` from the [latest release](https://github.com/Sayan4448/horizon-x/releases/latest).
2. Run the installer: the first-launch wizard guides you from there.

**Automatic updates**: at startup, Horizon X checks GitHub Releases for a new version. If there is one, a badge appears; one click downloads the update, verifies its signature and restarts the app.

The interface is available in **English** and **French** (Windows language by default, changeable in Settings).

> [!NOTE]
> The installer is not signed with a code-signing certificate, so Windows SmartScreen may show "Windows protected your PC". Click **More info**, then **Run anyway**.

## 🔒 Security and privacy

- **Reversible tweaks**: every optimisation turns off from the same switch, which gives Windows back its default behaviour (the previous power plan is restored).
- **Restore point**: Horizon X can create a Windows restore point before making changes (on by default).
- **Backups**: a file rewritten by the AI is first copied to `.horizon-bak`.
- **Administrator rights** are requested only when a tweak needs them.
- **No telemetry, no account.** Horizon X only connects to the services its features need: Steam/Epic CDNs for covers, GitHub for updates, DNS servers for the latency test, and the AI APIs **you** choose. Your messages go only to the selected provider.

## 🛠️ Development

Requirements: [Node.js](https://nodejs.org) 22+, stable [Rust](https://rustup.rs) and the [Tauri prerequisites for Windows](https://tauri.app/start/prerequisites/).

```powershell
npm install
npm run tauri dev
```

Publish a release (bumps the version, creates the `vX.Y.Z` tag and pushes it; GitHub Actions builds the installer, its update signature and the `latest.json` file read by the app):

```powershell
npm run release -- X.Y.Z
```

| Folder | Contents |
| --- | --- |
| `src/` | React 19 + TypeScript + Tailwind CSS 4 interface |
| `src-tauri/` | Rust backend (Tauri 2): game scan, Windows tweaks, monitoring, AI |
| `docs/` | Banner, screenshots and the scripts that generate them |

Visuals are rebuilt with `python docs/make_banner.py` and `node docs/capture/shoot.mjs docs/screenshots` (with `npx vite --port 1440` running, mock data only).

Found a bug or have an idea? [Open an issue](https://github.com/Sayan4448/horizon-x/issues/new/choose). Version history lives in the [CHANGELOG](CHANGELOG.md).
