// Contrat des commandes de la page Mises à jour (src-tauri/src/commands/updates.rs).
import { invoke } from "@tauri-apps/api/core";
import type { Store } from "./api";

export interface Package {
  name: string;
  /** Id winget, validé côté Rust contre le dernier listage. */
  id: string;
  version: string;
  available: string;
  source: string;
}

export interface UpgradeList {
  /** false = winget absent (App Installer non installé). */
  winget: boolean;
  packages: Package[];
}

export interface SaveDir {
  path: string;
  sizeBytes: number;
}

export interface GameSaves {
  gameId: string;
  name: string;
  store: Store;
  dirs: SaveDir[];
}

export interface SavesScan {
  games: GameSaves[];
  /** Documents\Horizon X\Sauvegardes */
  defaultDest: string;
}

export const updatesApi = {
  list: () => invoke<UpgradeList>("updates_list"),
  /** Un paquet à la fois ; peut ouvrir l'UAC. */
  upgrade: (id: string) => invoke<void>("updates_upgrade", { id }),
  openStore: () => invoke<void>("updates_open_store"),
  scanSaves: () => invoke<SavesScan>("saves_scan"),
  /** Renvoie le chemin de la nouvelle archive .zip (jamais d'écrasement). */
  exportSave: (path: string, gameName: string, dest: string) => invoke<string>("saves_export", { path, gameName, dest }),
  /** null si l'utilisateur annule. */
  pickFolder: () => invoke<string | null>("saves_pick_folder"),
  openFolder: (path: string) => invoke<void>("saves_open_folder", { path }),
};
