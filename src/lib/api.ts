// Contrat typé des commandes Tauri (src-tauri/src/commands/*). Partagé par toutes les pages :
// ne modifier qu'en accord avec le backend.
import { convertFileSrc, invoke } from "@tauri-apps/api/core";

// ---------- Bibliothèque ----------
export type Store = "steam" | "epic" | "local" | "roblox";
export const STORE_LABEL: Record<Store, string> = { steam: "Steam", epic: "Epic Games", local: "Local", roblox: "Roblox" };

/** Candidats par ordre de préférence : chemin local absolu ou URL. */
export interface Art {
  cover: string[];
  hero: string[];
  logo: string[];
}

export interface Game {
  id: string;
  name: string;
  store: Store;
  installDir: string;
  launchUri: string;
  art: Art;
  /** Minutes jouées (Steam). */
  playtimeMinutes: number | null;
  /** Dernier lancement, secondes Unix (Steam ou journal Horizon X). */
  lastPlayed: number | null;
}

// ---------- Optimiseur ----------
export type CategoryId = "privacy" | "performance" | "cleanup" | "network" | "browser";

export interface TweakState {
  id: string;
  label: string;
  description: string;
  category: CategoryId;
  enabled: boolean;
  needsAdmin: boolean;
  needsReboot: boolean;
  error: string | null;
}

export interface ActionInfo {
  id: string;
  label: string;
  description: string;
  details: string;
  preserves: string;
  warning: string | null;
  category: CategoryId | "system";
  needsAdmin: boolean;
  sizeBytes: number | null;
}

export interface BrowserInfo {
  id: string;
  name: string;
  installed: boolean;
  running: boolean;
  processCount: number;
  ramBytes: number;
  cacheBytes: number;
  supportsPolicies: boolean;
  memorySaver: boolean;
  backgroundOff: boolean;
  preloadOff: boolean;
}

export interface TrimResult {
  id: string;
  name: string;
  beforeBytes: number;
  afterBytes: number;
  freedBytes: number;
  trimmedProcesses: number;
}

export interface BrowserCleanResult {
  id: string;
  freedBytes: number;
  message: string;
}

export interface ActionResult {
  message: string;
  freedBytes: number | null;
}

export interface DnsProvider {
  id: string;
  name: string;
  description: string;
  servers: string[];
}

export interface DnsStatus {
  adapter: string | null;
  servers: string[];
  /** id du fournisseur reconnu, null = autre / automatique */
  active: string | null;
}

// ---------- Système ----------
export interface Specs {
  cpu: string;
  cpuMhz: number;
  physicalCores: number | null;
  threads: number;
  ramBytes: number;
  ramUsedBytes: number;
  gpus: { name: string; vramBytes: number | null; driver: string | null }[];
  disks: { mount: string; kind: string; totalBytes: number; freeBytes: number }[];
  os: string;
  host: string;
  uptimeSecs: number;
}

export interface ProcessInfo {
  pid: number;
  name: string;
  memoryBytes: number;
  cpuPercent: number;
  /** Processus système : fermeture refusée. */
  protected: boolean;
}

export interface Live {
  cpuPercent: number;
  cpuMhz: number;
  ramUsedBytes: number;
  ramTotalBytes: number;
  gpuPercent: number | null;
  vramUsedBytes: number | null;
  /** [libellé du capteur, °C] — souvent vide sous Windows sans droits admin. */
  temperatures: [string, number][];
  /** Vide si `withProcesses` est false. Triés par mémoire. */
  processes: ProcessInfo[];
}

export interface Settings {
  minimizeToTray: boolean;
  startWithWindows: boolean;
  boostOnLaunch: boolean;
  boostCloseProcesses: string[];
  restorePointBeforeChanges: boolean;
  backupGameFiles: boolean;
  /** Installe sans clic les mises à jour trouvées au démarrage. */
  autoUpdateSilent: boolean;
  /** id (`steam`) -> dossier personnalisé */
  customPaths: Record<string, string>;
  ollamaUrl: string;
  lmstudioUrl: string;
  /** fournisseur IA -> modèle choisi */
  aiModels: Record<string, string>;
}

// ---------- IA ----------
export interface Provider {
  id: string;
  label: string;
  group: "cli" | "local" | "cloud";
  available: boolean;
  /** Chemin de la CLI, URL locale, ou raison de l'indisponibilité. */
  detail: string;
  needsKey: boolean;
  model: string | null;
}

export interface Skill {
  id: string;
  name: string;
  description: string;
}

export interface Attachment {
  name: string;
  mime: string;
  /** base64 sans préfixe data: */
  data: string;
}

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  attachments?: Attachment[];
}

export interface AskRequest {
  provider: string;
  messages: ChatMessage[];
  skill: string | null;
  /** `game:<id>` */
  refs: string[];
}

/** Forme de AppError côté Rust. */
export interface AppError {
  kind: "needsAdmin" | "notFound" | "invalid" | "io";
  message: string;
}

export const api = {
  // Bibliothèque
  scanGames: () => invoke<Game[]>("scan_games"),
  /** Renvoie les étapes du mode Boost appliquées avant le lancement. */
  launchGame: (gameId: string, launchUri: string) => invoke<string[]>("launch_game", { gameId, launchUri }),
  /** Ouvre le dossier d'installation d'un jeu scanné. */
  openGameFolder: (gameId: string) => invoke<void>("open_game_folder", { gameId }),
  addCustomGame: () => invoke<boolean>("add_custom_game"),
  removeCustomGame: (gameId: string) => invoke<void>("remove_custom_game", { gameId }),
  /** Taille du dossier du jeu en octets (null si trop long à mesurer). */
  gameSize: (gameId: string) => invoke<number | null>("game_size", { gameId }),
  /** Liens autorisés : amazon.fr, modrinth.com, curseforge.com, nextdns.io. */
  openUrl: (url: string) => invoke<void>("open_url", { url }),

  // Optimiseur
  listTweaks: () => invoke<TweakState[]>("list_tweaks"),
  setTweak: (id: string, enabled: boolean) => invoke<TweakState>("set_tweak", { id, enabled }),
  listActions: () => invoke<ActionInfo[]>("list_actions"),
  runAction: (id: string) => invoke<ActionResult>("run_action", { id }),
  dnsProviders: () => invoke<DnsProvider[]>("dns_providers"),
  dnsStatus: () => invoke<DnsStatus>("dns_status"),
  /** Exige les droits admin. */
  dnsSet: (id: string) => invoke<DnsStatus>("dns_set", { id }),
  /** [id fournisseur, latence ms | null] */
  dnsLatencies: () => invoke<[string, number | null][]>("dns_latencies"),
  wifiBoost: () => invoke<string>("wifi_boost"),
  browserList: () => invoke<BrowserInfo[]>("browser_list"),
  browserSetPolicy: (id: string, setting: string, enabled: boolean) =>
    invoke<BrowserInfo>("browser_set_policy", { id, setting, enabled }),
  browserOptimizeSafe: (id: string) => invoke<BrowserInfo>("browser_optimize_safe", { id }),
  browserTrimRam: (id: string) => invoke<TrimResult>("browser_trim_ram", { id }),
  browserCleanCache: (id: string) => invoke<BrowserCleanResult>("browser_clean_cache", { id }),
  runBoost: () => invoke<string[]>("run_boost"),

  // Système
  systemSpecs: () => invoke<Specs>("system_specs"),
  monitorLive: (withProcesses: boolean) => invoke<Live>("monitor_live", { withProcesses }),
  killProcess: (pid: number) => invoke<void>("kill_process", { pid }),
  isElevated: () => invoke<boolean>("is_elevated"),
  relaunchAsAdmin: () => invoke<void>("relaunch_as_admin"),
  getSettings: () => invoke<Settings>("get_settings"),
  saveSettings: (settings: Settings) => invoke<void>("save_settings", { settings }),
  /** fournisseur -> clé enregistrée (la clé elle-même n'est jamais renvoyée). */
  secretStatus: () => invoke<Record<string, boolean>>("secret_status"),
  /** Valeur vide = suppression. */
  setSecret: (provider: string, value: string) => invoke<void>("set_secret", { provider, value }),

  // IA
  aiProviders: () => invoke<Provider[]>("ai_providers"),
  aiModels: (provider: string) => invoke<string[]>("ai_models", { provider }),
  aiSkills: () => invoke<Skill[]>("ai_skills"),
  aiAsk: (request: AskRequest) => invoke<string>("ai_ask", { request }),
  /** N'écrit que les fichiers montrés à l'IA dans la conversation ; sauvegarde .horizon-bak. */
  aiWriteFile: (path: string, content: string) => invoke<string>("ai_write_file", { path, content }),
};

export function errorText(e: unknown): string {
  const err = e as Partial<AppError> | undefined;
  if (err?.kind === "needsAdmin") return "Droits administrateur requis";
  return err?.message ?? String(e);
}

/** Chemin Windows absolu -> URL du protocole asset ; une URL passe telle quelle. */
export function artSrc(candidate: string): string {
  return /^[a-zA-Z]:\\/.test(candidate) ? convertFileSrc(candidate) : candidate;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} Go`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} Mo`;
  return `${Math.round(bytes / 1024)} Ko`;
}

export function formatPlaytime(minutes: number | null): string | null {
  if (!minutes) return null;
  return minutes < 60 ? `${minutes} min` : `${Math.round(minutes / 60)} h`;
}

export const CATEGORIES: { id: CategoryId; label: string; description: string; icon: string }[] = [
  {
    id: "performance",
    label: "Performances",
    description: "Mode Jeu, GPU, plan d'alimentation, souris.",
    icon: "M13 3 5 14h6l-1 7 8-11h-6z",
  },
  {
    id: "browser",
    label: "Navigateurs",
    description: "Brave, Chrome, Edge, Firefox : -70 % RAM sans rien casser.",
    icon: "M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 0c2.5 2.7 4 6.2 4 10s-1.5 7.3-4 10m0-20c-2.5 2.7-4 6.2-4 10s1.5 7.3 4 10M2.5 9h19M2.5 15h19",
  },
  {
    id: "network",
    label: "Réseau & Wi-Fi",
    description: "Wi-Fi stable, DNS, Nagle, bridage réseau.",
    icon: "M2 9a15 15 0 0 1 20 0M5 13a10 10 0 0 1 14 0M8.5 16.5a5 5 0 0 1 7 0M12 20h.01",
  },
  {
    id: "cleanup",
    label: "Nettoyage",
    description: "Temporaires, caches navigateurs, GPU, journaux.",
    icon: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  },
  {
    id: "privacy",
    label: "Confidentialité",
    description: "Télémétrie, pistage publicitaire, historique.",
    icon: "M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z",
  },
];
