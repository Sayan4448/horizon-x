import { useEffect, useState, type KeyboardEvent } from "react";
import { STORE_LABEL, api, type Game } from "../../lib/api";
import { ArtImage } from "../../components/ArtImage";
import { primaryButtonClass } from "../../components/PageHeader";
import { LaunchFeedback, useLaunch } from "./shared";
import { useFormat } from "../../components/format";
import { useI18n } from "../../lib/i18n";
import { reducedMotion } from "../../lib/motion";
import { play } from "../../lib/sfx";

const AUTO_MS = 5000; // doit rester égal à --animate-hero-progress (index.css)
const MAX_DOTS = 15; // au-delà, un compteur remplace les pastilles

/** Ordre de la vitrine : dernier joué d'abord, jamais lancés à la fin. */
export function byLastPlayed(games: Game[]): Game[] {
  return [...games].sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0));
}

export function HeroSkeleton() {
  return <div className="glass mb-8 h-80 animate-pulse rounded-3xl" aria-hidden />;
}

/**
 * Vitrine de tous les jeux : carrousel plein-largeur à défilement automatique (pause au survol,
 * au focus ou au bouton ; coupé en animations réduites), flèches, pastilles et ←/→.
 * Quand le jeu change, l'ancien calque rétrécit et s'estompe sous le nouveau, qui s'agrandit depuis un flou.
 */
export function Hero({ games, game, onSelect, onOpen }: { games: Game[]; game: Game; onSelect: (g: Game) => void; onOpen: (g: Game) => void }) {
  const { t } = useI18n();
  const [layers, setLayers] = useState([{ game, key: 0 }]);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [hidden, setHidden] = useState(document.hidden);
  useEffect(() => {
    const on = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);

  const index = Math.max(0, games.findIndex((g) => g.id === game.id));
  const go = (step: number) => onSelect(games[(index + step + games.length) % games.length]);
  const canAuto = games.length > 1 && !reducedMotion();
  const rotating = canAuto && !stopped && !hover && !focus && !hidden;

  useEffect(() => {
    setLayers((ls) => {
      const top = ls[ls.length - 1];
      if (top.game.id === game.id) return ls;
      // Sans animation, aucun animationend ne retirerait l'ancien calque.
      return reducedMotion() ? [{ game, key: top.key + 1 }] : [top, { game, key: top.key + 1 }];
    });
  }, [game]);

  // Chaque changement (auto, flèche, survol d'un poster) relance le compte à rebours.
  useEffect(() => {
    if (!rotating) return;
    const id = window.setTimeout(() => go(1), AUTO_MS);
    return () => clearTimeout(id);
  }, [rotating, game.id, games]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (games.length < 2 || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    e.preventDefault();
    go(e.key === "ArrowLeft" ? -1 : 1);
    play("switch");
  };

  const arrow = "grid size-8 cursor-pointer place-items-center rounded-full text-zinc-300 hover:bg-white/10 hover:text-white";

  return (
    <section
      aria-roledescription="carousel"
      aria-label={t("library.featured")}
      onKeyDown={onKeyDown}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setFocus(false)}
      className="glass relative mb-8 h-80 overflow-hidden rounded-3xl"
    >
      {/* Annonce polie du jeu affiché ; muette pendant le défilement automatique. */}
      <p className="sr-only" aria-live={rotating ? "off" : "polite"} aria-atomic>
        {game.name}, {t("library.slide", { n: index + 1, total: games.length })}
      </p>
      {layers.map((l, i) => (
        <HeroLayer
          key={l.key}
          game={l.game}
          label={t("library.slide", { n: games.findIndex((g) => g.id === l.game.id) + 1, total: games.length })}
          state={layers.length === 1 ? "still" : i === layers.length - 1 ? "in" : "out"}
          onOpen={onOpen}
          onGone={() => setLayers((ls) => ls.filter((x) => x.key !== l.key))}
        />
      ))}

      <Stats games={games} />

      {canAuto && (
        <div aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 bg-white/5">
          <div
            key={game.id}
            className="h-full origin-left animate-hero-progress bg-gradient-to-r from-accent to-accent-2"
            style={{ animationPlayState: rotating ? "running" : "paused" }}
          />
        </div>
      )}

      {games.length > 1 && (
        <div className="glass absolute right-5 bottom-5 flex items-center gap-1 rounded-full p-1">
          {canAuto && (
            <button
              type="button"
              onClick={() => setStopped((s) => !s)}
              aria-label={stopped ? t("library.resume") : t("library.pause")}
              className={`${arrow} text-[11px]`}
            >
              {stopped ? "▶" : "❚❚"}
            </button>
          )}
          <button type="button" onClick={() => go(-1)} aria-label={t("library.prev")} data-sfx="switch" className={arrow}>
            ‹
          </button>
          {games.length <= MAX_DOTS ? (
            <div className="flex items-center gap-1 px-1">
              {games.map((g, i) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => onSelect(g)}
                  aria-label={g.name}
                  aria-current={i === index || undefined}
                  data-sfx="switch"
                  className="grid h-5 cursor-pointer place-items-center px-0.5"
                >
                  <span
                    className={`block h-1.5 rounded-full transition-all duration-500 ${
                      i === index ? "w-5 bg-gradient-to-r from-accent to-accent-2" : "w-1.5 bg-white/30 hover:bg-white/60"
                    }`}
                  />
                </button>
              ))}
            </div>
          ) : (
            <span className="dot px-2 text-[11px] text-zinc-300">
              {index + 1} / {games.length}
            </span>
          )}
          <button type="button" onClick={() => go(1)} aria-label={t("library.next")} data-sfx="switch" className={arrow}>
            ›
          </button>
        </div>
      )}
    </section>
  );
}

/** Temps de jeu total, nombre de jeux, jeu le plus joué. */
function Stats({ games }: { games: Game[] }) {
  const { t } = useI18n();
  const { playtime } = useFormat();
  const total = games.reduce((s, g) => s + (g.playtimeMinutes ?? 0), 0);
  const top = games.reduce<Game | null>((b, g) => ((g.playtimeMinutes ?? 0) > (b?.playtimeMinutes ?? 0) ? g : b), null);
  const items = [
    [t("library.statTotal"), playtime(total) || "—"],
    [t("library.statGames"), String(games.length)],
    [t("library.statTop"), top?.name ?? "—"],
  ];
  return (
    <dl aria-label={t("library.stats")} className="glass absolute top-5 right-5 flex max-w-[55%] divide-x divide-white/10 rounded-2xl py-2">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0 px-4">
          <dt className="text-[10px] tracking-wide text-zinc-400 uppercase">{k}</dt>
          <dd className="dot truncate text-sm text-white">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function HeroLayer({ game, label, state, onGone, onOpen }: { game: Game; label: string; state: "still" | "in" | "out"; onGone: () => void; onOpen: (g: Game) => void }) {
  const { t } = useI18n();
  const { playtime: formatPlaytime, ago } = useFormat();
  const { busy, steps, error, launch } = useLaunch(() => api.launchGame(game.id, game.launchUri));

  const source = STORE_LABEL[game.store];
  const playtime = formatPlaytime(game.playtimeMinutes);
  const meta = [
    playtime ? t("library.playtime", { time: playtime }) : game.lastPlayed ? null : t("library.neverPlayed"),
    game.lastPlayed ? t("library.lastPlayed", { when: ago(game.lastPlayed) }) : null,
  ].filter(Boolean);

  return (
    <div
      role="group"
      aria-roledescription="slide"
      aria-label={`${game.name}, ${label}`}
      className={`absolute inset-0 ${state === "out" ? "pointer-events-none" : ""}`}
      inert={state === "out"}
      aria-hidden={state === "out" || undefined}
    >
      <div
        className={`absolute inset-0 ${state === "in" ? "animate-hero-in" : state === "out" ? "animate-hero-out" : ""}`}
        onAnimationEnd={(e) => state === "out" && e.target === e.currentTarget && onGone()}
      >
        <ArtImage
          candidates={game.art.hero}
          className="absolute inset-0 size-full scale-105 object-cover blur-[2px]"
          fallback={
            <ArtImage
              candidates={game.art.cover}
              className="absolute inset-0 size-full scale-125 object-cover blur-xl"
              fallback={<div className="absolute inset-0 bg-gradient-to-br from-accent/30 via-ink to-accent-2/20" />}
            />
          }
        />
        {/* Dégradés pour garantir la lisibilité du titre quelle que soit l'image. */}
        <div className="absolute inset-0 bg-gradient-to-r from-ink via-ink/75 to-ink/10" />
        <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/30 to-transparent" />
      </div>

      <div
        className={`relative flex h-full flex-col justify-end gap-3 p-8 transition-opacity duration-200 ${
          state === "in" ? "animate-slide-in" : state === "out" ? "opacity-0" : ""
        }`}
      >
        <span className="dot text-[11px] text-accent-2">{t("library.featured")} · {source}</span>
        <div className="flex items-center gap-4">
          {game.art.logo.length > 0 && (
            <ArtImage
              candidates={game.art.logo}
              className="size-14 shrink-0 rounded-2xl border border-white/15 bg-black/30 object-contain p-1.5 backdrop-blur-md"
            />
          )}
          <h2 className="dot max-w-2xl text-4xl leading-tight text-white [text-shadow:0_2px_24px_rgb(0_0_0/0.9)] line-clamp-2">
            <button type="button" onClick={() => onOpen(game)} aria-label={t("detail.open", { name: game.name })} className="cursor-pointer text-left uppercase hover:text-accent-2">
              {game.name}
            </button>
          </h2>
        </div>
        {meta.length > 0 && <p className="text-sm text-zinc-300">{meta.join(" · ")}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <button type="button" onClick={launch} disabled={busy} data-sfx="launch" className={primaryButtonClass}>
            <span className="dot">{busy ? t("library.launching") : t("library.play")}</span>
          </button>
          <LaunchFeedback steps={steps} error={error} />
        </div>
      </div>
    </div>
  );
}
