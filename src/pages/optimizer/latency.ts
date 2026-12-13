// Code couleur des mesures réseau (ping, gigue, perte).
export const GOOD = "text-accent-2";
export const FAIR = "text-amber-300";
export const BAD = "text-red-400";

export function pingClass(ms: number | null | undefined): string {
  if (ms == null) return "text-zinc-500";
  return ms < 50 ? GOOD : ms < 100 ? FAIR : BAD;
}
export const jitterClass = (ms: number | null) => (ms == null ? "text-zinc-500" : ms < 5 ? GOOD : ms < 15 ? FAIR : BAD);
export const lossClass = (pct: number) => (pct === 0 ? "text-zinc-400" : pct < 5 ? FAIR : BAD);
