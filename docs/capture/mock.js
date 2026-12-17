// Faux backend Tauri pour les captures du README : données fictives uniquement.
(() => {
  const lang = window.__SHOT_LANG || "fr";
  localStorage.setItem("wizardDone", "1");
  localStorage.setItem("theme", localStorage.getItem("theme") ?? "nouveau");
  localStorage.setItem("glass", "1");
  localStorage.setItem("lang", lang);
  localStorage.setItem("aiProvider", "claude");

  const art = (title, c1, c2, w, h, sub) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
<radialGradient id="r" cx=".7" cy=".3" r=".7"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>
<rect width="100%" height="100%" fill="url(#g)"/><rect width="100%" height="100%" fill="url(#r)"/>
<g fill="#000" opacity=".28"><polygon points="0,${h} ${w * 0.3},${h * 0.55} ${w * 0.55},${h * 0.8} ${w * 0.8},${h * 0.5} ${w},${h * 0.75} ${w},${h}"/></g>
<circle cx="${w * 0.68}" cy="${h * 0.32}" r="${Math.min(w, h) * 0.12}" fill="#fff" opacity=".22"/>
${sub ? `<text x="50%" y="${h * 0.86}" text-anchor="middle" font-family="Segoe UI, sans-serif" font-weight="800" font-size="${w * 0.085}" fill="#fff" letter-spacing="2">${title.toUpperCase()}</text>` : ""}
</svg>`;
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  };
  const now = Math.floor(Date.now() / 1000);
  const G = [
    ["Neon Drift", "steam", "#ff3cac", "#2b86c5", 2860, 1],
    ["Ashen Crown", "steam", "#f7971e", "#3a1c71", 7420, 3],
    ["Orbital Frontier", "epic", "#0f2027", "#2c5364", 1310, 6],
    ["Hollow Tides", "steam", "#00c6ff", "#0072ff", 640, 9],
    ["Circuit Breakers", "epic", "#8e2de2", "#4a00e0", 3120, 14],
    ["Last Lantern", "steam", "#f12711", "#f5af19", 215, 20],
    ["Starfall Tactics", "steam", "#1d976c", "#093028", 4980, 27],
    ["Iron Meridian", "epic", "#536976", "#292e49", 880, 40],
    ["Pixel Harbor", "steam", "#fc466b", "#3f5efb", 1530, 55],
    ["Frostbound", "steam", "#83a4d4", "#1e3c72", 2210, 70],
  ];
  const games = G.map(([name, store, c1, c2, mins, days], i) => ({
    id: `${store}:${1000 + i}`,
    name,
    store,
    installDir: `D:\\Games\\${name}`,
    launchUri: `${store}://run/${1000 + i}`,
    art: { cover: [art(name, c1, c2, 600, 900, true)], hero: [art(name, c1, c2, 1920, 620, false)], logo: [] },
    playtimeMinutes: store === "steam" ? mins : null,
    lastPlayed: now - days * 86400,
  }));

  const fr = lang === "fr";
  const tw = (id, label, description, category, enabled, needsAdmin = true, needsReboot = false) =>
    ({ id, label, description, category, enabled, needsAdmin, needsReboot, error: null });
  const tweaks = [
    tw("game_mode", "Mode Jeu Windows", "Donne la priorité au jeu au premier plan.", "performance", true, false),
    tw("hags", "Planification GPU accélérée (HAGS)", "Le GPU gère sa propre mémoire vidéo.", "performance", true, true, true),
    tw("ultimate_power", "Plan « Performances optimales »", "Désactive les économies d'énergie du processeur.", "performance", false),
    tw("game_dvr", "Capture Game Bar désactivée", "Coupe l'enregistrement en arrière-plan.", "performance", true, false),
    tw("system_responsiveness", "Priorité multimédia aux jeux", "Réserve moins de CPU aux tâches de fond.", "performance", false),
    tw("background_apps", "Applications en arrière-plan coupées", "Les apps du Store ne tournent plus en fond.", "performance", false, false),
    tw("telemetry", "Télémétrie Windows minimale", "Envoie le minimum de données de diagnostic.", "privacy", true),
    tw("diagtrack", "Service de télémétrie (DiagTrack)", "Arrête le service de collecte.", "privacy", true),
    tw("advertising_id", "Identifiant publicitaire désactivé", "Plus de publicité ciblée dans les apps.", "privacy", true, false),
    tw("tailored_experiences", "Expériences personnalisées désactivées", "Pas de suggestions basées sur vos données.", "privacy", false, false),
    tw("activity_history", "Historique d'activités désactivé", "Windows ne garde plus la chronologie.", "privacy", false),
    tw("web_search", "Recherche Bing dans le menu Démarrer", "Recherche locale uniquement.", "privacy", false, false),
    tw("nagle", "Algorithme de Nagle désactivé", "Réduit la latence des paquets en jeu.", "network", true),
    tw("network_throttling", "Bridage réseau multimédia désactivé", "Lève la limite réseau pendant la lecture.", "network", false),
    tw("delivery_optimization", "Partage P2P des mises à jour coupé", "Vos mises à jour ne partent plus vers d'autres PC.", "network", true),
  ];
  const actions = [
    { id: "clean_temp", label: "Fichiers temporaires", description: "Dossiers Temp de Windows et de l'utilisateur.", category: "cleanup", needsAdmin: false, sizeBytes: 2.4 * 1024 ** 3 },
    { id: "clean_shader", label: "Cache shader GPU", description: "Recompilé au prochain lancement des jeux.", category: "cleanup", needsAdmin: false, sizeBytes: 812 * 1024 ** 2 },
    { id: "clean_logs", label: "Journaux et vidages de crash", description: "Rapports d'erreur et minidumps.", category: "cleanup", needsAdmin: true, sizeBytes: 356 * 1024 ** 2 },
    { id: "flush_dns", label: "Purger le cache DNS", description: "Résout les sites qui ne répondent plus.", category: "network", needsAdmin: false, sizeBytes: null },
    { id: "restore_point", label: "Point de restauration", description: "Instantané système avant modification.", category: "system", needsAdmin: true, sizeBytes: null },
  ];
  const dnsProviders = [
    ["auto", "Automatique (FAI)", "DNS fournis par la box / le routeur.", []],
    ["cloudflare", "Cloudflare", "Le plus rapide en moyenne, respect de la vie privée.", ["1.1.1.1", "1.0.0.1"]],
    ["google", "Google", "Très fiable, présent partout.", ["8.8.8.8", "8.8.4.4"]],
    ["adguard", "AdGuard DNS", "Bloque publicités et traqueurs pour tout le PC.", ["94.140.14.14", "94.140.15.15"]],
    ["quad9", "Quad9", "Bloque les domaines malveillants connus.", ["9.9.9.9", "149.112.112.112"]],
    ["nextdns", "NextDNS", "Filtrage personnalisable (profil sur nextdns.io).", ["45.90.28.0", "45.90.30.0"]],
  ].map(([id, name, description, servers]) => ({ id, name, description, servers }));

  const GB = 1024 ** 3;
  const specs = {
    cpu: "AMD Ryzen 7 7800X3D 8-Core Processor", cpuMhz: 4200, physicalCores: 8, threads: 16,
    ramBytes: 32 * GB, ramUsedBytes: 13.6 * GB,
    gpus: [{ name: "NVIDIA GeForce RTX 4070 SUPER", vramBytes: 12 * GB, driver: "566.36" }],
    disks: [
      { mount: "C:\\", kind: "SSD", totalBytes: 1000 * 1e9, freeBytes: 412 * 1e9 },
      { mount: "D:\\", kind: "SSD", totalBytes: 2000 * 1e9, freeBytes: 735 * 1e9 },
    ],
    os: "Windows 11 Pro 24H2", host: "GAMING-PC", uptimeSecs: 3 * 3600 + 1240,
  };
  let tick = 0;
  const procs = [
    ["NeonDrift.exe", 4.1 * GB, 38.2], ["chrome.exe", 1.6 * GB, 3.1], ["Discord.exe", 0.62 * GB, 0.8],
    ["steamwebhelper.exe", 0.48 * GB, 0.4], ["EpicGamesLauncher.exe", 0.31 * GB, 0.2], ["explorer.exe", 0.21 * GB, 0.3, true],
    ["OneDrive.exe", 0.12 * GB, 0.1], ["dwm.exe", 0.11 * GB, 1.2, true],
  ];
  const live = (withProcesses) => {
    tick++;
    const w = (b, a) => b + a * Math.sin(tick / 2.3) + (Math.random() - 0.5) * a;
    return {
      cpuPercent: w(46, 8), cpuMhz: 4950, ramUsedBytes: 13.6 * GB + w(0, 0.3 * GB), ramTotalBytes: 32 * GB,
      gpuPercent: w(91, 5), vramUsedBytes: 9.1 * GB + w(0, 0.2 * GB),
      temperatures: [["CPU", w(68, 3)], ["GPU", w(64, 2)]],
      processes: withProcesses
        ? procs.map(([name, mem, cpu, prot], i) => ({ pid: 4200 + i * 37, name, memoryBytes: mem, cpuPercent: cpu, protected: !!prot }))
        : [],
    };
  };
  const providers = [
    ["claude", "Claude Code", "cli", true, "C:\\Users\\player\\AppData\\Roaming\\npm\\claude.cmd", false, null],
    ["gemini", "Gemini CLI", "cli", true, "C:\\Users\\player\\AppData\\Roaming\\npm\\gemini.cmd", false, null],
    ["codex", "Codex", "cli", false, "Non installé", false, null],
    ["opencode", "OpenCode", "cli", false, "Non installé", false, null],
    ["aider", "Aider", "cli", false, "Non installé", false, null],
    ["ollama", "Ollama", "local", true, "http://localhost:11434", false, "qwen3:8b"],
    ["lmstudio", "LM Studio", "local", false, "http://localhost:1234 injoignable", false, null],
    ["groq", "Groq", "cloud", true, "Clé enregistrée", true, "llama-3.3-70b-versatile"],
    ["openrouter", "OpenRouter", "cloud", false, "Clé manquante", true, null],
    ["mistral", "Mistral AI", "cloud", false, "Clé manquante", true, null],
    ["deepseek", "DeepSeek", "cloud", false, "Clé manquante", true, null],
    ["xai", "Grok (xAI)", "cloud", false, "Clé manquante", true, null],
  ].map(([id, label, group, available, detail, needsKey, model]) => ({ id, label, group, available, detail, needsKey, model }));
  const skills = [
    { id: "game-optimizer", name: fr ? "Optimiser un jeu" : "Optimise a game", description: "" },
    { id: "hardware-advisor", name: fr ? "Conseil matériel" : "Hardware advice", description: "" },
    { id: "pc-cleaner", name: fr ? "Nettoyer le PC" : "Clean the PC", description: "" },
    { id: "crash-debugger", name: fr ? "Diagnostiquer un crash" : "Debug a crash", description: "" },
  ];
  const answer = fr
    ? `Ton PC est bien équilibré : la **RTX 4070 SUPER** tourne à ~91 % pendant que le **7800X3D** reste vers 46 %. C'est le GPU qui limite, ce qui est normal en 1440p.

Pour gagner quelques images dans *Neon Drift* :

- Active le plan d'alimentation haute performance :
[[tweak:ultimate_power]]
- Vide le cache shader GPU (812 Mo), il sera recompilé proprement :
[[action:clean_shader]]
- Dans le jeu, passe le DLSS en mode **Qualité** et limite les FPS à 3 images sous la fréquence de ton écran.`
    : `Your PC is well balanced: the **RTX 4070 SUPER** runs at ~91% while the **7800X3D** stays around 46%. The GPU is the limit, which is expected at 1440p.

To gain a few frames in *Neon Drift*:

- Turn on the high performance power plan:
[[tweak:ultimate_power]]
- Clear the GPU shader cache (812 MB), it will be rebuilt cleanly:
[[action:clean_shader]]
- In game, set DLSS to **Quality** and cap FPS 3 frames below your monitor's refresh rate.`;

  const settings = {
    minimizeToTray: true, startWithWindows: false, boostOnLaunch: true,
    boostCloseProcesses: ["OneDrive.exe"], restorePointBeforeChanges: true, backupGameFiles: true,
    customPaths: {}, ollamaUrl: "http://localhost:11434", lmstudioUrl: "http://localhost:1234", aiModels: { claude: "sonnet" },
  };
  const delay = (v, ms = 30) => new Promise((r) => setTimeout(() => r(v), ms));
  const handlers = {
    is_elevated: () => true,
    get_settings: () => settings,
    save_settings: () => null,
    scan_games: () => games,
    browser_list: () => [],
    mc_launchers: () => [], mc_instances: () => [],
    list_tweaks: () => tweaks,
    set_tweak: (a) => ({ ...tweaks.find((t) => t.id === a.id), enabled: a.enabled }),
    list_actions: () => actions,
    dns_providers: () => dnsProviders,
    dns_status: () => ({ adapter: "Ethernet", servers: ["1.1.1.1", "1.0.0.1"], active: "cloudflare" }),
    dns_latencies: () => [["auto", 18], ["cloudflare", 9], ["google", 14], ["adguard", 22], ["quad9", 17], ["nextdns", 21]],
    system_specs: () => specs,
    monitor_live: (a) => live(a?.withProcesses),
    ai_providers: () => providers,
    ai_models: () => ["sonnet", "opus", "haiku"],
    ai_skills: () => skills,
    ai_ask: () => delay(answer, 400),
    secret_status: () => ({ groq: true }),
    "plugin:updater|check": () => null,
    "plugin:event|listen": () => 1,
    "plugin:event|unlisten": () => null,
    "plugin:window|is_maximized": () => false,
  };
  let cb = 0;
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => ++cb,
    unregisterCallback: () => {},
    convertFileSrc: (p) => p,
    invoke: async (cmd, args) => {
      const h = handlers[cmd];
      if (!h) { console.warn("mock: commande non simulée", cmd); return null; }
      return h(args);
    },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
})();
