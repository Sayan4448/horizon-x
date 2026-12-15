import { useRef, useState, type PointerEvent } from "react";
import { api, type Game } from "../../lib/api";
import { ArtImage } from "../../components/ArtImage";
import { LaunchFeedback, useLaunch } from "./shared";
import { TuneModal } from "./TuneModal";
import { useI18n } from "../../lib/i18n";
import { reducedMotion, useFlip } from "../../lib/motion";

/** Délai de survol avant de mettre un poster à la une (évite de tout faire défiler en traversant la grille). */
const FEATURE_DWELL = 280;

export function GameGrid({ games, onFeature, onOpen }: { games: Game[] | null; onFeature: (g: Game) => void; onOpen: (g: Game) => void }) {
  // Filtre ou recherche : les posters restants glissent vers leur nouvelle place.
  const ref = useFlip<HTMLDivElement>(games);
  return (
    <div ref={ref} className="relative grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-5">
      {games === null &&
        Array.from({ length: 8 }, (_, i) => <div key={i} className="glass aspect-[2/3] animate-pulse rounded-2xl" aria-hidden />)}
      {games?.map((g, i) => <GameCard key={g.id} game={g} delay={Math.min(i, 12) * 35} onFeature={onFeature} onOpen={onOpen} />)}
    </div>
  );
}

function GameCard({ game, delay, onFeature, onOpen }: { game: Game; delay: number; onFeature: (g: Game) => void; onOpen: (g: Game) => void }) {
  const { t } = useI18n();
  const { busy, steps, error, launch } = useLaunch(() => api.launchGame(game.id, game.launchUri));
  const dwell = useRef<number | undefined>(undefined);
  const [tuning, setTuning] = useState(false);

  /** Inclinaison et reflet qui suivent le pointeur (variables CSS lues par l'utilitaire tilt). */
  const tilt = (e: PointerEvent<HTMLButtonElement>) => {
    if (reducedMotion()) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    const s = e.currentTarget.style;
    s.setProperty("--ry", `${(x - 0.5) * 10}deg`);
    s.setProperty("--rx", `${(0.5 - y) * 8}deg`);
    s.setProperty("--mx", `${x * 100}%`);
    s.setProperty("--my", `${y * 100}%`);
  };
  const enter = () => {
    clearTimeout(dwell.current);
    dwell.current = window.setTimeout(() => onFeature(game), FEATURE_DWELL);
  };
  const leave = (e: PointerEvent<HTMLButtonElement>) => {
    clearTimeout(dwell.current);
    for (const v of ["--rx", "--ry"]) e.currentTarget.style.removeProperty(v);
  };

  return (
    <div data-flip={game.id} className="group animate-rise" style={{ animationDelay: `${delay}ms` }}>
      <div className="relative">
      <button
        type="button"
        onClick={() => onOpen(game)}
        onPointerEnter={enter}
        onPointerMove={tilt}
        onPointerLeave={leave}
        onFocus={() => onFeature(game)}
        data-sfx="switch"
        aria-label={t("detail.open", { name: game.name })}
        className="glass shine tilt relative block aspect-[2/3] w-full cursor-pointer overflow-hidden rounded-2xl group-hover:border-accent/50 group-hover:shadow-[0_20px_50px_-15px_var(--color-accent)] group-hover:[--lift:-6px] focus-visible:[--lift:-6px]"
      >
        <ArtImage
          candidates={game.art.cover}
          className="absolute inset-0 size-full object-cover transition-transform duration-500 ease-[var(--ease-out-expo)] group-hover:scale-105"
          fallback={
            <div className="absolute inset-0 overflow-hidden">
              <ArtImage candidates={game.art.hero} className="absolute inset-0 size-full scale-125 object-cover blur-md" />
              <div className="absolute inset-0 grid place-items-center bg-gradient-to-br from-accent/30 to-accent-2/10 p-4 text-center">
                <span className="dot text-base leading-snug text-white">{game.name}</span>
              </div>
            </div>
          }
        />
      </button>
      <button
        type="button"
        onClick={launch}
        disabled={busy}
        data-sfx="launch"
        aria-label={t("library.playGame", { name: game.name })}
        className="absolute inset-x-0 bottom-0 z-10 flex translate-y-2 cursor-pointer items-center justify-center rounded-b-2xl bg-gradient-to-t from-black/90 to-transparent pt-10 pb-4 opacity-0 transition-all duration-300 group-hover:translate-y-0 group-hover:opacity-100 focus-visible:translate-y-0 focus-visible:opacity-100 disabled:cursor-wait disabled:opacity-100"
      >
        <span className="dot rounded-full border border-accent/60 bg-accent/80 px-4 py-1.5 text-xs text-white shadow-[0_0_24px_-4px_var(--color-accent)]">
          {busy ? t("library.launching") : t("library.play")}
        </span>
      </button>
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-2 px-0.5">
        <span className="truncate text-sm text-zinc-200" title={game.name}>
          {game.name}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setTuning(true)}
            title={t("tune.optimizeGame", { name: game.name })}
            className="dot cursor-pointer rounded-md border border-white/10 px-1.5 py-0.5 text-[10px] text-zinc-400 transition-colors hover:border-accent/50 hover:text-white"
          >
            {t("tune.optimize")}
          </button>
          <span className="dot text-[10px] text-zinc-500">{game.store}</span>
        </span>
      </div>
      {tuning && <TuneModal game={game} onClose={() => setTuning(false)} />}
      <div className="mt-1">
        <LaunchFeedback steps={steps} error={error} />
      </div>
    </div>
  );
}
