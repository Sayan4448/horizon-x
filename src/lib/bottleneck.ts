// Diagnostic matériel hors ligne : scores relatifs « jeu » déduits du nom du CPU / GPU,
// estimation du goulot d'étranglement et score de santé. Fonctions pures, sans dépendance
// (exécutables par `node --experimental-strip-types`, voir bottleneck.test.ts).
// shortcut: scores approximatifs (moyennes 1080p/1440p publiques), à recaler si un modèle sort de la table.

/** Échelle GPU : RTX 4090 = 100 (performances raster relatives). */
const GPU_SCORES: [string, number][] = [
  // NVIDIA GTX 900 / 10 / 16
  ["gtx 950", 9], ["gtx 960", 11], ["gtx 970", 16], ["gtx 980", 19], ["gtx 980 ti", 24], ["gtx titan x", 25],
  ["gtx 1050", 10], ["gtx 1050 ti", 12], ["gtx 1060", 19], ["gtx 1070", 25], ["gtx 1070 ti", 28],
  ["gtx 1080", 31], ["gtx 1080 ti", 40], ["gtx 1630", 9], ["gtx 1650", 15], ["gtx 1650 super", 19],
  ["gtx 1660", 22], ["gtx 1660 super", 25], ["gtx 1660 ti", 25],
  // NVIDIA RTX 20 → 50
  ["rtx 2060", 29], ["rtx 2060 super", 34], ["rtx 2070", 35], ["rtx 2070 super", 40], ["rtx 2080", 43],
  ["rtx 2080 super", 45], ["rtx 2080 ti", 53], ["titan rtx", 56],
  ["rtx 3050", 24], ["rtx 3060", 33], ["rtx 3060 ti", 43], ["rtx 3070", 49], ["rtx 3070 ti", 52],
  ["rtx 3080", 60], ["rtx 3080 ti", 66], ["rtx 3090", 68], ["rtx 3090 ti", 74],
  ["rtx 4060", 38], ["rtx 4060 ti", 46], ["rtx 4070", 57], ["rtx 4070 super", 65], ["rtx 4070 ti", 71],
  ["rtx 4070 ti super", 75], ["rtx 4080", 83], ["rtx 4080 super", 85], ["rtx 4090", 100],
  ["rtx 5050", 37], ["rtx 5060", 46], ["rtx 5060 ti", 52], ["rtx 5070", 67], ["rtx 5070 ti", 82],
  ["rtx 5080", 91], ["rtx 5090", 128],
  // AMD RX 400 → 9000
  ["rx 460", 8], ["rx 470", 17], ["rx 480", 19], ["rx 550", 6], ["rx 560", 9], ["rx 570", 18], ["rx 580", 20],
  ["rx 590", 22], ["vega 56", 27], ["vega 64", 30], ["radeon vii", 37],
  ["rx 5500 xt", 18], ["rx 5600 xt", 30], ["rx 5700", 33], ["rx 5700 xt", 37],
  ["rx 6400", 13], ["rx 6500 xt", 15], ["rx 6600", 33], ["rx 6600 xt", 37], ["rx 6650 xt", 39],
  ["rx 6700", 43], ["rx 6700 xt", 47], ["rx 6750 xt", 50], ["rx 6800", 58], ["rx 6800 xt", 66],
  ["rx 6900 xt", 71], ["rx 6950 xt", 75],
  ["rx 7600", 38], ["rx 7600 xt", 40], ["rx 7700 xt", 54], ["rx 7800 xt", 63], ["rx 7900 gre", 68],
  ["rx 7900 xt", 79], ["rx 7900 xtx", 88],
  ["rx 9060 xt", 50], ["rx 9070", 76], ["rx 9070 xt", 83],
  // Intel Arc
  ["arc a310", 10], ["arc a380", 14], ["arc a580", 30], ["arc a750", 34], ["arc a770", 37],
  ["arc b570", 38], ["arc b580", 43],
];

function normalize(name: string): string {
  return name
    .toLowerCase()
    .replace(/\((tm|r|c)\)|™|®/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Clé la plus longue contenue dans le nom (« rtx 4070 ti super » avant « rtx 4070 »). */
function longestMatch(name: string, table: [string, number][]): number | null {
  const n = ` ${normalize(name)} `;
  let best: [string, number] | null = null;
  for (const entry of table) {
    if (n.includes(` ${entry[0]} `) && (!best || entry[0].length > best[0].length)) best = entry;
  }
  return best ? best[1] : null;
}

/** Score GPU relatif (RTX 4090 = 100), null si le modèle n'est pas reconnu. */
export function scoreGpu(name: string): number | null {
  const n = normalize(name);
  const score = longestMatch(n, GPU_SCORES);
  if (score !== null) return /\b(laptop|mobile|max q)\b/.test(n) ? Math.round(score * 0.7) : score;
  // Graphismes intégrés : de quoi afficher le bureau, pas de quoi jouer.
  if (/\b(uhd|iris|hd graphics|radeon graphics|vega \d graphics|radeon \d{3}m)\b/.test(n)) return 5;
  return null;
}

/** Score CPU relatif en jeu (Ryzen 7 7800X3D ≈ 100), null si le modèle n'est pas reconnu. */
export function scoreCpu(name: string): number | null {
  const n = normalize(name);

  // Ryzen AI 300 (Zen 5 portable)
  const ai = /ryzen ai (?:max\+? )?(\d)\b/.exec(n);
  if (ai) return 78 + (Number(ai[1]) - 7) * 2;

  const ryzen = /ryzen ([3579]) (?:pro )?(\d)(\d)(\d\d) ?(x3d|xt|x|ge|g|f|hx|hs|h|u)?\b/.exec(n);
  if (ryzen) {
    const [, tier, genDigit, , , suffix = ""] = ryzen;
    const gen: Record<string, number> = { "1": 45, "2": 50, "3": 60, "4": 58, "5": 75, "6": 72, "7": 88, "8": 80, "9": 95 };
    let s = gen[genDigit] + ({ "3": -10, "5": -4, "7": 0, "9": 3 } as Record<string, number>)[tier];
    if (suffix === "x3d") s += 12;
    else if (suffix === "xt") s += 1;
    else if (suffix === "u") s -= 15;
    else if (suffix === "h" || suffix === "hs" || suffix === "hx") s -= 6;
    // Ryzen 4000 de bureau est rare : un « 4800H » reste un Zen 2 portable.
    return s;
  }

  const ultra = /core ultra ([579]) (\d)(\d\d) ?(k|kf|f|h|hx|u|v)?\b/.exec(n);
  if (ultra) {
    const [, tier, series, , suffix = ""] = ultra;
    let s = series === "1" ? 72 : suffix === "v" || suffix === "h" || suffix === "u" ? 78 : 90;
    s += ({ "5": -5, "7": 0, "9": 3 } as Record<string, number>)[tier];
    if (suffix === "u") s -= 8;
    return s;
  }

  const core = /\bi([3579]) (\d{4,5})(ks|kf|k|f|t|hk|hx|h|u|p|g\d)?\b/.exec(n);
  if (core) {
    const [, tier, digits, suffix = ""] = core;
    // 5 chiffres (12600K) ou portable 4 chiffres en « 1 » (1165G7) : génération sur deux chiffres.
    const generation = digits.length === 5 || digits[0] === "1" ? Number(digits.slice(0, 2)) : Number(digits[0]);
    const gen: Record<number, number> = { 6: 44, 7: 48, 8: 55, 9: 60, 10: 64, 11: 68, 12: 82, 13: 90, 14: 92 };
    if (!(generation in gen)) return null;
    let s = gen[generation] + ({ "3": -12, "5": -5, "7": 0, "9": 4 } as Record<string, number>)[tier];
    if (suffix.startsWith("k")) s += 2;
    else if (suffix === "u" || suffix === "p" || suffix.startsWith("g")) s -= 15;
    else if (suffix.startsWith("h")) s -= 6;
    else if (suffix === "t") s -= 4;
    return s;
  }
  return null;
}

export type Verdict = "cpu" | "gpu" | "balanced";

export interface Bottleneck {
  /** Composant qui limite les images par seconde. */
  verdict: Verdict;
  /** Écart estimé entre les deux composants, en %. */
  percent: number;
  label: string;
  advice: string;
}

/**
 * Score CPU nécessaire pour alimenter un GPU donné. Étalonné sur deux paires équilibrées
 * en 1080p : 7800X3D + RTX 4090 (100/100) et Ryzen 7 3700X + RTX 2070 Super (60/40).
 */
function cpuNeededFor(gpu: number): number {
  return 100 - (100 - gpu) * (40 / 60);
}

export function estimateBottleneck(cpuScore: number, gpuScore: number): Bottleneck {
  const needed = Math.max(cpuNeededFor(gpuScore), 1);
  const percent = Math.round(Math.abs(1 - Math.min(cpuScore, needed) / Math.max(cpuScore, needed)) * 100);
  if (percent < 8)
    return {
      verdict: "balanced",
      percent,
      label: "Configuration équilibrée",
      advice: "Le processeur et la carte graphique travaillent au même rythme.",
    };
  const strong = percent >= 20;
  if (cpuScore > needed)
    return {
      verdict: "gpu",
      percent,
      label: strong ? "Limitée par la carte graphique" : "Légèrement limitée par la carte graphique",
      advice: strong
        ? "La carte graphique plafonne : c'est la mise à niveau la plus rentable."
        : "Normal en jeu : baissez la qualité graphique ou la résolution pour gagner des images.",
    };
  return {
    verdict: "cpu",
    percent,
    label: strong ? "Limitée par le processeur" : "Légèrement limitée par le processeur",
    advice: strong
      ? "Le processeur ne suit pas : montez en résolution ou changez de CPU."
      : "Jouer en 1440p ou activer plus d'effets exploite mieux la carte graphique.",
  };
}

export interface HealthInput {
  ramUsedBytes: number;
  ramTotalBytes: number;
  disks: { mount: string; totalBytes: number; freeBytes: number }[];
  temperatures: [string, number][];
}

export interface Health {
  /** 0 – 100 */
  score: number;
  issues: { severity: "warn" | "bad"; text: string }[];
}

export function healthScore({ ramUsedBytes, ramTotalBytes, disks, temperatures }: HealthInput): Health {
  const issues: Health["issues"] = [];
  let score = 100;

  const ram = ramTotalBytes ? (ramUsedBytes / ramTotalBytes) * 100 : 0;
  if (ram > 90) {
    score -= 25;
    issues.push({ severity: "bad", text: `Mémoire saturée (${Math.round(ram)} %) : fermez des applications.` });
  } else if (ram > 75) {
    score -= 10;
    issues.push({ severity: "warn", text: `Mémoire chargée (${Math.round(ram)} %).` });
  }

  for (const d of disks) {
    if (!d.totalBytes) continue;
    const free = (d.freeBytes / d.totalBytes) * 100;
    if (free < 5) {
      score -= 20;
      issues.push({ severity: "bad", text: `Disque ${d.mount} presque plein (${free.toFixed(0)} % libre).` });
    } else if (free < 10) {
      score -= 10;
      issues.push({ severity: "warn", text: `Disque ${d.mount} : moins de 10 % d'espace libre.` });
    }
  }

  const hottest = temperatures.reduce<[string, number] | null>((a, t) => (!a || t[1] > a[1] ? t : a), null);
  if (hottest && hottest[1] >= 90) {
    score -= 25;
    issues.push({ severity: "bad", text: `${hottest[0]} très chaud (${Math.round(hottest[1])} °C).` });
  } else if (hottest && hottest[1] >= 80) {
    score -= 10;
    issues.push({ severity: "warn", text: `${hottest[0]} chaud (${Math.round(hottest[1])} °C).` });
  }

  return { score: Math.max(0, score), issues };
}
