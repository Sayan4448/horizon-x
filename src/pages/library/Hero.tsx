import { api, type Game } from "../../lib/api";
import { ArtImage } from "../../components/ArtImage";
import { primaryButtonClass } from "../../components/PageHeader";
import { LaunchFeedback, useLaunch } from "./shared";
import { useFormat } from "../../components/format";
import { useI18n } from "../../lib/i18n";

/** Le jeu lancé le plus récemment ; à défaut le premier jeu. */
export function pickFeatured(games: Game[]): Game | null {
  if (games.length === 0) return null;
  return games.reduce((best, g) => ((g.lastPlayed ?? 0) > (best.lastPlayed ?? 0) ? g : best));
}

export function HeroSkeleton() {
  return <div className="glass mb-8 h-72 animate-pulse rounded-3xl" aria-hidden />;
}

export function Hero({ game }: { game: Game }) {
  const { t } = useI18n();
  const { playtime: formatPlaytime, ago } = useFormat();
  const { busy, steps, error, launch } = useLaunch(() => api.launchGame(game.id, game.launchUri));

  const source = game.store === "steam" ? "Steam" : "Epic Games";
  const playtime = formatPlaytime(game.playtimeMinutes);
  const meta = [
    playtime ? t("library.playtime", { time: playtime }) : game.lastPlayed ? null : t("library.neverPlayed"),
    game.lastPlayed ? t("library.lastPlayed", { when: ago(game.lastPlayed) }) : null,
  ].filter(Boolean);

  return (
    <section aria-label={t("library.featured")} className="glass relative mb-8 h-72 overflow-hidden rounded-3xl">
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

      <div className="relative flex h-full flex-col justify-end gap-3 p-8">
        <span className="dot text-[11px] text-accent-2">{t("library.featured")} · {source}</span>
        <h2 className="dot max-w-2xl text-4xl leading-tight text-white [text-shadow:0_2px_24px_rgb(0_0_0/0.9)] line-clamp-2">
          {game.name}
        </h2>
        {meta.length > 0 && <p className="text-sm text-zinc-300">{meta.join(" · ")}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <button type="button" onClick={launch} disabled={busy} className={primaryButtonClass}>
            <span className="dot">{busy ? t("library.launching") : t("library.play")}</span>
          </button>
          <LaunchFeedback steps={steps} error={error} />
        </div>
      </div>
    </section>
  );
}
