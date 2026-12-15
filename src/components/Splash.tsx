import { useEffect, useRef } from "react";
import { useI18n } from "../lib/i18n";
import { EASE_OUT_EXPO, reducedMotion } from "../lib/motion";

/**
 * Animation de démarrage (≤ 1,6 s) : le logo se dessine, s'allume en néon, le nom apparaît,
 * puis fondu vers l'app. Clic ou touche : passer. Animations réduites : simple fondu.
 * Le fondu de sortie passe par l'API Web Animations, que la règle CSS des animations réduites ne coupe pas.
 */
export function Splash({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const leaving = useRef(false);

  const leave = () => {
    if (leaving.current || !ref.current) return;
    leaving.current = true;
    const duration = reducedMotion() ? 250 : 400;
    ref.current.animate([{ opacity: 1 }, { opacity: 0 }], { duration, easing: EASE_OUT_EXPO, fill: "forwards" });
    // Minuterie plutôt que `.finished` : une fenêtre cachée met les animations en pause.
    window.setTimeout(onDone, duration);
  };

  useEffect(() => {
    const id = window.setTimeout(leave, reducedMotion() ? 150 : 1200);
    window.addEventListener("keydown", leave);
    return () => {
      clearTimeout(id);
      window.removeEventListener("keydown", leave);
    };
  }, []);

  // Mêmes tracés que components/Logo.tsx (viewBox 48), chacun dessiné à son tour.
  return (
    <div
      ref={ref}
      onClick={leave}
      title={t("splash.skip")}
      className="fixed inset-0 z-[100] flex cursor-pointer flex-col items-center justify-center gap-6 bg-ink"
    >
      <svg viewBox="0 0 48 48" className="splash-glow size-32" aria-hidden>
        <defs>
          <linearGradient id="hx-splash-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--color-accent)" />
            <stop offset="1" stopColor="var(--color-accent-2)" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="44" height="44" rx="13" fill="#0f0f14" className="splash-fill" />
        <rect x="2" y="2" width="44" height="44" rx="13" fill="none" stroke="url(#hx-splash-grad)" strokeWidth="2" pathLength={1} className="splash-draw" />
        <path d="M10 30a14 14 0 0 1 28 0" fill="none" stroke="url(#hx-splash-grad)" strokeWidth="2.5" strokeLinecap="round" pathLength={1} className="splash-draw [--d:0.2s]" />
        <path d="M8 30h32" stroke="url(#hx-splash-grad)" strokeWidth="2" strokeLinecap="round" opacity="0.6" pathLength={1} className="splash-draw [--d:0.35s]" />
        <path d="M17 13l14 22" stroke="url(#hx-splash-grad)" strokeWidth="3.2" strokeLinecap="round" pathLength={1} className="splash-draw [--d:0.45s]" />
        <path d="M31 13 17 35" stroke="url(#hx-splash-grad)" strokeWidth="3.2" strokeLinecap="round" pathLength={1} className="splash-draw [--d:0.55s]" />
      </svg>
      <p className="splash-name dot bg-gradient-to-r from-accent to-accent-2 bg-clip-text text-2xl tracking-[0.3em] text-transparent">HORIZON X</p>
    </div>
  );
}
