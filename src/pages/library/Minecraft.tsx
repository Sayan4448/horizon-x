import { useState } from "react";
import { api, type Instance, type LauncherId, type LauncherInfo } from "../../lib/api";
import { buttonClass, primaryButtonClass } from "../../components/PageHeader";
import { InstanceArt } from "./InstanceArt";
import { OptimizeModal } from "./OptimizeModal";
import { LaunchFeedback, Tabs, loaderName, useLaunch } from "./shared";
import { useFormat } from "../../components/format";
import { useI18n } from "../../lib/i18n";

const smallButton =
  "glass cursor-pointer rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 transition-colors hover:bg-white/10 disabled:cursor-wait disabled:opacity-50";

export function InstanceGrid({ instances, launcherName }: { instances: Instance[] | null; launcherName?: (i: Instance) => string }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-5">
      {instances === null &&
        Array.from({ length: 3 }, (_, i) => <div key={i} className="glass h-64 animate-pulse rounded-2xl" aria-hidden />)}
      {instances?.map((inst, i) => (
        <InstanceCard key={inst.id} instance={inst} launcher={launcherName?.(inst)} delay={Math.min(i, 12) * 35} />
      ))}
    </div>
  );
}

function InstanceCard({ instance, launcher, delay }: { instance: Instance; launcher?: string; delay: number }) {
  const { t } = useI18n();
  const { ago, err } = useFormat();
  const { busy, steps, error, launch } = useLaunch(() => api.mcLaunch(instance.id));
  const [optimizing, setOptimizing] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);
  const openFolder = () => {
    setFolderError(null);
    api.mcOpenFolder(instance.id).catch((e) => setFolderError(err(e)));
  };

  return (
    <article
      aria-label={instance.name}
      className="glass shine animate-rise flex flex-col overflow-hidden rounded-2xl transition-[border-color,box-shadow] duration-300 hover:border-accent/40 hover:shadow-[0_20px_50px_-20px_var(--color-accent)]"
      style={{ animationDelay: `${delay}ms` }}
    >
      <div className="relative h-24">
        <InstanceArt instance={instance} />
        <span className="dot absolute top-3 left-3 rounded-full border border-white/15 bg-black/40 px-2.5 py-0.5 text-[10px] text-white">
          {loaderName(instance.loader)}
        </span>
        {launcher && <span className="dot absolute top-3 right-3 text-[10px] text-zinc-300">{launcher}</span>}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div>
          <h3 className="truncate text-sm font-medium text-white" title={instance.name}>
            {instance.name}
          </h3>
          <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
            <dt className="text-zinc-500">{t("minecraft.version")}</dt>
            <dd className="text-zinc-300">{instance.mcVersion ?? t("minecraft.unknownVersion")}</dd>
            <dt className="text-zinc-500">{t("minecraft.loader")}</dt>
            <dd className="truncate text-zinc-300">{instance.loader ?? "Vanilla"}</dd>
            <dt className="text-zinc-500">{t("minecraft.mods")}</dt>
            <dd className="text-zinc-300">{instance.modsCount}</dd>
            <dt className="text-zinc-500">{t("minecraft.played")}</dt>
            <dd className="text-zinc-300">{instance.lastPlayed ? ago(instance.lastPlayed) : t("minecraft.never")}</dd>
          </dl>
        </div>
        <div className="mt-auto flex flex-wrap gap-2">
          <button type="button" onClick={launch} disabled={busy} className={`${primaryButtonClass} px-3! py-1.5! text-xs!`}>
            <span className="dot">{busy ? t("library.launching") : t("library.play")}</span>
          </button>
          <button type="button" onClick={openFolder} className={smallButton}>
            {t("minecraft.folder")}
          </button>
          <button type="button" onClick={() => setOptimizing(true)} className={smallButton}>
            {t("minecraft.optimize")}
          </button>
        </div>
        <LaunchFeedback steps={steps} error={error ?? folderError} />
      </div>
      {optimizing && <OptimizeModal instance={instance} onClose={() => setOptimizing(false)} />}
    </article>
  );
}

export function MinecraftPanel({
  launchers,
  instances,
  filtered,
  onReload,
}: {
  launchers: LauncherInfo[] | null;
  /** Toutes les instances (comptes par launcher). */
  instances: Instance[] | null;
  /** Instances après recherche. */
  filtered: Instance[] | null;
  onReload: () => void;
}) {
  const [picked, setPicked] = useState<LauncherId | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const { t } = useI18n();
  const { err } = useFormat();

  if (launchers === null) return <div className="glass h-10 w-full max-w-xl animate-pulse rounded-xl" aria-hidden />;
  if (launchers.length === 0) return <p className="text-sm text-zinc-500">{t("minecraft.noLaunchers")}</p>;

  const count = (id: LauncherId) => instances?.filter((i) => i.launcher === id).length ?? 0;
  // Par défaut : le premier launcher installé qui a des instances.
  const current =
    launchers.find((l) => l.id === picked) ??
    launchers.find((l) => l.installed && count(l.id) > 0) ??
    launchers.find((l) => l.installed) ??
    launchers[0];
  const shown = filtered?.filter((i) => i.launcher === current.id) ?? null;

  const openLauncher = () => {
    setOpenError(null);
    api.mcOpenLauncher(current.id).catch((e) => setOpenError(err(e)));
  };
  // La création se fait dans le launcher : on recharge la liste quand l'utilisateur revient sur Horizon X.
  const createInLauncher = () => {
    openLauncher();
    window.addEventListener("focus", onReload, { once: true });
  };

  return (
    <div>
      <Tabs
        label={t("library.mcLaunchers")}
        value={current.id}
        onChange={(id) => setPicked(id)}
        items={launchers.map((l) => ({
          id: l.id,
          disabled: !l.installed,
          title: l.installed ? undefined : t("minecraft.notInstalledNamed", { name: l.name }),
          label: (
            <>
              {l.name}
              <span className="dot text-[10px] text-zinc-500">{count(l.id)}</span>
            </>
          ),
        }))}
      />

      <div className="mt-5 mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="dot text-lg text-white">{current.name}</h2>
          <p className="text-xs text-zinc-500">
            {current.installed ? (current.dataDir ?? t("minecraft.unknownFolder")) : t("minecraft.notInstalled")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={primaryButtonClass}
            onClick={createInLauncher}
            disabled={!current.installed}
            title={t("minecraft.createHint", { name: current.name })}
          >
            {t("minecraft.create")}
          </button>
          <button type="button" className={buttonClass} onClick={openLauncher} disabled={!current.installed}>
            {t("minecraft.open", { name: current.name })}
          </button>
        </div>
      </div>
      {openError && <p role="alert" className="mb-4 text-xs text-red-300">{openError}</p>}

      {shown?.length === 0 ? (
        <p className="text-sm text-zinc-500">
          {count(current.id) === 0 ? t("minecraft.noInstances", { name: current.name }) : t("minecraft.noMatch")}
        </p>
      ) : (
        <InstanceGrid instances={shown} />
      )}
    </div>
  );
}
