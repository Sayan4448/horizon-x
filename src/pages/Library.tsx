import { useEffect, useMemo, useState } from "react";
import { api, type Game, type Instance, type LauncherInfo } from "../lib/api";
import { PageHeader, buttonClass } from "../components/PageHeader";
import { Hero, HeroSkeleton, pickFeatured } from "./library/Hero";
import { GameGrid } from "./library/GameGrid";
import { InstanceGrid, MinecraftPanel } from "./library/Minecraft";
import { ErrorBanner, Tabs } from "./library/shared";
import { useFormat } from "../components/format";
import { useI18n } from "../lib/i18n";

type Tab = "all" | "steam" | "epic" | "minecraft";

export function Library() {
  const [games, setGames] = useState<Game[] | null>(null);
  const [instances, setInstances] = useState<Instance[] | null>(null);
  const [launchers, setLaunchers] = useState<LauncherInfo[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [scanning, setScanning] = useState(false);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const { t } = useI18n();
  const { err } = useFormat();

  const fail = (what: string) => (e: unknown) => setErrors((list) => [...list, t("library.loadError", { what, error: err(e) })]);

  const loadMinecraft = () =>
    Promise.all([
      api.mcLaunchers().then(setLaunchers, (e) => {
        setLaunchers([]);
        fail(t("library.mcLaunchers"))(e);
      }),
      api.mcInstances().then(setInstances, (e) => {
        setInstances([]);
        fail(t("library.mcInstances"))(e);
      }),
    ]);

  const scan = () => {
    setScanning(true);
    setErrors([]);
    Promise.all([
      api.scanGames().then(setGames, (e) => {
        setGames([]);
        fail(t("library.games"))(e);
      }),
      loadMinecraft(),
    ]).finally(() => setScanning(false));
  };

  useEffect(scan, []);

  const q = query.trim().toLowerCase();
  const visibleGames = useMemo(
    () => games && games.filter((g) => (tab === "all" || g.store === tab) && g.name.toLowerCase().includes(q)),
    [games, tab, q],
  );
  const visibleInstances = useMemo(
    () =>
      instances &&
      instances.filter((i) => [i.name, i.mcVersion, i.loader].some((s) => s?.toLowerCase().includes(q))),
    [instances, q],
  );

  const launcherName = (i: Instance) => launchers?.find((l) => l.id === i.launcher)?.name ?? i.launcher;
  const loaded = games !== null && instances !== null && launchers !== null;
  const featured = loaded ? pickFeatured(games, instances, launcherName) : null;

  const count = (n: number | undefined) => n ?? 0;
  const tabs: { id: Tab; label: string; n: number }[] = [
    { id: "all", label: t("library.tabAll"), n: count(games?.length) + count(instances?.length) },
    { id: "steam", label: "Steam", n: count(games?.filter((g) => g.store === "steam").length) },
    { id: "epic", label: "Epic", n: count(games?.filter((g) => g.store === "epic").length) },
    { id: "minecraft", label: "Minecraft", n: count(instances?.length) },
  ];

  const isMc = tab === "minecraft";
  const shown = isMc ? visibleInstances?.length : count(visibleGames?.length) + (tab === "all" ? count(visibleInstances?.length) : 0);
  const total = tabs.find((t) => t.id === tab)?.n;

  return (
    <div className="animate-rise">
      {!loaded ? <HeroSkeleton /> : featured && <Hero featured={featured} />}

      <PageHeader title={t("library.title")} counter={loaded ? `${shown ?? 0} / ${total}` : t("library.scanning")}>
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
            items={tabs.map((t) => ({
              id: t.id,
              label: (
                <>
                  {t.label}
                  {loaded && <span className="dot text-[10px] text-zinc-500">{t.n}</span>}
                </>
              ),
            }))}
          />
          <button type="button" className={buttonClass} onClick={scan} disabled={scanning}>
            {scanning ? t("library.scanBusy") : t("library.rescan")}
          </button>
        </div>
      </PageHeader>

      {errors.map((e) => (
        <ErrorBanner key={e}>{e}</ErrorBanner>
      ))}

      {isMc ? (
        <MinecraftPanel
          launchers={launchers}
          instances={instances}
          filtered={visibleInstances}
          onReload={() => {
            setInstances(null);
            loadMinecraft();
          }}
        />
      ) : (
        <>
          {visibleGames?.length === 0 && (
            <p className="text-sm text-zinc-500">
              {games?.length === 0 ? t("library.noGames") : t("library.noMatch")}
            </p>
          )}
          <GameGrid games={visibleGames} />
          {tab === "all" && visibleInstances && visibleInstances.length > 0 && (
            <section className="mt-10" aria-label={t("library.mcInstances")}>
              <h2 className="dot mb-4 text-lg text-white">Minecraft</h2>
              <InstanceGrid instances={visibleInstances} launcherName={launcherName} />
            </section>
          )}
        </>
      )}
    </div>
  );
}
