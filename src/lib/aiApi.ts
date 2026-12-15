// Installation et réglage des fournisseurs IA (commandes ai_* de src-tauri/src/commands/ai.rs).
import { Channel, invoke } from "@tauri-apps/api/core";
import type { MessageKey } from "./i18n";
import type { AskRequest } from "./api";

export interface InstallPlan {
  tool: "winget" | "npm" | "pip";
  package: string;
  /** Ligne de commande lancée, affichée avant confirmation. */
  command: string;
  toolFound: boolean;
}

export interface InstallResult {
  ok: boolean;
  /** Fin de la sortie de l'installateur. */
  output: string;
}

export interface CliStatus {
  path: string | null;
  version: string | null;
  /** null : état inconnu. */
  loggedIn: boolean | null;
  canLogin: boolean;
}

export interface TestResult {
  reply: string;
  ms: number;
}

export type Reason = "default" | "known" | "free" | "fast" | "fits" | "tooBig" | "vision";

export interface Recommended {
  model: string;
  reasons: Reason[];
  /** Mémoire estimée (Go) d'un modèle local. */
  sizeGb: number | null;
  recommended: boolean;
}

export interface PullProgress {
  status: string;
  completed: number | null;
  total: number | null;
}

export const aiApi = {
  /** null : rien à installer (fournisseur cloud). */
  installPlan: (provider: string) => invoke<InstallPlan | null>("ai_install_plan", { provider }),
  install: (provider: string) => invoke<InstallResult>("ai_install", { provider }),
  cliStatus: (provider: string) => invoke<CliStatus>("ai_cli_status", { provider }),
  /** Ouvre une console visible avec la commande de connexion officielle. */
  login: (provider: string) => invoke<void>("ai_login", { provider }),
  openKeyPage: (provider: string) => invoke<void>("ai_open_key_page", { provider }),
  test: (provider: string) => invoke<TestResult>("ai_test", { provider }),
  recommended: (provider: string, vision: boolean) => invoke<Recommended[]>("ai_recommended_models", { provider, vision }),
  pullSuggestion: () => invoke<string>("ai_pull_suggestion"),
  pull: (model: string, onProgress: (p: PullProgress) => void) => {
    const channel = new Channel<PullProgress>();
    channel.onmessage = onProgress;
    return invoke<void>("ai_pull", { model, onProgress: channel });
  },
};

export type Impact = "fps" | "quality" | "latency";

/** Changement typé d'un bloc ```horizon-tune```, validé côté Rust. */
export type TuneChange =
  | { kind: "file"; path: string; key: string; value: string; section?: string }
  | { kind: "launch_option"; value: string }
  | { kind: "tweak"; id: string };

export type TuneProposal = TuneChange & { label: string; why: string; impact: Impact };

export interface TunePlan {
  changes: TuneProposal[];
  /** Changements écartés par la validation, avec la raison. */
  rejected: string[];
}

export interface TuneOutcome {
  ok: boolean;
  message: string;
}

export const tuneApi = {
  /** Question à l'IA ; `research` n'a d'effet qu'avec Claude Code (outils web en lecture seule). */
  ask: (request: AskRequest & { research: boolean }) => invoke<string>("ai_ask", { request }),
  /** Lit et valide le bloc horizon-tune (ou la réponse entière) pour ce jeu. */
  parse: (gameId: string, text: string) => invoke<TunePlan>("tune_parse", { gameId, text }),
  /** Un résultat par changement, dans l'ordre envoyé. */
  apply: (gameId: string, changes: TuneChange[]) => invoke<TuneOutcome[]>("tune_apply", { gameId, changes }),
  canUndo: () => invoke<boolean>("tune_can_undo"),
  undo: () => invoke<string[]>("tune_undo"),
};

/** Explication traduite d'une erreur de fournisseur : clé, quota, réseau, délai. */
export function errorHint(message: string): MessageKey | null {
  if (/HTTP (401|403)|non connecté|not logged|unauthori[sz]ed|invalid api key/i.test(message)) return "assistant.err.auth";
  if (/HTTP 429|rate limit|quota/i.test(message)) return "assistant.err.quota";
  if (/timeout|délai dépassé|n'a pas répondu/i.test(message)) return "assistant.err.timeout";
  if (/injoignable|hors ligne|connection|dns/i.test(message)) return "assistant.err.offline";
  if (/clé API .* manquante/i.test(message)) return "assistant.err.noKey";
  return null;
}

// ── Modpacks Minecraft (src-tauri/src/modpack.rs) ──

export interface ProposedMod {
  slug: string;
  why: string;
}

export interface Proposal {
  name: string;
  mods: ProposedMod[];
}

export interface PlannedMod {
  slug: string;
  projectId: string;
  title: string;
  version: string;
  filename: string;
  url: string;
  sha512: string;
  size: number;
  reason: "ai" | "dependency" | "performance";
  requiredBy: string | null;
  gameVersions: string[];
  loaders: string[];
  incompatible: string[];
}

export interface ModpackPlan {
  mcVersion: string;
  loader: string;
  mods: PlannedMod[];
  missing: { slug: string; reason: string; optional: boolean }[];
  totalSize: number;
}

export interface ModpackProgress {
  index: number;
  total: number;
  name: string;
}

export interface InstallReport {
  written: string[];
  /** Déjà présents : laissés intacts. */
  skipped: string[];
  failed: string[];
  modsDir: string;
}

export const modpackApi = {
  parse: (text: string) => invoke<Proposal>("modpack_parse", { text }),
  resolve: (mcVersion: string, loader: string, mods: ProposedMod[]) => invoke<ModpackPlan>("modpack_resolve", { mcVersion, loader, mods }),
  /** Problèmes de compatibilité ; liste vide = test réussi. */
  check: (plan: ModpackPlan) => invoke<string[]>("modpack_check", { plan }),
  install: (plan: ModpackPlan, folder: string, onProgress: (p: ModpackProgress) => void) => {
    const channel = new Channel<ModpackProgress>();
    channel.onmessage = onProgress;
    return invoke<InstallReport>("modpack_install", { plan, folder, onProgress: channel });
  },
  /** Dialogue natif ; null si annulé. */
  pickFolder: () => invoke<string | null>("saves_pick_folder"),
};
