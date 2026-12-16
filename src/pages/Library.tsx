import { useEffect, useMemo, useState } from "react";
import { api, type Game, type Store } from "../lib/api";
import { PageHeader, buttonClass } from "../components/PageHeader";
import { Hero, HeroSkeleton, byLastPlayed } from "./library/Hero";
import { GameGrid } from "./library/GameGrid";
import { GameDetail } from "./library/GameDetail";
import { ErrorBanner, Tabs } from "./library/shared";
import { useFormat } from "../components/format";
import { useI18n } from "../lib/i18n";
import { useCountUp } from "../lib/motion";
import { play } from "../lib/sfx";

type Tab = "all" | Store;

// Dernier scan gardé : la bibliothèque s'affiche aussitôt au démarrage, puis se rafraîchit en arrière-plan.
const CACHE_KEY = "hx.games";
function cached(): Game[] | null {
  try {
    const g = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "null");
    return Array.isArray(g) ? g : null;
  } catch {
    return null;
  }
}

export function Library() {
  const [games, setGames] = useState<Game[] | null>(cached);
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [featuredId, setFeaturedId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const { t } = useI18n();
  const { err } = useFormat();

  const scan = (manual = false) => {
    setScanning(true);
    setError(null);
    api
      .scanGames()
      .then(
        (g) => {
          setGames(g);
          try {
            localStorage.setItem(CACHE_KEY, JSON.stringify(g));
          } catch {
            /* quota : le cache est facultatif */
          }
          if (manual) play("notify");
        },
        (e) => {
          setGames([]);
          setError(t("library.loadError", { what: t("library.games"), error: err(e) }));
          play("error");
        },
      )
      .finally(() => setScanning(false));
  };

  useEffect(() => scan(), []);

  const q = query.trim().toLowerCase();
  const visibleGames = useMemo(
    () => games && games.filter((g) => (tab === "all" || g.store === tab || (tab === "local" && g.store === "roblox")) && g.name.toLowerCase().includes(q)),
    [games, tab, q],
  );
  const showcase = useMemo(() => (games ? byLastPlayed(games) : []), [games]);
  const featured = showcase.find((g) => g.id === featuredId) ?? showcase[0] ?? null;
  const detail = games?.find((g) => g.id === detailId) ?? null;

  const tabs: { id: Tab; label: string; n: number }[] = [
    { id: "all", label: t("library.tabAll"), n: games?.length ?? 0 },
    { id: "steam", label: "Steam", n: games?.filter((g) => g.store === "steam").length ?? 0 },
    { id: "epic", label: "Epic", n: games?.filter((g) => g.store === "epic").length ?? 0 },
    { id: "local", label: t("library.tabOther"), n: games?.filter((g) => g.store === "local" || g.store === "roblox").length ?? 0 },
  ];
  const total = tabs.find((x) => x.id === tab)?.n ?? 0;
  const shown = Math.round(useCountUp(visibleGames?.length ?? 0));
  const shownTotal = Math.round(useCountUp(total));

  return (
    <div className="animate-rise">
      {games === null ? <HeroSkeleton /> : featured && <Hero games={showcase} game={featured} onSelect={(g) => setFeaturedId(g.id)} onOpen={(g) => setDetailId(g.id)} />}

      <PageHeader title={t("library.title")} counter={games ? `${shown} / ${shownTotal}` : t("library.scanning")}>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("library.searchPlaceholder")}
            aria-label={t("library.searchLabel")}
            className="glass w-52 rounded-xl px-3.5 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus-visible:border-accent/60"
          />
          <Tabs
            label={t("library.source")}
            value={tab}
            onChange={setTab}
            items={tabs.map((x) => ({
              id: x.id,
              label: (
                <>
                  {x.label}
                  {games && <span className="dot text-[10px] text-zinc-500">{x.n}</span>}
                </>
              ),
            }))}
          />
          <button type="button" className={buttonClass} onClick={() => api.addCustomGame().then((added) => added && scan(true), () => {})}>
            {t("library.addGame")}
          </button>
          <button type="button" className={buttonClass} onClick={() => scan(true)} disabled={scanning}>
            {scanning ? t("library.scanBusy") : t("library.rescan")}
          </button>
        </div>
      </PageHeader>

      {error && <ErrorBanner>{error}</ErrorBanner>}

      {visibleGames?.length === 0 && (
        <p className="text-sm text-zinc-500">{games?.length === 0 ? t("library.noGames") : t("library.noMatch")}</p>
      )}
      <GameGrid games={visibleGames} onOpen={(g) => setDetailId(g.id)} />
      {detail && <GameDetail game={detail} onClose={() => setDetailId(null)} onRemoved={() => (setDetailId(null), scan(true))} />}
    </div>
  );
}
