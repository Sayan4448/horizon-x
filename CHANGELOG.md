# Changelog

Toutes les évolutions notables de Horizon X. Format inspiré de [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/), versions selon [SemVer](https://semver.org/lang/fr/).

## [1.0.9] — 2026-12-17

### Ajouté
- Vrai effet verre (glassmorphism) sur les menus et pastilles, réglable dans Paramètres, activé d'office sur les PC puissants.

### Corrigé
- « Optimiser » depuis la fiche d'un jeu s'ouvre au premier plan.
- Fond d'écran plus sobre.

### Sécurité
- Nettoyage du cache navigateur : ne suit plus aucun lien ni jonction et reste dans le dossier du navigateur.

## [1.0.8] — 2026-12-17

### Ajouté
- 3 thèmes au choix (Nouveau, Aurore, Classique), proposés au premier lancement et dans Paramètres.
- Onglet Navigateur : RAM, cache et économiseur de mémoire pour Brave, Chrome, Edge, Opera, Vivaldi et Firefox, sans toucher aux connexions.
- Aperçu avant nettoyage : ce que chaque nettoyage fait et ce qu'il laisse intact.
- Wi-Fi : boost et conseils 2,4 / 5 GHz ; priorité des jeux et souris brute.
- Icônes et visuels pour les jeux hors Steam.

## [1.0.7] — 2026-12-16

### Sécurité
- Liens de l'assistant : URL https strictement filtrée et confirmation de l'hôte avant ouverture.

## [1.0.6] — 2026-12-16

### Ajouté
- Jeux hors store : détection des raccourcis du Bureau (Unity, Godot, GZDoom…), Roblox, ajout manuel d'un .exe.
- Recherche web avec Grok (xAI) et liens cliquables dans les réponses de l'assistant.
- Japonais (partiel), section À propos avec la vraie version et le lien GitHub.

### Modifié
- Animations et sons activés par défaut ; la vitrine ne change plus au survol.

## [1.0.5] — 2026-12-15

### Ajouté

- **Effet verre liquide** sur toute l'interface, avec un reflet qui suit la souris.
- **Carrousel** de la Bibliothèque qui change de jeu toutes les 5 secondes (pause au survol).
- **Fiche de jeu** : un clic sur un poster affiche toutes ses infos (temps de jeu, dernier lancement, taille, dossier) avec Jouer, Optimiser et Ouvrir le dossier.
- **Assistant : modes Classique, Jeu et Minecraft**, avec des exemples cliquables de ce que l'IA sait faire.
- **Créateur de modpacks Minecraft** : décrivez le pack, l'IA choisit les mods, Horizon X les vérifie sur Modrinth (compatibilité, dépendances, mods de performance) puis les installe dans le dossier choisi, fichiers vérifiés par empreinte.

### Modifié

- **Mises à jour au choix** : la nouvelle version est proposée en haut et vous décidez de l'installer. L'installation silencieuse reste disponible dans Paramètres.
- **Lancement plus rapide** : le jeu démarre tout de suite, la bibliothèque s'affiche instantanément au démarrage, les pages se chargent à la demande.

## [1.0.4] — 2026-12-15

### Sécurité

- Optimisation IA : les valeurs écrites dans les fichiers de config n'acceptent plus que des caractères inoffensifs (pas de `;`, `//`, `$`, `%`, `\`), et les options de lancement Steam refusent `+connect`, `+exec`, `+rcon`, `+sv_*`, `-insecure`, `-game` et les adresses IP.

## [1.0.3] — 2026-12-15

### Ajouté

- **Page Mises à jour** : liste des logiciels que winget peut mettre à jour, avec « Tout mettre à jour » ou une sélection, et progression ligne par ligne.
- **Export des sauvegardes de jeux** en `.zip` (Documents, Saved Games, AppData, Steam userdata), sans jamais modifier ni supprimer la sauvegarde d'origine.
- **Optimisation d'un jeu par l'IA, appliquée en un clic** : réglages de fichiers de config, options de lancement Steam (Vulkan, etc.) et tweaks Windows, avec sélection, sauvegarde automatique et bouton Annuler. Disponible depuis la Bibliothèque (bouton Optimiser) et l'Assistant.
- **Recherche approfondie** (Claude Code) : l'IA vérifie les réglages compétitifs reconnus du jeu sur le web.
- **Vitrine de la Bibliothèque** : carrousel de tous vos jeux avec temps de jeu et dernier lancement.
- **Animation de démarrage** avec le logo.

### Modifié

- Icône de l'application et images de l'installateur reprennent le logo de l'interface.

### Sécurité

- La recherche web n'a accès qu'aux résultats de recherche (pas de lecture de pages arbitraires), pour qu'une page piégée ne puisse pas faire sortir vos données.

## [1.0.2] — 2026-12-13

### Ajouté

- **Animations fluides** : jeu « À la une » en fondu enchaîné au survol d'un poster, posters inclinés avec reflet, grille qui se réorganise en douceur, transitions de page, pastilles qui glissent, compteurs animés. Réglage Système / Complètes / Réduites dans Paramètres.
- **Effets sonores** calmes (désactivés par défaut), avec volume réglable ; vos propres fichiers dans `public/sfx/` remplacent les sons synthétisés.
- **Onglet Réseau refait** : état de la connexion, ping et gigue en direct, latence vers des serveurs de jeux par région avec région conseillée, comparaison avant/après, test de bufferbloat, DNS conseillé d'après la mesure.
- **Assistant IA** : installation des fournisseurs en un clic (winget, npm, pip), panneau de configuration (connexion, modèle, clé, URL locale), modèles conseillés selon votre PC, téléchargement d'un modèle Ollama, test de connexion.
- **Installation automatique des mises à jour** au démarrage (désactivable).

## [1.0.1] — 2026-12-13

### Corrigé

- Versions des plugins de mise à jour alignées entre l'interface et le moteur Rust (la 1.0.0 n'a pas pu être construite).

## [1.0.0] — 2026-12-13

Première version publique.

### Ajouté

- **Bibliothèque** : détection automatique des jeux Steam et Epic Games, posters et bannières, temps de jeu, dernier lancement, recherche, filtre par store, lancement en un clic.
- **Optimiseur PC** : réglages Windows réversibles en quatre catégories (performances, confidentialité, réseau, nettoyage), score d'optimisation, DNS en un clic avec mesure de latence, mode Boost avant le lancement d'un jeu, liste des processus gourmands.
- **Specs et monitoring** : fiche matérielle complète, courbes temps réel CPU/GPU/RAM/VRAM, températures, diagnostic de goulot d'étranglement.
- **Assistant IA** : Claude Code, Gemini CLI, Codex, OpenCode, Aider, Ollama, LM Studio, Groq, OpenRouter, Mistral, DeepSeek et xAI ; skills (optimiser un jeu, conseil matériel, nettoyage, crash) ; pièces jointes ; boutons d'action dans les réponses ; CLI en lecture seule ; clés API dans le Gestionnaire d'identification Windows.
- **Sécurité** : point de restauration avant les modifications, sauvegarde `.horizon-bak` des fichiers réécrits, droits administrateur demandés au besoin.
- **Mise à jour automatique** depuis GitHub Releases, avec vérification de signature.
- Assistant de premier démarrage, interface en français et en anglais.

[1.0.2]: https://github.com/Sayan4448/horizon-x/releases/tag/v1.0.2
[1.0.1]: https://github.com/Sayan4448/horizon-x/releases/tag/v1.0.1
[1.0.0]: https://github.com/Sayan4448/horizon-x/releases/tag/v1.0.0
