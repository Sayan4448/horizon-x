import { useEffect, useState } from "react";
import { updatesApi, type UpgradeList } from "../../lib/updatesApi";
import { buttonClass, primaryButtonClass } from "../../components/PageHeader";
import { useFormat } from "../../components/format";
import { useI18n } from "../../lib/i18n";
import { play } from "../../lib/sfx";

type RowState = { state: "pending" | "running" | "done" | "error"; message?: string };

/** Logiciels ayant une mise à jour winget ; installation une à une avec résultat par ligne. */
export function SoftwarePanel() {
  const [list, setList] = useState<UpgradeList | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const { t } = useI18n();
  const { err } = useFormat();

  const refresh = () => {
    setLoading(true);
    setError(null);
    updatesApi
      .list()
      .then((l) => {
        setList(l);
        setRows({});
        setSelected(new Set());
      })
      .catch((e) => setError(err(e)))
      .finally(() => setLoading(false));
  };
  useEffect(refresh, []);

  const packages = list?.packages ?? [];
  const running = progress !== null;
  const setRow = (id: string, row: RowState) => setRows((r) => ({ ...r, [id]: row }));

  const upgrade = async (ids: string[]) => {
    if (!ids.length) return;
    setRows((r) => ({ ...r, ...Object.fromEntries(ids.map((id) => [id, { state: "pending" } as RowState])) }));
    let failed = 0;
    for (const [i, id] of ids.entries()) {
      setProgress({ done: i, total: ids.length });
      setRow(id, { state: "running" });
      try {
        await updatesApi.upgrade(id);
        setRow(id, { state: "done" });
      } catch (e) {
        failed++;
        setRow(id, { state: "error", message: err(e) });
      }
    }
    setProgress(null);
    setSelected(new Set());
    play(failed ? "error" : "success");
  };

  const allChecked = packages.length > 0 && packages.every((p) => selected.has(p.id));
  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <section className="glass rounded-3xl p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="dot text-[11px] text-accent-2">{t("updates.software.title")}</div>
          <p className="mt-1 text-xs text-zinc-400">{t("updates.software.description")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass} onClick={refresh} disabled={loading || running}>
            {loading ? t("updates.software.searching") : t("updates.refresh")}
          </button>
          {list?.winget && packages.length > 0 && (
            <>
              <button
                type="button"
                className={buttonClass}
                onClick={() => upgrade(packages.filter((p) => selected.has(p.id)).map((p) => p.id))}
                disabled={running || loading || selected.size === 0}
              >
                {t("updates.software.updateSelection", { n: selected.size })}
              </button>
              <button
                type="button"
                className={primaryButtonClass}
                onClick={() => upgrade(packages.filter((p) => rows[p.id]?.state !== "done").map((p) => p.id))}
                disabled={running || loading}
              >
                {t("updates.software.updateAll")}
              </button>
            </>
          )}
        </div>
      </div>

      {list?.winget && packages.length > 0 && (
        <p className="mt-3 rounded-xl border border-amber-400/20 bg-amber-400/5 px-3 py-2 text-xs text-amber-200/90">
          {t("updates.software.uacNotice")}
        </p>
      )}

      {progress && (
        <div className="mt-4" role="status">
          <div className="flex justify-between text-xs text-zinc-300">
            <span>{t("updates.software.progress", { done: progress.done, total: progress.total })}</span>
            <span className="text-zinc-500">{t("updates.software.waitHint")}</span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/5">
            <div
              className="h-full rounded-full bg-accent shadow-[0_0_12px_var(--color-accent)] transition-[width] duration-500"
              style={{ width: `${(progress.done / progress.total) * 100}%` }}
            />
          </div>
        </div>
      )}

      {error && <p className="mt-4 rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>}

      {!list && loading && <p className="mt-6 text-sm text-zinc-400">{t("updates.software.searchingLong")}</p>}

      {list && !list.winget && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-white/5 px-5 py-4">
          <p className="text-sm text-zinc-300">{t("updates.software.noWinget")}</p>
          <button type="button" className={buttonClass} onClick={() => updatesApi.openStore().catch((e) => setError(err(e)))}>
            {t("updates.software.getAppInstaller")}
          </button>
        </div>
      )}

      {list?.winget && packages.length === 0 && !loading && (
        <p className="mt-6 text-center text-sm text-zinc-400">{t("updates.software.upToDate")}</p>
      )}

      {list?.winget && packages.length > 0 && (
        <div className="mt-4 overflow-hidden rounded-2xl border border-white/5">
          <table className="w-full text-left text-sm">
            <thead className="bg-white/[0.03] text-[11px] text-zinc-500">
              <tr>
                <th className="w-10 px-3 py-2">
                  <input
                    type="checkbox"
                    className="size-4 cursor-pointer accent-[var(--color-accent)]"
                    aria-label={t("updates.software.selectAll")}
                    checked={allChecked}
                    disabled={running}
                    onChange={() => setSelected(allChecked ? new Set() : new Set(packages.map((p) => p.id)))}
                  />
                </th>
                <th className="px-3 py-2 font-normal">{t("updates.software.colName")}</th>
                <th className="px-3 py-2 font-normal">{t("updates.software.colVersion")}</th>
                <th className="px-3 py-2 font-normal">{t("updates.software.colSource")}</th>
                <th className="px-3 py-2 font-normal">{t("updates.software.colStatus")}</th>
              </tr>
            </thead>
            <tbody>
              {packages.map((p) => {
                const row = rows[p.id];
                return (
                  <tr key={p.id} className="border-t border-white/5 transition-colors hover:bg-white/[0.03]">
                    <td className="px-3 py-2.5">
                      <input
                        type="checkbox"
                        className="size-4 cursor-pointer accent-[var(--color-accent)]"
                        aria-label={p.name}
                        checked={selected.has(p.id)}
                        disabled={running || row?.state === "done"}
                        onChange={() => toggle(p.id)}
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="text-zinc-100">{p.name}</div>
                      <div className="font-mono text-[11px] text-zinc-500">{p.id}</div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-xs">
                      <span className="text-zinc-400">{p.version}</span>
                      <span className="mx-1.5 text-zinc-600">→</span>
                      <span className="text-accent-2">{p.available}</span>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-zinc-500">{p.source}</td>
                    <td className="max-w-64 px-3 py-2.5 text-xs">
                      <StatusCell row={row} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function StatusCell({ row }: { row?: RowState }) {
  const { t } = useI18n();
  if (!row) return null;
  switch (row.state) {
    case "pending":
      return <span className="text-zinc-500">{t("updates.status.pending")}</span>;
    case "running":
      return <span className="animate-pulse text-accent">{t("updates.status.running")}</span>;
    case "done":
      return <span className="text-emerald-300">✓ {t("updates.status.done")}</span>;
    case "error":
      return (
        <span className="flex gap-1 text-red-300" title={row.message}>
          <span>✕</span>
          <span className="line-clamp-2">{row.message}</span>
        </span>
      );
  }
}
