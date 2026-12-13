import { api, type Game, type Instance } from "../../lib/api";
import { ArtImage } from "../../components/ArtImage";
import { primaryButtonClass } from "../../components/PageHeader";
import { InstanceArt } from "./InstanceArt";
import { LaunchFeedback, loaderName, useLaunch } from "./shared";
import { useFormat } from "../../components/format";
import { useI18n } from "../../lib/i18n";

export type Featured = { kind: "game"; game: Game } | { kind: "instance"; instance: Instance; launcher: string };

/** Le jeu ou l'instance lancé le plus récemment ; à défaut le premier jeu. */
export function pickFeatured(games: Game[], instances: Instance[], launcherName: (i: Instance) => string): Featured | null {
  const all: (Featured & { last: number })[] = [
    ...games.map((game) => ({ kind: "game" as const, game, last: game.lastPlayed ?? 0 })),
    ...instances.map((instance) => ({
      kind: "instance" as const,
      instance,
      launcher: launcherName(instance),
      last: instance.lastPlayed ?? 0,
    })),
  ];
  if (all.length === 0) return null;
  return all.reduce((best, x) => (x.last > best.last ? x : best));
}

export function HeroSkeleton() {
  return <div className="glass mb-8 h-72 animate-pulse rounded-3xl" aria-hidden />;
}

export function Hero({ featured }: { featured: Featured }) {
  const { t } = useI18n();
  const { playtime: formatPlaytime, ago } = useFormat();
  const isGame = featured.kind === "game";
  const name = isGame ? featured.game.name : featured.instance.name;
  const lastPlayed = isGame ? featured.game.lastPlayed : featured.instance.lastPlayed;
  const { busy, steps, error, launch } = useLaunch(() =>
    isGame ? api.launchGame(featured.game.id, featured.game.launchUri) : api.mcLaunch(featured.instance.id),
  );

  const source = isGame ? (featured.game.store === "steam" ? "Steam" : "Epic Games") : `Minecraft · ${featured.launcher}`;
  const playtime = isGame ? formatPlaytime(featured.game.playtimeMinutes) : null;
  const meta = [
    playtime ? t("library.playtime", { time: playtime }) : lastPlayed ? null : t("library.neverPlayed"),
    lastPlayed ? t("library.lastPlayed", { when: ago(lastPlayed) }) : null,
    isGame ? null : [featured.instance.mcVersion, loaderName(featured.instance.loader)].filter(Boolean).join(" · "),
  ].filter(Boolean);

  return (
    <section aria-label={t("library.featured")} className="glass relative mb-8 h-72 overflow-hidden rounded-3xl">
      {isGame ? (
        <ArtImage
          candidates={featured.game.art.hero}
          className="absolute inset-0 size-full scale-105 object-cover blur-[2px]"
          fallback={
            <ArtImage
              candidates={featured.game.art.cover}
              className="absolute inset-0 size-full scale-125 object-cover blur-xl"
              fallback={<div className="absolute inset-0 bg-gradient-to-br from-accent/30 via-ink to-accent-2/20" />}
            />
          }
        />
      ) : (
        <InstanceArt instance={featured.instance} large />
      )}
      {/* Dégradés pour garantir la lisibilité du titre quelle que soit l'image. */}
      <div className="absolute inset-0 bg-gradient-to-r from-ink via-ink/75 to-ink/10" />
      <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/30 to-transparent" />

      <div className="relative flex h-full flex-col justify-end gap-3 p-8">
        <span className="dot text-[11px] text-accent-2">{t("library.featured")} · {source}</span>
        <h2 className="dot max-w-2xl text-4xl leading-tight text-white [text-shadow:0_2px_24px_rgb(0_0_0/0.9)] line-clamp-2">
          {name}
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
