import { useEffect, useState } from "react";
import { api, type DnsProvider, type DnsStatus } from "../../lib/api";
import { buttonClass } from "../../components/PageHeader";
import { Badge } from "./Badge";
import { useFormat } from "../../components/format";
import { useI18n } from "../../lib/i18n";

interface Props {
  elevated: boolean | null;
  onElevate: () => void;
}

type Result = { ok: boolean; text: string } | null;

function latencyClass(ms: number | null | undefined): string {
  if (ms == null) return "text-zinc-500";
  if (ms < 30) return "text-accent-2";
  if (ms < 80) return "text-amber-300";
  return "text-red-400";
}

export function DnsPanel({ elevated, onElevate }: Props) {
  const [providers, setProviders] = useState<DnsProvider[]>([]);
  const [status, setStatus] = useState<DnsStatus | null>(null);
  const [latencies, setLatencies] = useState<Record<string, number | null> | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [switching, setSwitching] = useState<string | null>(null);
  const [flushing, setFlushing] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const { t } = useI18n();
  const { err, backend } = useFormat();
  const name = (p: DnsProvider) => backend(`dns.${p.id}.name`, p.name);

  const measure = () => {
    setMeasuring(true);
    api
      .dnsLatencies()
      .then((l) => setLatencies(Object.fromEntries(l)))
      .catch((e) => setResult({ ok: false, text: err(e) }))
      .finally(() => setMeasuring(false));
  };

  useEffect(() => {
    api.dnsProviders().then(setProviders).catch((e) => setResult({ ok: false, text: err(e) }));
    api.dnsStatus().then(setStatus).catch(() => {});
    measure();
  }, []);

  const choose = (p: DnsProvider) => {
    setSwitching(p.id);
    setResult(null);
    api
      .dnsSet(p.id)
      .then((s) => {
        setStatus(s);
        setResult({ ok: true, text: t("dns.applied", { name: name(p) }) });
      })
      .catch((e) => setResult({ ok: false, text: err(e) }))
      .finally(() => setSwitching(null));
  };

  const flush = () => {
    setFlushing(true);
    setResult(null);
    api
      .runAction("flush_dns")
      .then((r) => setResult({ ok: true, text: r.message }))
      .catch((e) => setResult({ ok: false, text: err(e) }))
      .finally(() => setFlushing(false));
  };

  // Aucun fournisseur reconnu : DHCP de la box, ou serveurs personnalisés.
  const activeId = status ? (status.active ?? "auto") : null;
  const locked = elevated === false;

  return (
    <section className="glass mb-4 rounded-3xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="dot text-[11px] text-accent-2">{t("dns.title")}</div>
          <p className="mt-1.5 text-xs text-zinc-400">
            {t("dns.adapter")} <span className="text-zinc-200">{status?.adapter ?? (status ? t("dns.noConnection") : "…")}</span>
            {status && status.servers.length > 0 && (
              <>
                {" "}
                · {t("dns.currentServers")} <span className="text-zinc-200">{status.servers.join(", ")}</span>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass} onClick={measure} disabled={measuring}>
            {measuring ? t("dns.measuring") : t("dns.measure")}
          </button>
          <button type="button" className={buttonClass} onClick={flush} disabled={flushing}>
            {flushing ? "…" : t("dns.flush")}
          </button>
        </div>
      </div>

      {locked && (
        <div className="mt-4 flex items-center justify-between gap-4 rounded-2xl border border-amber-400/20 bg-amber-400/5 px-4 py-3">
          <p className="text-xs text-zinc-300">
            {t("dns.adminBefore")} <Badge>{t("common.admin")}</Badge> {t("dns.adminAfter")}
          </p>
          <button type="button" className={buttonClass} onClick={onElevate}>
            {t("common.relaunchAdmin")}
          </button>
        </div>
      )}

      {result && <p className={`mt-3 text-xs ${result.ok ? "text-accent-2" : "text-red-300"}`}>{result.text}</p>}

      <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
        {providers.length === 0 &&
          Array.from({ length: 6 }, (_, i) => <div key={i} className="glass h-28 animate-pulse rounded-2xl" />)}
        {providers.map((p) => {
          const active = p.id === activeId;
          const ms = latencies?.[p.id];
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={active}
              disabled={locked || switching !== null || active}
              onClick={() => choose(p)}
              title={locked ? t("dns.lockedHint") : undefined}
              className={`glass shine flex flex-col rounded-2xl p-4 text-left transition-[border-color,background-color] duration-200 disabled:cursor-default ${
                active
                  ? "border-accent/50 bg-accent/10 shadow-[0_0_40px_-20px_var(--color-accent)]"
                  : locked
                    ? "opacity-70"
                    : "cursor-pointer hover:bg-white/5"
              }`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-medium text-white">{name(p)}</span>
                {(p.id !== "auto" || ms != null) && (
                  <span className={`dot text-sm ${latencyClass(ms)}`}>
                    {measuring && latencies === null ? "…" : ms == null ? (latencies ? "—" : "") : `${ms} ms`}
                  </span>
                )}
              </div>
              <span className="mt-1 text-xs leading-relaxed text-zinc-400">{backend(`dns.${p.id}.description`, p.description)}</span>
              <span className="mt-auto pt-3 text-[11px] text-zinc-500">
                {switching === p.id ? t("optimize.applying") : active ? t("dns.active") : p.servers.join(" · ") || "DHCP"}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
