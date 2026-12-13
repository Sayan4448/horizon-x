// Installation et réglage des fournisseurs IA (commandes ai_* de src-tauri/src/commands/ai.rs).
import { Channel, invoke } from "@tauri-apps/api/core";
import type { MessageKey } from "./i18n";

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

/** Explication traduite d'une erreur de fournisseur : clé, quota, réseau, délai. */
export function errorHint(message: string): MessageKey | null {
  if (/HTTP (401|403)|non connecté|not logged|unauthori[sz]ed|invalid api key/i.test(message)) return "assistant.err.auth";
  if (/HTTP 429|rate limit|quota/i.test(message)) return "assistant.err.quota";
  if (/timeout|délai dépassé|n'a pas répondu/i.test(message)) return "assistant.err.timeout";
  if (/injoignable|hors ligne|connection|dns/i.test(message)) return "assistant.err.offline";
  if (/clé API .* manquante/i.test(message)) return "assistant.err.noKey";
  return null;
}
