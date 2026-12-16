// Effets sonores d'interface : fichier public/sfx/<nom>.wav|.ogg s'il existe, sinon ton doux synthétisé.
export type Sfx = "hover" | "click" | "switch" | "launch" | "toggleOn" | "toggleOff" | "success" | "error" | "notify";

const FILE: Record<Sfx, string> = {
  hover: "hover",
  click: "click",
  switch: "switch",
  launch: "launch",
  toggleOn: "toggle-on",
  toggleOff: "toggle-off",
  success: "success",
  error: "error",
  notify: "notify",
};

// Écart minimal entre deux sons du même nom : pas de rafale au survol d'une grille.
const MIN_GAP: Partial<Record<Sfx, number>> = { hover: 140, switch: 120 };
const MASTER = 0.35; // plafond global : le curseur de volume va de 0 à ce niveau.

const ENABLED_KEY = "sfxEnabled";
const VOLUME_KEY = "sfxVolume";

export const sfxEnabled = () => localStorage.getItem(ENABLED_KEY) !== "0"; // activés par défaut
export const setSfxEnabled = (on: boolean) => localStorage.setItem(ENABLED_KEY, on ? "1" : "0");
export const sfxVolume = () => Number(localStorage.getItem(VOLUME_KEY) ?? 0.3);
export function setSfxVolume(v: number) {
  localStorage.setItem(VOLUME_KEY, String(v));
  if (master) master.gain.value = v * MASTER;
}

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const buffers = new Map<Sfx, Promise<AudioBuffer | null>>();
const lastPlayed = new Map<Sfx, number>();

function audio() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = sfxVolume() * MASTER;
    master.connect(ctx.destination);
  }
  if (ctx.state === "suspended") void ctx.resume();
  return { ctx, master: master! };
}

/** Premier fichier qui se décode (.wav puis .ogg) ; null si aucun (le serveur de dev renvoie index.html). */
function load(name: Sfx): Promise<AudioBuffer | null> {
  let p = buffers.get(name);
  if (!p) {
    const { ctx } = audio();
    p = (async () => {
      for (const ext of ["wav", "ogg"]) {
        try {
          const res = await fetch(`/sfx/${FILE[name]}.${ext}`);
          if (res.ok) return await ctx.decodeAudioData(await res.arrayBuffer());
        } catch {
          // absent ou illisible : extension suivante
        }
      }
      return null;
    })();
    buffers.set(name, p);
  }
  return p;
}

/** Joue un son d'interface (sans effet si les sons sont désactivés ou joués trop rapprochés). */
export function play(name: Sfx) {
  if (!sfxEnabled()) return;
  const now = performance.now();
  if (now - (lastPlayed.get(name) ?? -Infinity) < (MIN_GAP[name] ?? 40)) return;
  lastPlayed.set(name, now);
  const { ctx, master } = audio();
  void load(name).then((buffer) => {
    if (!buffer) return synth(ctx, master, name);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(master);
    src.start();
  });
}

// ---------- Sons de remplacement : tons courts, faibles, timbre verre ----------

/** Une note : sinus + partiel inharmonique léger (×2,76, comme un verre tinté), attaque 5 ms, extinction exponentielle. */
function tone(ctx: AudioContext, out: AudioNode, at: number, freq: number, dur: number, gain: number, type: OscillatorType = "sine") {
  const t = ctx.currentTime + at;
  for (const [mult, g] of [
    [1, gain],
    [2.76, gain * 0.18],
  ]) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = mult === 1 ? type : "sine";
    osc.frequency.value = freq * mult;
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(g, t + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(env).connect(out);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }
}

const NOTES: Record<Sfx, [at: number, freq: number, dur: number, gain: number, type?: OscillatorType][]> = {
  hover: [[0, 1568, 0.06, 0.05]],
  click: [[0, 1046, 0.09, 0.12]],
  switch: [
    [0, 784, 0.12, 0.09],
    [0.05, 1175, 0.18, 0.08],
  ],
  launch: [
    [0, 523, 0.3, 0.1, "triangle"],
    [0.07, 659, 0.3, 0.1, "triangle"],
    [0.14, 784, 0.35, 0.1, "triangle"],
    [0.21, 1046, 0.6, 0.11],
  ],
  toggleOn: [
    [0, 880, 0.1, 0.1],
    [0.06, 1318, 0.16, 0.09],
  ],
  toggleOff: [
    [0, 1175, 0.1, 0.09],
    [0.06, 784, 0.16, 0.08],
  ],
  success: [
    [0, 784, 0.5, 0.1],
    [0.09, 1175, 0.6, 0.09],
  ],
  error: [
    [0, 330, 0.22, 0.12, "triangle"],
    [0.11, 262, 0.3, 0.12, "triangle"],
  ],
  notify: [
    [0, 1046, 0.35, 0.09],
    [0.12, 1318, 0.5, 0.08],
  ],
};

function synth(ctx: AudioContext, out: AudioNode, name: Sfx) {
  for (const [at, freq, dur, gain, type] of NOTES[name]) tone(ctx, out, at, freq, dur, gain, type);
}

// ---------- Branchement global : un écouteur pour toute l'interface ----------

const TARGET = "button:not(:disabled), a[href], [data-sfx]";

/**
 * Survol → « hover », clic → « click » sur tout bouton ou lien.
 * Un élément choisit son son avec data-sfx="switch" (ou "none" pour aucun), son survol avec data-sfx-hover.
 */
export function installSfx() {
  const over = (e: PointerEvent) => {
    const el = (e.target as Element).closest<HTMLElement>(TARGET);
    if (!el || el.contains(e.relatedTarget as Node | null)) return;
    const name = el.dataset.sfxHover ?? "hover";
    if (name !== "none") play(name as Sfx);
  };
  const click = (e: MouseEvent) => {
    const el = (e.target as Element).closest<HTMLElement>(TARGET);
    const name = el?.dataset.sfx ?? "click";
    if (el && name !== "none") play(name as Sfx);
  };
  document.addEventListener("pointerover", over);
  document.addEventListener("click", click);
  return () => {
    document.removeEventListener("pointerover", over);
    document.removeEventListener("click", click);
  };
}
