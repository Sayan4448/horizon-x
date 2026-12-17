// Contrat des commandes de diagnostic réseau (src-tauri/src/tweaks/netdiag.rs).
import { invoke } from "@tauri-apps/api/core";

export interface WifiDetails {
  ssid: string | null;
  signalPercent: number | null;
  band: string | null;
  channel: number | null;
  radio: string | null;
  rxMbps: number | null;
  txMbps: number | null;
}

export interface NetAdapter {
  name: string;
  description: string;
  wireless: boolean;
  /** Mbit/s négociés avec la box ou le point d'accès. */
  linkMbps: number | null;
  ipv4: string | null;
  gateway: string | null;
  /** Port TCP sur lequel la passerelle répond ; null = passerelle non mesurable. */
  gatewayPort: number | null;
  wifi: WifiDetails | null;
}

export interface NetStats {
  min: number | null;
  avg: number | null;
  max: number | null;
  jitter: number | null;
  /** 0 à 100. */
  loss: number;
}

export type RegionId = "eu_west" | "eu_central" | "us_east" | "us_west" | "asia";

export interface ServerResult {
  id: string;
  region: RegionId;
  city: string;
  host: string;
  stats: NetStats;
}

export interface Diagnosis {
  gateway: NetStats | null;
  /** Triés par ping moyen ; injoignables en dernier. */
  servers: ServerResult[];
  recommended: RegionId | null;
}

export interface Bufferbloat {
  idle: NetStats;
  loaded: NetStats;
  increase: number | null;
  grade: "A+" | "A" | "B" | "C" | "D" | "F";
  downloadMbps: number;
}

export const netApi = {
  /** null = aucune carte connectée à Internet. */
  adapter: () => invoke<NetAdapter | null>("net_adapter"),
  ping: (ip: string, port: number) => invoke<number | null>("net_ping", { ip, port }),
  diagnose: (gateway: string | null, port: number | null) => invoke<Diagnosis>("net_diagnose", { gateway, port }),
  /** ~10 s, télécharge jusqu'à 200 Mo. */
  bufferbloat: () => invoke<Bufferbloat>("net_bufferbloat"),
};
