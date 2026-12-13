import { useEffect, useState } from "react";
import { api, type Live, type Specs as SpecsData } from "../lib/api";
import { PageHeader } from "../components/PageHeader";
import { Sparkline } from "../components/Sparkline";
import { usePoll } from "./specs/usePoll";
import { Diagnostic } from "./specs/Diagnostic";
import { Bar, Card, Stats, formatUptime, gb as toGb } from "./specs/ui";
import { useFormat } from "../components/format";
import { useI18n } from "../lib/i18n";
import { useCountUp } from "../lib/motion";

const HISTORY = 60;

interface History {
  cpu: number[];
  gpu: number[];
  ram: number[];
  vram: number[];
}

const push = (list: number[], v: number) => [...list.slice(1 - HISTORY), v];

export function Specs() {
  const [specs, setSpecs] = useState<SpecsData | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [history, setHistory] = useState<History>({ cpu: [], gpu: [], ram: [], vram: [] });
  const { t, lang } = useI18n();
  const { err, bytes: formatBytes, num, gb: gbUnitText } = useFormat();
  const gb = (b: number) => toGb(b, lang);
  const pct = (v: number) => t("common.percent", { value: num(v) });

  useEffect(() => {
    api
      .systemSpecs()
      .then((s) => {
        setSpecs(s);
        setLoadedAt(Date.now());
      })
      .catch((e) => setError(err(e)));
  }, []);

  usePoll(
    () => api.monitorLive(false),
    1000,
    (l) => {
      setLive(l);
      setLiveError(null);
      setHistory((h) => ({
        cpu: push(h.cpu, l.cpuPercent),
        gpu: l.gpuPercent === null ? h.gpu : push(h.gpu, l.gpuPercent),
        ram: push(h.ram, l.ramUsedBytes),
        vram: l.vramUsedBytes === null ? h.vram : push(h.vram, l.vramUsedBytes),
      }));
    },
    (e) => setLiveError(err(e)),
  );

  if (error) return <p className="glass rounded-xl px-4 py-3 text-sm text-red-300">{error}</p>;
  if (!specs)
    return (
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="glass h-40 animate-pulse rounded-3xl" />
        ))}
      </div>
    );

  const uptime = specs.uptimeSecs + Math.floor((Date.now() - loadedAt) / 1000);
  const ramTotal = live?.ramTotalBytes ?? specs.ramBytes;
  const ramUsed = live?.ramUsedBytes ?? specs.ramUsedBytes;
  const vramTotal = specs.gpus[0]?.vramBytes ?? null;
  const vramUsed = live?.vramUsedBytes ?? null;

  return (
    <div className="animate-rise">
      <PageHeader title={t("specs.title")} counter={t("specs.counter", { host: specs.host, uptime: formatUptime(uptime, lang) })}>
        <span className="dot flex items-center gap-2 text-[11px] text-zinc-500">
          <span className={`size-1.5 rounded-full ${live && !liveError ? "animate-pulse-dot bg-accent-2" : "bg-zinc-600"}`} />
          {liveError ? t("specs.liveUnavailable") : t("specs.realtime")}
        </span>
      </PageHeader>

      {liveError && <p className="glass mb-4 rounded-xl px-4 py-3 text-xs text-red-300">{liveError}</p>}

      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <LiveCard
          label={t("specs.cpu")}
          value={live ? live.cpuPercent : null}
          format={(v) => num(v)}
          delay={0}
          unit="%"
          sub={live?.cpuMhz ? `${num(live.cpuMhz / 1000, 2)} GHz` : undefined}
          values={history.cpu}
          max={100}
        />
        <LiveCard
          label={t("specs.gpu")}
          value={live?.gpuPercent ?? null}
          format={(v) => num(v)}
          delay={60}
          unit={live?.gpuPercent != null ? "%" : ""}
          sub={live && live.gpuPercent === null ? t("specs.unavailable") : undefined}
          values={history.gpu}
          max={100}
          color="var(--color-accent-2)"
        />
        <LiveCard
          label={t("specs.memory")}
          value={ramUsed}
          format={gb}
          delay={120}
          unit={`/ ${gb(ramTotal)} ${gbUnitText}`}
          sub={pct((ramUsed / ramTotal) * 100)}
          values={history.ram}
          max={ramTotal}
        />
        <LiveCard
          label="VRAM"
          value={vramUsed}
          format={gb}
          delay={180}
          unit={vramUsed !== null && vramTotal ? `/ ${gb(vramTotal)} ${gbUnitText}` : vramUsed !== null ? gbUnitText : ""}
          sub={
            vramUsed === null
              ? live
                ? t("specs.unavailable")
                : undefined
              : vramTotal
                ? pct((vramUsed / vramTotal) * 100)
                : undefined
          }
          values={history.vram}
          max={vramTotal ?? Math.max(...history.vram, 1)}
          color="var(--color-accent-2)"
        />
      </div>

      <div className="glass mb-4 flex flex-wrap items-center gap-2 rounded-2xl px-5 py-3">
        <span className="dot mr-2 text-[11px] text-accent-2">{t("specs.temperatures")}</span>
        {live?.temperatures.length ? (
          live.temperatures.map(([name, celsius]) => (
            <span key={name} className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-zinc-300">
              {name}{" "}
              <span className={`dot ${celsius >= 90 ? "text-red-400" : celsius >= 80 ? "text-amber-300" : "text-white"}`}>
                {Math.round(celsius)}°C
              </span>
            </span>
          ))
        ) : (
          <span className="text-xs text-zinc-500">{live ? t("specs.noSensors") : "…"}</span>
        )}
      </div>

      <Diagnostic specs={specs} live={live} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card label={t("specs.cpu")} title={specs.cpu || "—"}>
          <Stats
            items={[
              [specs.physicalCores != null ? num(specs.physicalCores) : "?", t("specs.cores")],
              [num(specs.threads), t("specs.threads")],
              [specs.cpuMhz ? num(specs.cpuMhz / 1000, 2) : "—", t("specs.baseGhz")],
            ]}
          />
        </Card>

        {specs.gpus.length === 0 && <Card label={t("specs.gpu")} title={t("specs.notDetected")} />}
        {specs.gpus.map((g, i) => (
          <Card key={`${g.name}-${i}`} label={t("specs.gpu")} title={g.name}>
            <Stats items={[[g.vramBytes ? num(g.vramBytes / 1024 ** 3) : "?", t("specs.vramGb")]]} />
            <p className="mt-3 text-xs text-zinc-500">{g.driver ? t("specs.driver", { version: g.driver }) : t("specs.driverUnknown")}</p>
          </Card>
        ))}

        <Card label={t("specs.system")} title={specs.os || "—"}>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="text-zinc-500">{t("specs.hostName")}</dt>
            <dd className="text-zinc-200">{specs.host || "—"}</dd>
            <dt className="text-zinc-500">{t("specs.uptime")}</dt>
            <dd className="text-zinc-200">{formatUptime(uptime, lang)}</dd>
            <dt className="text-zinc-500">{t("specs.memory")}</dt>
            <dd className="text-zinc-200">{num(specs.ramBytes / 1024 ** 3)} {gbUnitText}</dd>
          </dl>
        </Card>

        <Card label={t(specs.disks.length > 1 ? "specs.storageMany" : "specs.storageOne", { n: specs.disks.length })}>
          <ul className="space-y-4">
            {specs.disks.length === 0 && <li className="text-xs text-zinc-500">{t("specs.noDisks")}</li>}
            {specs.disks.map((d) => {
              const used = d.totalBytes - d.freeBytes;
              const usedPct = d.totalBytes ? (used / d.totalBytes) * 100 : 0;
              return (
                <li key={d.mount}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
                    <span className="text-zinc-200">
                      {d.mount} <span className="text-xs text-zinc-500">{d.kind}</span>
                    </span>
                    <span className="text-xs text-zinc-500">
                      {t("specs.used", { size: formatBytes(used) })} · <span className="text-zinc-300">{t("specs.free", { size: formatBytes(d.freeBytes) })}</span> /{" "}
                      {formatBytes(d.totalBytes)}
                    </span>
                  </div>
                  <Bar pct={usedPct} warn={usedPct > 90} label={t("specs.usedOn", { mount: d.mount })} />
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
    </div>
  );
}

interface LiveCardProps {
  label: string;
  value: number | null;
  format: (v: number) => string;
  delay: number;
  unit: string;
  sub?: string;
  values: number[];
  max: number;
  color?: string;
}

function LiveCard({ label, value, format, delay, unit, sub, values, max, color }: LiveCardProps) {
  const { t } = useI18n();
  const shown = useCountUp(value ?? 0, 700);
  return (
    <section className="glass shine animate-rise overflow-hidden rounded-3xl p-5 pb-0" style={{ animationDelay: `${delay}ms` }}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="dot text-[11px] text-accent-2">{label}</span>
        {sub && <span className="text-xs text-zinc-500">{sub}</span>}
      </div>
      <div className="mt-2 flex items-baseline gap-1.5">
        <span className="dot text-3xl leading-none text-white tabular-nums">{value === null ? "—" : format(shown)}</span>
        <span className="text-xs text-zinc-500">{unit}</span>
      </div>
      <Sparkline values={values} max={max} color={color} label={t("specs.history", { label })} className="-mx-5 mt-3 h-16 w-[calc(100%+2.5rem)]" />
    </section>
  );
}
