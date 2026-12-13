import { useEffect, useState } from "react";
import { api, type DnsProvider, type DnsStatus } from "../../lib/api";
import { buttonClass, primaryButtonClass } from "../../components/PageHeader";
import { Badge } from "./Badge";
import { useFormat } from "../../components/format";
import { useI18n } from "../../lib/i18n";
import { pingClass } from "./latency";

interface Props {
  elevated: boolean | null;
  onElevate: () => void;
}

type Result = { ok: boolean; text: string; admin?: boolean } | null;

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
  const fail = (e: unknown) => setResult({ ok: false, text: err(e), admin: (e as { kind?: string })?.kind === "needsAdmin" });

  const measure = () => {
    setMeasuring(true);
    api
      .dnsLatencies()
      .then((l) => setLatencies(Object.fromEntries(l)))
      .catch(fail)
      .finally(() => setMeasuring(false));
  };

  useEffect(() => {
    api.dnsProviders().then(setProviders).catch(fail);
    api.dnsStatus().then(setStatus).catch(fail);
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
      .catch(fail)
      .finally(() => setSwitching(null));
  };

  const flush = () => {
    setFlushing(true);
    setResult(null);
    api
      .runAction("flush_dns")
      .then((r) => setResult({ ok: true, text: r.message }))
      .catch(fail)
      .finally(() => setFlushing(false));
  };

  // Aucun fournisseur reconnu : DHCP de la box, ou serveurs personnalisés.
  const activeId = status ? (status.active ?? "auto") : null;
  const active = providers.find((p) => p.id === activeId);
  const offline = status !== null && !status.adapter;
  const locked = elevated === false;
  const busy = locked || offline || switching !== null;

  // Meilleur DNS mesuré, conseillé seulement s'il bat l'actuel d'au moins 5 ms.
  const measured = providers.filter((p) => latencies?.[p.id] != null);
  const best = measured.sort((a, b) => latencies![a.id]! - latencies![b.id]!)[0];
  const activeMs = activeId ? latencies?.[activeId] : null;
  const suggest = best && best.id !== activeId && (activeMs == null || latencies![best.id]! + 5 < activeMs) ? best : null;

  return (
    <section className="glass rounded-3xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="dot text-[11px] text-accent-2">{t("dns.title")}</div>
          <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-zinc-400">{t("dns.hint")}</p>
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

      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="rounded-2xl border border-accent/30 bg-accent/10 px-4 py-3">
          <div className="text-[11px] text-zinc-400">{t("dns.current")}</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="text-sm font-medium text-white">{status ? (offline ? t("dns.noConnection") : active ? name(active) : t("dns.custom")) : "…"}</span>
            {activeMs != null && <span className={`dot text-xs ${pingClass(activeMs)}`}>{activeMs} ms</span>}
          </div>
          <div className="mt-1 truncate text-[11px] text-zinc-500">
            {status?.adapter && (
              <>
                {status.adapter}
                {status.servers.length > 0 && ` · ${status.servers.join(", ")}`}
              </>
            )}
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/5 bg-white/[0.02] px-4 py-3">
          <div className="min-w-0">
            <div className="text-[11px] text-zinc-400">{t("dns.best")}</div>
            <div className="mt-0.5 text-sm text-zinc-100">
              {suggest ? (
                <>
                  {name(suggest)} <span className={`dot text-xs ${pingClass(latencies![suggest.id])}`}>{latencies![suggest.id]} ms</span>
                </>
              ) : latencies ? (
                <span className="text-xs text-zinc-400">{t("dns.alreadyBest")}</span>
              ) : (
                "…"
              )}
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            {suggest && (
              <button type="button" className={primaryButtonClass} disabled={busy} onClick={() => choose(suggest)}>
                {switching === suggest.id ? t("optimize.applying") : t("dns.apply")}
              </button>
            )}
            {activeId !== "auto" && status && (
              <button
                type="button"
                className={buttonClass}
                disabled={busy}
                onClick={() => {
                  const auto = providers.find((p) => p.id === "auto");
                  if (auto) choose(auto);
                }}
              >
                {switching === "auto" ? t("optimize.applying") : t("dns.restoreAuto")}
              </button>
            )}
          </div>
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

      {result && (
        <div className="mt-3 flex items-center gap-3">
          <p className={`text-xs ${result.ok ? "text-accent-2" : "text-red-300"}`}>{result.text}</p>
          {result.admin && !locked && (
            <button type="button" className={buttonClass} onClick={onElevate}>
              {t("common.relaunchAdmin")}
            </button>
          )}
        </div>
      )}

      <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
        {providers.length === 0 &&
          Array.from({ length: 6 }, (_, i) => <div key={i} className="glass h-28 animate-pulse rounded-2xl" />)}
        {providers.map((p) => {
          const isActive = p.id === activeId;
          const ms = latencies?.[p.id];
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={isActive}
              disabled={busy || isActive}
              onClick={() => choose(p)}
              title={locked ? t("dns.lockedHint") : undefined}
              className={`glass shine flex flex-col rounded-2xl p-4 text-left transition-[border-color,background-color] duration-200 disabled:cursor-default ${
                isActive
                  ? "border-accent/50 bg-accent/10 shadow-[0_0_40px_-20px_var(--color-accent)]"
                  : busy
                    ? "opacity-70"
                    : "cursor-pointer hover:bg-white/5"
              }`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-medium text-white">{name(p)}</span>
                {(p.id !== "auto" || ms != null) && (
                  <span className={`dot text-sm ${pingClass(ms)}`}>
                    {measuring && latencies === null ? "…" : ms == null ? (latencies ? "—" : "") : `${ms} ms`}
                  </span>
                )}
              </div>
              <span className="mt-1 text-xs leading-relaxed text-zinc-400">{backend(`dns.${p.id}.description`, p.description)}</span>
              <span className="mt-auto pt-3 text-[11px] text-zinc-500">
                {switching === p.id ? t("optimize.applying") : isActive ? t("dns.active") : p.servers.join(" · ") || "DHCP"}
                {suggest?.id === p.id && !isActive && <span className="ml-2 text-accent-2">{t("dns.suggested")}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
