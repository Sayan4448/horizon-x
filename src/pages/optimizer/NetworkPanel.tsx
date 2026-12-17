import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { netApi, type Bufferbloat, type Diagnosis, type NetAdapter, type NetStats, type ServerResult } from "../../lib/netApi";
import { buttonClass, primaryButtonClass } from "../../components/PageHeader";
import { Sparkline } from "../../components/Sparkline";
import { useFormat } from "../../components/format";
import { useI18n, type MessageKey } from "../../lib/i18n";
import { DnsPanel } from "./DnsPanel";
import { BAD, FAIR, GOOD, jitterClass, lossClass, pingClass } from "./latency";

interface Props {
  elevated: boolean | null;
  onElevate: () => void;
}

/** Onglet Réseau : état de la connexion, serveurs de jeux, bufferbloat, DNS. */
export function NetworkPanel({ elevated, onElevate }: Props) {
  // undefined = chargement, null = aucune carte connectée.
  const [adapter, setAdapter] = useState<NetAdapter | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const { err } = useFormat();

  const load = () => {
    setAdapter(undefined);
    setError(null);
    netApi
      .adapter()
      .then(setAdapter)
      .catch((e) => {
        setError(err(e));
        setAdapter(null);
      });
  };
  useEffect(load, []);

  return (
    <div className="mb-6 flex flex-col gap-4">
      <ConnectionCard adapter={adapter} error={error} onRetry={load} />
      {adapter !== null && <ServersCard adapter={adapter} />}
      {adapter !== null && <BufferbloatCard />}
      <DnsPanel elevated={elevated} onElevate={onElevate} />
    </div>
  );
}

function useMs() {
  const { num } = useFormat();
  return (ms: number | null | undefined) => (ms == null ? "—" : `${num(ms, ms < 10 ? 1 : 0)} ms`);
}

// --- État de la connexion + ping de la passerelle en direct ---

const LIVE_POINTS = 60;

/** Un ping léger de la passerelle par seconde, seulement tant que l'onglet est affiché. */
function useGatewayPing(adapter: NetAdapter | null | undefined) {
  const [history, setHistory] = useState<(number | null)[]>([]);
  const ip = adapter?.gateway ?? null;
  const port = adapter?.gatewayPort ?? null;
  useEffect(() => {
    setHistory([]);
    if (!ip || port == null) return;
    let alive = true;
    let timer: number | undefined;
    const tick = async () => {
      if (!document.hidden) {
        const ms = await netApi.ping(ip, port).catch(() => null);
        if (!alive) return;
        setHistory((h) => [...h, ms].slice(-LIVE_POINTS));
      }
      if (alive) timer = window.setTimeout(tick, 1000);
    };
    tick();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [ip, port]);
  return history;
}

function ConnectionCard({ adapter, error, onRetry }: { adapter: NetAdapter | null | undefined; error: string | null; onRetry: () => void }) {
  const { t } = useI18n();
  const { num } = useFormat();
  const ms = useMs();
  const history = useGatewayPing(adapter);
  const [wifiBusy, setWifiBusy] = useState(false);
  const [wifiMsg, setWifiMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const boostWifi = () => {
    setWifiBusy(true);
    setWifiMsg(null);
    api
      .wifiBoost()
      .then((text) => setWifiMsg({ ok: true, text }))
      .catch((e) => setWifiMsg({ ok: false, text: String(e?.message ?? e) }))
      .finally(() => setWifiBusy(false));
  };

  if (adapter === null) {
    return (
      <section className="glass rounded-3xl border-red-400/20 p-6">
        <div className="dot text-[11px] text-red-300">{t("net.status")}</div>
        <p className="mt-2 text-sm text-white">{error ? t("net.adapterError") : t("net.offline")}</p>
        <p className="mt-1 text-xs text-zinc-400">{error ?? t("net.offlineHint")}</p>
        <button type="button" className={`${buttonClass} mt-4`} onClick={onRetry}>
          {t("net.retry")}
        </button>
      </section>
    );
  }

  const received = history.filter((v): v is number => v != null);
  const jitters = received.slice(1).map((v, i) => Math.abs(v - received[i]));
  const lost = history.length - received.length;
  const current = history.length ? history[history.length - 1] : undefined;
  const avgJitter = jitters.length ? jitters.reduce((a, b) => a + b, 0) / jitters.length : null;
  const scale = (values: number[]) => Math.max(2, ...values) * 1.25;
  const measurable = adapter?.gateway && adapter.gatewayPort != null;

  const facts: [string, string][] = adapter
    ? [
        [t("net.type"), adapter.wireless ? t("net.wifi") : t("net.wired")],
        [t("net.link"), adapter.linkMbps ? `${num(adapter.linkMbps)} Mbit/s` : "—"],
        [t("net.localIp"), adapter.ipv4 ?? "—"],
        [t("net.gateway"), adapter.gateway ?? "—"],
      ]
    : [];

  return (
    <section className="glass shine rounded-3xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="dot text-[11px] text-accent-2">{t("net.status")}</div>
          <h3 className="mt-1.5 truncate text-sm font-medium text-white">
            {adapter ? adapter.name : <span className="inline-block h-4 w-40 animate-pulse rounded bg-white/10 align-middle" />}
          </h3>
          {adapter && <p className="truncate text-xs text-zinc-500">{adapter.description}</p>}
        </div>
        <span className="dot flex items-center gap-2 text-[11px] text-zinc-400">
          <span className={`size-2 rounded-full ${adapter ? "bg-accent-2 shadow-[0_0_10px_var(--color-accent-2)]" : "bg-zinc-600"}`} />
          {adapter ? t("net.online") : "…"}
        </span>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <dl className="grid grid-cols-2 gap-3">
          {(adapter ? facts : Array.from({ length: 4 }, () => ["", ""] as [string, string])).map(([k, v], i) => (
            <div key={i} className="rounded-2xl border border-white/5 bg-white/[0.02] px-3 py-2.5">
              <dt className="text-[11px] text-zinc-500">{k || "…"}</dt>
              <dd className="mt-0.5 truncate text-sm text-zinc-100">{v || "…"}</dd>
            </div>
          ))}
          {adapter?.wireless && adapter.wifi && (
            <div className="col-span-2 rounded-2xl border border-accent-2/25 bg-accent-2/[0.06] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="dot text-[10px] text-accent-2">Wi-Fi · {adapter.wifi.ssid ?? adapter.name}</div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-zinc-300">
                    {adapter.wifi.signalPercent != null && (
                      <span className={adapter.wifi.signalPercent >= 70 ? "text-accent-2" : adapter.wifi.signalPercent >= 45 ? "text-amber-300" : "text-red-300"}>
                        Signal {adapter.wifi.signalPercent}%
                      </span>
                    )}
                    {adapter.wifi.band && <span>{adapter.wifi.band}</span>}
                    {adapter.wifi.channel != null && <span>Canal {adapter.wifi.channel}</span>}
                    {adapter.wifi.radio && <span className="text-zinc-400">{adapter.wifi.radio}</span>}
                  </div>
                </div>
                <button type="button" className={buttonClass} disabled={wifiBusy} onClick={boostWifi}>
                  {wifiBusy ? "…" : t("net.wifiBoost")}
                </button>
              </div>
              {adapter.wifi.band?.includes("2.4") && (
                <p className="mt-2 text-[11px] text-amber-300/90">{t("net.wifi24Hint")}</p>
              )}
              {wifiMsg && <p className={`mt-2 text-xs ${wifiMsg.ok ? "text-accent-2" : "text-red-300"}`}>{wifiMsg.text}</p>}
            </div>
          )}
          {adapter?.wireless && <p className="col-span-2 text-xs leading-relaxed text-zinc-400">{t("net.wifiHint")}</p>}
        </dl>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {measurable ? (
            <>
              <LiveChart
                title={t("net.liveLatency")}
                value={current === undefined ? "…" : current === null ? t("net.timeout") : ms(current)}
                valueClass={current === null ? BAD : pingClass(current)}
                values={received}
                max={scale(received)}
                color="var(--color-accent-2)"
                foot={lost ? t("net.liveLoss", { lost, total: history.length }) : t("net.liveHint")}
              />
              <LiveChart
                title={t("net.liveJitter")}
                value={avgJitter == null ? "…" : ms(avgJitter)}
                valueClass={jitterClass(avgJitter)}
                values={jitters}
                max={scale(jitters)}
                color="var(--color-accent)"
                foot={t("net.jitterHint")}
              />
            </>
          ) : (
            <p className="col-span-full self-center text-xs leading-relaxed text-zinc-400">
              {adapter ? t("net.gatewayUnmeasurable") : "…"}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function LiveChart(props: { title: string; value: string; valueClass: string; values: number[]; max: number; color: string; foot: string }) {
  return (
    <div className="flex flex-col rounded-2xl border border-white/5 bg-white/[0.02] p-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[11px] text-zinc-500">{props.title}</span>
        <span className={`dot text-lg leading-none ${props.valueClass}`}>{props.value}</span>
      </div>
      <Sparkline values={props.values} max={props.max} color={props.color} label={props.title} className="mt-2 h-14 w-full" />
      <span className="mt-1.5 text-[11px] text-zinc-500">{props.foot}</span>
    </div>
  );
}

// --- Serveurs de jeux par région, avec comparaison avant / après ---

const STORE_KEY = "hx.net.lastDiagnosis";
type Saved = Diagnosis & { at: number };

function loadSaved(): Saved | null {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}

function ServersCard({ adapter }: { adapter: NetAdapter | undefined }) {
  const [current, setCurrent] = useState<Saved | null>(null);
  const [previous, setPrevious] = useState<Saved | null>(loadSaved);
  const [measuring, setMeasuring] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { t } = useI18n();
  const { err, ago, backend } = useFormat();
  const ms = useMs();

  const measure = () => {
    setMeasuring(true);
    setError(null);
    netApi
      .diagnose(adapter?.gateway ?? null, adapter?.gatewayPort ?? null)
      .then((d) => {
        const saved = { ...d, at: Date.now() };
        // La mesure affichée devient la référence « avant ».
        setPrevious((p) => current ?? p);
        setCurrent(saved);
        localStorage.setItem(STORE_KEY, JSON.stringify(saved));
      })
      .catch((e) => setError(err(e)))
      .finally(() => setMeasuring(false));
  };

  const shown = current ?? previous;
  const before = current ? previous : null;
  const offline = current && current.servers.every((s) => s.stats.avg == null);
  const region = (id: string) => t(`net.region.${id}` as MessageKey);
  const city = (s: ServerResult) => backend(`net.city.${s.id}`, s.city);
  const best = shown?.recommended ? shown.servers.find((s) => s.region === shown.recommended) : undefined;
  const maxPing = Math.max(100, ...(shown?.servers.map((s) => s.stats.avg ?? 0) ?? []));

  return (
    <section className="glass rounded-3xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="dot text-[11px] text-accent-2">{t("net.servers")}</div>
          <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-zinc-400">{t("net.serversHint")}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <button type="button" className={primaryButtonClass} onClick={measure} disabled={measuring || adapter === undefined}>
            {measuring ? t("net.measuring") : t("net.measure")}
          </button>
          {shown && (
            <span className="text-[11px] text-zinc-500">
              {current ? (before ? t("net.comparedWith", { when: ago(before.at / 1000) }) : t("net.firstMeasure")) : t("net.lastMeasure", { when: ago(shown.at / 1000) })}
            </span>
          )}
        </div>
      </div>

      {error && <p className="mt-3 text-xs text-red-300">{error}</p>}
      {offline && <p className="mt-3 text-xs text-red-300">{current?.gateway?.avg != null ? t("net.noInternet") : t("net.offlineResult")}</p>}

      {!shown && !measuring && <p className="mt-5 text-xs text-zinc-500">{t("net.noMeasure")}</p>}
      {measuring && !shown && (
        <div className="mt-5 grid gap-2">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="h-9 animate-pulse rounded-xl bg-white/5" />
          ))}
        </div>
      )}

      {shown && (
        <div className={`mt-5 transition-opacity duration-300 ${measuring ? "opacity-50" : ""}`}>
          <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded-2xl border border-accent/30 bg-accent/10 px-4 py-3">
              <div className="text-[11px] text-zinc-400">{t("net.recommended")}</div>
              <div className="mt-0.5 text-sm font-medium text-white">
                {shown.recommended ? region(shown.recommended) : "—"}
                {best && (
                  <span className={`dot ml-2 text-xs ${pingClass(best.stats.avg)}`}>
                    {city(best)} · {ms(best.stats.avg)}
                  </span>
                )}
              </div>
              <div className="mt-1 text-[11px] text-zinc-500">{t("net.recommendedHint")}</div>
            </div>
            <div className="rounded-2xl border border-white/5 bg-white/[0.02] px-4 py-3">
              <div className="text-[11px] text-zinc-400">{t("net.gatewayStats")}</div>
              {shown.gateway ? (
                <StatsLine stats={shown.gateway} before={before?.gateway ?? null} />
              ) : (
                <div className="mt-0.5 text-xs text-zinc-500">{t("net.gatewayUnmeasurable")}</div>
              )}
            </div>
          </div>

          <table className="w-full text-left text-xs">
            <thead className="text-[11px] text-zinc-500">
              <tr>
                <th className="pb-2 font-normal">{t("net.colServer")}</th>
                <th className="pb-2 font-normal">{t("net.colPing")}</th>
                <th className="pb-2 text-right font-normal">{t("net.colJitter")}</th>
                <th className="pb-2 text-right font-normal">{t("net.colLoss")}</th>
                {before && <th className="pb-2 text-right font-normal">{t("net.colDelta")}</th>}
              </tr>
            </thead>
            <tbody>
              {shown.servers.map((s) => {
                const prev = before?.servers.find((p) => p.id === s.id)?.stats ?? null;
                const top = s.region === shown.recommended;
                return (
                  <tr key={s.id} className={`border-t border-white/5 ${top ? "bg-accent/[0.06]" : ""}`}>
                    <td className="py-2 pr-3">
                      <div className="text-zinc-100">{city(s)}</div>
                      <div className="text-[11px] text-zinc-500">{region(s.region)}</div>
                    </td>
                    <td className="w-[38%] py-2 pr-3">
                      <div className="flex items-center gap-3">
                        <span className={`dot w-14 shrink-0 ${pingClass(s.stats.avg)}`}>{s.stats.avg == null ? t("net.unreachable") : ms(s.stats.avg)}</span>
                        <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/5">
                          <span
                            className="block h-full rounded-full bg-accent-2/70 transition-[width] duration-500"
                            style={{ width: `${((s.stats.avg ?? 0) / maxPing) * 100}%` }}
                          />
                        </span>
                      </div>
                    </td>
                    <td className={`dot py-2 text-right ${jitterClass(s.stats.jitter)}`}>{ms(s.stats.jitter)}</td>
                    <td className={`dot py-2 text-right ${lossClass(s.stats.loss)}`}>{Math.round(s.stats.loss)} %</td>
                    {before && (
                      <td className="py-2 text-right">
                        <Delta now={s.stats.avg} then={prev?.avg ?? null} />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-3 text-[11px] leading-relaxed text-zinc-500">{t("net.methodHint")}</p>
        </div>
      )}
    </section>
  );
}

function StatsLine({ stats, before }: { stats: NetStats; before: NetStats | null }) {
  const { t } = useI18n();
  const ms = useMs();
  return (
    <div className="mt-0.5 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs">
      <span className={`dot text-sm ${pingClass(stats.avg)}`}>{ms(stats.avg)}</span>
      {before && <Delta now={stats.avg} then={before.avg} />}
      <span className="text-zinc-400">
        {t("net.colJitter")} <span className={jitterClass(stats.jitter)}>{ms(stats.jitter)}</span>
      </span>
      <span className="text-zinc-400">
        {t("net.colLoss")} <span className={lossClass(stats.loss)}>{Math.round(stats.loss)} %</span>
      </span>
    </div>
  );
}

/** Écart de ping avec la mesure précédente : vert = mieux, rouge = moins bien. */
function Delta({ now, then }: { now: number | null; then: number | null }) {
  const { num } = useFormat();
  if (now == null || then == null) return <span className="dot text-zinc-600">—</span>;
  const d = now - then;
  const cls = d < -1 ? GOOD : d > 1 ? BAD : "text-zinc-500";
  const sign = d > 0 ? "+" : d < 0 ? "−" : "±";
  return <span className={`dot text-xs ${cls}`}>{`${sign}${num(Math.abs(d), Math.abs(d) < 10 ? 1 : 0)} ms`}</span>;
}

// --- Test de bufferbloat (latence sous charge) ---

function BufferbloatCard() {
  const [result, setResult] = useState<Bufferbloat | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { t } = useI18n();
  const { err, num } = useFormat();
  const ms = useMs();

  const run = () => {
    setBusy(true);
    setError(null);
    netApi
      .bufferbloat()
      .then(setResult)
      .catch((e) => setError(err(e)))
      .finally(() => setBusy(false));
  };

  const level = !result ? null : ["A+", "A"].includes(result.grade) ? "good" : result.grade === "B" ? "fair" : "bad";
  const gradeClass = level === "good" ? GOOD : level === "fair" ? FAIR : BAD;

  return (
    <section className="glass rounded-3xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <div className="dot text-[11px] text-accent-2">{t("net.bloat")}</div>
          <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{t("net.bloatHint")}</p>
        </div>
        <button type="button" className={buttonClass} onClick={run} disabled={busy}>
          {busy ? t("net.bloatRunning") : result ? t("net.bloatAgain") : t("net.bloatRun")}
        </button>
      </div>
      {error && <p className="mt-3 text-xs text-red-300">{error}</p>}
      {busy && <div className="mt-4 h-1 overflow-hidden rounded-full bg-white/5"><div className="h-full w-1/3 animate-pulse rounded-full bg-accent-2/60" /></div>}
      {result && !busy && (
        <div className="mt-4 flex flex-wrap items-center gap-5">
          <div className={`dot grid size-16 place-items-center rounded-2xl border border-white/10 bg-white/[0.03] text-3xl ${gradeClass}`}>{result.grade}</div>
          <dl className="grid grid-cols-3 gap-5 text-xs">
            <div>
              <dt className="text-[11px] text-zinc-500">{t("net.bloatIdle")}</dt>
              <dd className={`dot mt-0.5 text-sm ${pingClass(result.idle.avg)}`}>{ms(result.idle.avg)}</dd>
            </div>
            <div>
              <dt className="text-[11px] text-zinc-500">{t("net.bloatLoaded")}</dt>
              <dd className={`dot mt-0.5 text-sm ${pingClass(result.loaded.avg)}`}>
                {result.loaded.avg == null ? t("net.timeout") : ms(result.loaded.avg)}
                {result.increase != null && <span className="ml-1.5 text-[11px] text-zinc-500">(+{ms(result.increase)})</span>}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-zinc-500">{t("net.bloatDownload")}</dt>
              <dd className="dot mt-0.5 text-sm text-zinc-100">{num(result.downloadMbps)} Mbit/s</dd>
            </div>
          </dl>
          <p className="min-w-60 flex-1 text-xs leading-relaxed text-zinc-300">{t(`net.bloat.${level}` as MessageKey)}</p>
        </div>
      )}
    </section>
  );
}
