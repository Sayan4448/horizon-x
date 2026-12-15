import { reducedMotion } from "../lib/motion";

/** Reflet spéculaire du verre : un seul écouteur délégué pose --gx/--gy/--gl sur le `.glass` survolé. */
export function installGlassGlow() {
  let current: HTMLElement | null = null;
  let frame = 0;
  const clear = () => {
    current?.style.removeProperty("--gl");
    current = null;
  };
  const move = (e: PointerEvent) => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const el = reducedMotion() ? null : (e.target as Element | null)?.closest<HTMLElement>(".glass") ?? null;
      if (el !== current) clear();
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--gx", `${e.clientX - r.left}px`);
      el.style.setProperty("--gy", `${e.clientY - r.top}px`);
      el.style.setProperty("--gl", "1");
      current = el;
    });
  };
  document.addEventListener("pointermove", move, { passive: true });
  document.addEventListener("pointerleave", clear);
  return () => {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerleave", clear);
    cancelAnimationFrame(frame);
  };
}
