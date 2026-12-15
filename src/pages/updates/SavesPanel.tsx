import { useEffect, useState } from "react";
import { updatesApi, type SavesScan } from "../../lib/updatesApi";
import { buttonClass } from "../../components/PageHeader";
import { useFormat } from "../../components/format";
import { useI18n } from "../../lib/i18n";
import { play } from "../../lib/sfx";

const DEST_KEY = "hx.saves.dest";
type ExportState = { state: "running" } | { state: "done"; archive: string } | { state: "error"; message: string };

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** Sauvegardes de jeux détectées, exportées en .zip sans jamais toucher aux originaux. */
export function SavesPanel() {
  const [scan, setScan] = useState<SavesScan | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dest, setDest] = useState<string | null>(() => localStorage.getItem(DEST_KEY));
  const [exports, setExports] = useState<Record<string, ExportState>>({});
  const { t } = useI18n();
  const { err, bytes } = useFormat();

  const refresh = () => {
    setLoading(true);
    setError(null);
    updatesApi
      .scanSaves()
      .then(setScan)
      .catch((e) => setError(err(e)))
      .finally(() => setLoading(false));
  };
  useEffect(refresh, []);

  const target = dest ?? scan?.defaultDest ?? "";
  const withSaves = scan?.games.filter((g) => g.dirs.length > 0) ?? [];
  const without = (scan?.games.length ?? 0) - withSaves.length;
  const open = (path: string) => updatesApi.openFolder(path).catch((e) => setError(err(e)));

  const choose = async () => {
    try {
      const picked = await updatesApi.pickFolder();
      if (picked) {
        localStorage.setItem(DEST_KEY, picked);
        setDest(picked);
      }
    } catch (e) {
      setError(err(e));
    }
  };

  const exportDir = async (path: string, gameName: string) => {
    setExports((x) => ({ ...x, [path]: { state: "running" } }));
    try {
      const archive = await updatesApi.exportSave(path, gameName, target);
      setExports((x) => ({ ...x, [path]: { state: "done", archive } }));
      play("success");
    } catch (e) {
      setExports((x) => ({ ...x, [path]: { state: "error", message: err(e) } }));
      play("error");
    }
  };

  return (
    <section className="glass rounded-3xl p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="dot text-[11px] text-accent-2">{t("updates.saves.title")}</div>
          <p className="mt-1 text-xs text-zinc-400">{t("updates.saves.description")}</p>
        </div>
        <button type="button" className={buttonClass} onClick={refresh} disabled={loading}>
          {loading ? t("updates.saves.scanning") : t("updates.refresh")}
        </button>
      </div>

      {scan && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl bg-white/5 px-4 py-3 text-xs">
          <span className="text-zinc-500">{t("updates.saves.destination")}</span>
          <span className="min-w-0 flex-1 truncate font-mono text-zinc-200" title={target}>
            {target}
          </span>
          <button type="button" className={buttonClass} onClick={choose}>
            {t("updates.saves.change")}
          </button>
          {dest && (
            <button
              type="button"
              className={buttonClass}
              onClick={() => {
                localStorage.removeItem(DEST_KEY);
                setDest(null);
              }}
            >
              {t("updates.saves.resetDest")}
            </button>
          )}
        </div>
      )}

      {error && <p className="mt-4 rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>}
      {!scan && loading && <p className="mt-6 text-sm text-zinc-400">{t("updates.saves.scanning")}</p>}

      {scan && withSaves.length === 0 && !loading && (
        <p className="mt-6 text-center text-sm text-zinc-400">
          {scan.games.length ? t("updates.saves.noneFound", { n: scan.games.length }) : t("updates.saves.noGames")}
        </p>
      )}

      <ul className="mt-4 space-y-3">
        {withSaves.map((g) => (
          <li key={g.gameId} className="rounded-2xl border border-white/5 bg-white/[0.02] p-4">
            <div className="flex items-baseline gap-2">
              <span className="text-sm text-zinc-100">{g.name}</span>
              <span className="dot text-[10px] text-zinc-500">{g.store}</span>
            </div>
            <ul className="mt-2 space-y-2">
              {g.dirs.map((d) => {
                const ex = exports[d.path];
                return (
                  <li key={d.path} className="flex flex-wrap items-center gap-3">
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-zinc-400" title={d.path}>
                      {d.path}
                    </span>
                    <span className="text-xs whitespace-nowrap text-zinc-300">{bytes(d.sizeBytes)}</span>
                    <button type="button" className={buttonClass} onClick={() => open(d.path)}>
                      {t("updates.saves.openFolder")}
                    </button>
                    <button
                      type="button"
                      className={buttonClass}
                      onClick={() => exportDir(d.path, g.name)}
                      disabled={ex?.state === "running" || !target}
                    >
                      {ex?.state === "running" ? t("updates.saves.exporting") : t("updates.saves.export")}
                    </button>
                    {ex?.state === "done" && (
                      <p className="w-full text-xs text-emerald-300">
                        ✓ {t("updates.saves.exported", { file: fileName(ex.archive) })}{" "}
                        <button type="button" className="cursor-pointer text-accent-2 underline-offset-2 hover:underline" onClick={() => open(target)}>
                          {t("updates.saves.showArchive")}
                        </button>
                      </p>
                    )}
                    {ex?.state === "error" && <p className="w-full text-xs text-red-300">✕ {ex.message}</p>}
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>

      {scan && withSaves.length > 0 && without > 0 && (
        <p className="mt-4 text-xs text-zinc-500">{t("updates.saves.withoutCount", { n: without })}</p>
      )}
      {scan && <p className="mt-2 text-xs text-zinc-500">{t("updates.saves.safety")}</p>}
    </section>
  );
}
