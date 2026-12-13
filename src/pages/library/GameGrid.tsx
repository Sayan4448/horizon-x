import { api, type Game } from "../../lib/api";
import { ArtImage } from "../../components/ArtImage";
import { LaunchFeedback, useLaunch } from "./shared";
import { useI18n } from "../../lib/i18n";

export function GameGrid({ games }: { games: Game[] | null }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-5">
      {games === null &&
        Array.from({ length: 8 }, (_, i) => <div key={i} className="glass aspect-[2/3] animate-pulse rounded-2xl" aria-hidden />)}
      {games?.map((g, i) => <GameCard key={g.id} game={g} delay={Math.min(i, 12) * 35} />)}
    </div>
  );
}

function GameCard({ game, delay }: { game: Game; delay: number }) {
  const { t } = useI18n();
  const { busy, steps, error, launch } = useLaunch(() => api.launchGame(game.id, game.launchUri));

  return (
    <div className="group animate-rise" style={{ animationDelay: `${delay}ms` }}>
      <button
        type="button"
        onClick={launch}
        disabled={busy}
        aria-label={t("library.playGame", { name: game.name })}
        className="glass shine relative block aspect-[2/3] w-full cursor-pointer overflow-hidden rounded-2xl transition-[transform,box-shadow,border-color] duration-300 ease-[var(--ease-out-expo)] group-hover:-translate-y-1.5 group-hover:border-accent/50 group-hover:shadow-[0_20px_50px_-15px_var(--color-accent)] focus-visible:-translate-y-1.5 disabled:cursor-wait"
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
        <span className="absolute inset-x-0 bottom-0 flex translate-y-2 items-center justify-center bg-gradient-to-t from-black/90 to-transparent pt-10 pb-4 opacity-0 transition-all duration-300 group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:translate-y-0 group-focus-within:opacity-100">
          <span className="dot rounded-full border border-accent/60 bg-accent/80 px-4 py-1.5 text-xs text-white shadow-[0_0_24px_-4px_var(--color-accent)]">
            {busy ? t("library.launching") : t("library.play")}
          </span>
        </span>
      </button>
      <div className="mt-2.5 flex items-center justify-between gap-2 px-0.5">
        <span className="truncate text-sm text-zinc-200" title={game.name}>
          {game.name}
        </span>
        <span className="dot shrink-0 text-[10px] text-zinc-500">{game.store}</span>
      </div>
      <div className="mt-1">
        <LaunchFeedback steps={steps} error={error} />
      </div>
    </div>
  );
}
