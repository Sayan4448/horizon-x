import { useState } from "react";
import { api, type ProcessInfo } from "../../lib/api";
import { useFormat } from "../../components/format";
import { useI18n } from "../../lib/i18n";
import { usePoll } from "../specs/usePoll";

const TOP = 12;
const smallButton =
  "glass cursor-pointer rounded-lg px-2.5 py-1 text-xs text-zinc-200 transition-colors duration-150 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40";

export function ProcessPanel() {
  const [processes, setProcesses] = useState<ProcessInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [killing, setKilling] = useState<number | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const { t } = useI18n();
  const { err, bytes, num } = useFormat();

  usePoll(
    () => api.monitorLive(true),
    3000,
    (l) => {
      setProcesses(l.processes);
      setError(null);
    },
    (e) => setError(err(e)),
  );

  const kill = (p: ProcessInfo) => {
    setKilling(p.pid);
    setConfirming(null);
    api
      .killProcess(p.pid)
      .then(() => {
        setProcesses((ps) => ps?.filter((x) => x.pid !== p.pid) ?? null);
        setMessage({ ok: true, text: t("process.closed", { name: p.name }) });
      })
      .catch((e) => setMessage({ ok: false, text: t("library.loadError", { what: p.name, error: err(e) }) }))
      .finally(() => setKilling(null));
  };

  return (
    <section className="glass rounded-3xl p-6">
      <div className="flex items-baseline justify-between gap-3">
        <div className="dot text-[11px] text-accent-2">{t("process.title")}</div>
        <span className="text-[11px] text-zinc-500">{t("process.subtitle", { n: TOP })}</span>
      </div>
      {error && <p className="mt-3 text-xs text-red-300">{error}</p>}
      {message && <p className={`mt-3 text-xs ${message.ok ? "text-accent-2" : "text-red-300"}`}>{message.text}</p>}

      <table className="mt-3 w-full table-fixed text-sm">
        <thead>
          <tr className="text-left text-[11px] text-zinc-500">
            <th className="py-1.5 font-normal">{t("process.name")}</th>
            <th className="w-20 py-1.5 text-right font-normal">RAM</th>
            <th className="w-16 py-1.5 text-right font-normal">CPU</th>
            <th className="w-44 py-1.5" />
          </tr>
        </thead>
        <tbody>
          {processes === null &&
            Array.from({ length: 6 }, (_, i) => (
              <tr key={i}>
                <td colSpan={4} className="py-1">
                  <div className="h-7 animate-pulse rounded-lg bg-white/5" />
                </td>
              </tr>
            ))}
          {processes?.slice(0, TOP).map((p) => (
            <tr key={p.pid} className="border-t border-white/5">
              <td className="truncate py-1.5 pr-2 text-zinc-200" title={`${p.name} (PID ${p.pid})`}>
                {p.name}
              </td>
              <td className="py-1.5 text-right text-xs text-zinc-300 tabular-nums">{bytes(p.memoryBytes)}</td>
              <td
                className={`py-1.5 text-right text-xs tabular-nums ${p.cpuPercent >= 25 ? "text-amber-300" : "text-zinc-400"}`}
              >
                {t("common.percent", { value: num(p.cpuPercent, 1) })}
              </td>
              <td className="py-1.5 text-right">
                {confirming === p.pid ? (
                  <span className="inline-flex gap-1.5">
                    <button
                      type="button"
                      className="cursor-pointer rounded-lg border border-red-400/40 bg-red-500/20 px-2.5 py-1 text-xs text-red-200 hover:bg-red-500/30"
                      onClick={() => kill(p)}
                    >
                      {t("common.confirm")}
                    </button>
                    <button type="button" className={smallButton} onClick={() => setConfirming(null)}>
                      {t("common.cancel")}
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className={smallButton}
                    disabled={p.protected || killing !== null}
                    title={p.protected ? t("process.protectedHint") : t("process.closeNamed", { name: p.name })}
                    onClick={() => setConfirming(p.pid)}
                  >
                    {killing === p.pid ? "…" : p.protected ? t("process.protected") : t("common.close")}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-[11px] text-zinc-500">
        {t("process.warning")}
      </p>
    </section>
  );
}
