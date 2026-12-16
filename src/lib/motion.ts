import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";

// Réglage « Animations » (Paramètres › Général) : suivre Windows, toujours animer, ou réduire.
// Windows « Effets d'animation » désactivé => WebView2 annonce prefers-reduced-motion: reduce.
export type MotionPref = "system" | "full" | "reduced";
const KEY = "motion";
const systemReduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function motionPref(): MotionPref {
  const v = localStorage.getItem(KEY);
  // Défaut = animations complètes, même si Windows les coupe ; "system" seulement si l'utilisateur l'a choisi.
  return v === "system" || v === "reduced" ? v : "full";
}

/** Le CSS lit [data-motion] : "reduced" coupe tout, "full" ignore prefers-reduced-motion. */
function apply(pref: MotionPref) {
  if (pref === "system") delete document.documentElement.dataset.motion;
  else document.documentElement.dataset.motion = pref;
}
apply(motionPref());

export function setMotionPref(pref: MotionPref) {
  localStorage.setItem(KEY, pref);
  apply(pref);
}

/** Vrai si Windows demande moins d'animations (affiché dans Paramètres). */
export const systemPrefersReduced = systemReduced;

/** Vrai si les animations doivent être coupées (réglage de l'app, sinon celui de Windows). */
export function reducedMotion() {
  const pref = motionPref();
  return pref === "reduced" || (pref === "system" && systemReduced());
}

export const EASE_OUT_EXPO = "cubic-bezier(0.16, 1, 0.3, 1)";

/**
 * Change d'état dans une View Transition (fondu enchaîné natif de Chromium/WebView2) ;
 * sans support ou avec animations réduites, change d'état directement.
 */
export function withViewTransition(update: () => void) {
  if (!document.startViewTransition || reducedMotion()) return update();
  document.startViewTransition(() => flushSync(update));
}

/**
 * Pastille qui glisse sous l'élément actif d'une liste (barre latérale, onglets).
 * Le conteneur reçoit `ref` (et doit être `relative`) ; l'élément actif porte `data-active="true"`.
 */
export function useIndicator<T extends HTMLElement>(active: unknown) {
  const ref = useRef<T>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const measure = () => {
      const el = ref.current?.querySelector<HTMLElement>('[data-active="true"]');
      setBox(el ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight } : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (ref.current) ro.observe(ref.current);
    return () => ro.disconnect();
  }, [active]);

  // Première position sans glissement (sinon la pastille arrive depuis le coin).
  useEffect(() => {
    if (box && !ready) requestAnimationFrame(() => setReady(true));
  }, [box, ready]);

  const style: CSSProperties = box
    ? {
        transform: `translate(${box.x}px, ${box.y}px)`,
        width: box.w,
        height: box.h,
        transition: ready ? `transform 450ms ${EASE_OUT_EXPO}, width 450ms ${EASE_OUT_EXPO}, height 450ms ${EASE_OUT_EXPO}` : "none",
      }
    : { opacity: 0 };
  return [ref, style] as const;
}

/** Nombre qui défile vers sa nouvelle valeur (ease-out-expo). Instantané avec animations réduites. */
export function useCountUp(target: number, ms = 600): number {
  const [value, setValue] = useState(target);
  const from = useRef(target);

  useEffect(() => {
    const start = from.current;
    if (start === target || reducedMotion()) {
      from.current = target;
      setValue(target);
      return;
    }
    const t0 = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const p = Math.min((now - t0) / ms, 1);
      const v = start + (target - start) * (1 - Math.pow(2, -10 * p));
      from.current = p === 1 ? target : v;
      setValue(p === 1 ? target : v);
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, ms]);

  return value;
}

/**
 * Réorganisation douce d'une grille (FLIP) : chaque enfant `[data-flip=id]` qui change de place
 * glisse depuis son ancienne position. Positions relatives au conteneur (qui doit être `relative`),
 * donc insensibles au défilement.
 */
export function useFlip<T extends HTMLElement>(key: unknown) {
  const ref = useRef<T>(null);
  const last = useRef(new Map<string, { x: number; y: number }>());

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const read = () => {
      const now = new Map<string, { x: number; y: number }>();
      root.querySelectorAll<HTMLElement>("[data-flip]").forEach((el) => now.set(el.dataset.flip!, { x: el.offsetLeft, y: el.offsetTop }));
      return now;
    };
    const now = read();
    if (!reducedMotion())
      root.querySelectorAll<HTMLElement>("[data-flip]").forEach((el) => {
        const before = last.current.get(el.dataset.flip!);
        const after = now.get(el.dataset.flip!)!;
        if (!before || (before.x === after.x && before.y === after.y)) return;
        el.animate([{ transform: `translate(${before.x - after.x}px, ${before.y - after.y}px)` }, { transform: "none" }], {
          duration: 500,
          easing: EASE_OUT_EXPO,
        });
      });
    last.current = now;
    // Fenêtre redimensionnée : on oublie les anciennes places pour ne pas animer un simple reflow.
    const ro = new ResizeObserver(() => (last.current = read()));
    ro.observe(root);
    return () => ro.disconnect();
  }, [key]);

  return ref;
}
