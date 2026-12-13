import { useEffect, useState } from "react";
import { api, errorText, formatBytes, type Live, type Specs as SpecsData } from "../lib/api";
import { PageHeader } from "../components/PageHeader";
import { Sparkline } from "../components/Sparkline";
import { usePoll } from "./specs/usePoll";
import { Diagnostic } from "./specs/Diagnostic";
import { Bar, Card, Stats, formatUptime, gb } from "./specs/ui";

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

  useEffect(() => {
    api
      .systemSpecs()
      .then((s) => {
        setSpecs(s);
        setLoadedAt(Date.now());
      })
      .catch((e) => setError(errorText(e)));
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
    (e) => setLiveError(errorText(e)),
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
      <PageHeader title="Specs & monitoring" counter={`${specs.host} · allumé depuis ${formatUptime(uptime)}`}>
        <span className="dot flex items-center gap-2 text-[11px] text-zinc-500">
          <span className={`size-1.5 rounded-full ${live && !liveError ? "animate-pulse-dot bg-accent-2" : "bg-zinc-600"}`} />
          {liveError ? "monitoring indisponible" : "temps réel"}
        </span>
      </PageHeader>

      {liveError && <p className="glass mb-4 rounded-xl px-4 py-3 text-xs text-red-300">{liveError}</p>}

      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <LiveCard
          label="Processeur"
          value={live ? Math.round(live.cpuPercent).toString() : "—"}
          unit="%"
          sub={live?.cpuMhz ? `${(live.cpuMhz / 1000).toFixed(2)} GHz` : undefined}
          values={history.cpu}
          max={100}
        />
        <LiveCard
          label="Carte graphique"
          value={live?.gpuPercent != null ? Math.round(live.gpuPercent).toString() : "—"}
          unit={live?.gpuPercent != null ? "%" : ""}
          sub={live && live.gpuPercent === null ? "indisponible" : undefined}
          values={history.gpu}
          max={100}
          color="var(--color-accent-2)"
        />
        <LiveCard
          label="Mémoire"
          value={gb(ramUsed)}
          unit={`/ ${gb(ramTotal)} Go`}
          sub={`${Math.round((ramUsed / ramTotal) * 100)} %`}
          values={history.ram}
          max={ramTotal}
        />
        <LiveCard
          label="VRAM"
          value={vramUsed !== null ? gb(vramUsed) : "—"}
          unit={vramUsed !== null && vramTotal ? `/ ${gb(vramTotal)} Go` : vramUsed !== null ? "Go" : ""}
          sub={
            vramUsed === null
              ? live
                ? "indisponible"
                : undefined
              : vramTotal
                ? `${Math.round((vramUsed / vramTotal) * 100)} %`
                : undefined
          }
          values={history.vram}
          max={vramTotal ?? Math.max(...history.vram, 1)}
          color="var(--color-accent-2)"
        />
      </div>

      <div className="glass mb-4 flex flex-wrap items-center gap-2 rounded-2xl px-5 py-3">
        <span className="dot mr-2 text-[11px] text-accent-2">Températures</span>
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
          <span className="text-xs text-zinc-500">{live ? "capteurs non exposés par Windows" : "…"}</span>
        )}
      </div>

      <Diagnostic specs={specs} live={live} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card label="Processeur" title={specs.cpu || "—"}>
          <Stats
            items={[
              [String(specs.physicalCores ?? "?"), "cœurs"],
              [String(specs.threads), "threads"],
              [specs.cpuMhz ? (specs.cpuMhz / 1000).toFixed(2) : "—", "GHz de base"],
            ]}
          />
        </Card>

        {specs.gpus.length === 0 && <Card label="Carte graphique" title="Non détectée" />}
        {specs.gpus.map((g, i) => (
          <Card key={`${g.name}-${i}`} label="Carte graphique" title={g.name}>
            <Stats items={[[g.vramBytes ? (g.vramBytes / 1024 ** 3).toFixed(0) : "?", "Go VRAM"]]} />
            <p className="mt-3 text-xs text-zinc-500">{g.driver ? `Pilote ${g.driver}` : "Version du pilote inconnue"}</p>
          </Card>
        ))}

        <Card label="Système" title={specs.os || "—"}>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="text-zinc-500">Nom du PC</dt>
            <dd className="text-zinc-200">{specs.host || "—"}</dd>
            <dt className="text-zinc-500">Allumé depuis</dt>
            <dd className="text-zinc-200">{formatUptime(uptime)}</dd>
            <dt className="text-zinc-500">Mémoire</dt>
            <dd className="text-zinc-200">{(specs.ramBytes / 1024 ** 3).toFixed(0)} Go</dd>
          </dl>
        </Card>

        <Card label={`Stockage · ${specs.disks.length} disque${specs.disks.length > 1 ? "s" : ""}`}>
          <ul className="space-y-4">
            {specs.disks.length === 0 && <li className="text-xs text-zinc-500">Aucun disque détecté.</li>}
            {specs.disks.map((d) => {
              const used = d.totalBytes - d.freeBytes;
              const pct = d.totalBytes ? (used / d.totalBytes) * 100 : 0;
              return (
                <li key={d.mount}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
                    <span className="text-zinc-200">
                      {d.mount} <span className="text-xs text-zinc-500">{d.kind}</span>
                    </span>
                    <span className="text-xs text-zinc-500">
                      {formatBytes(used)} utilisés · <span className="text-zinc-300">{formatBytes(d.freeBytes)} libres</span> /{" "}
                      {formatBytes(d.totalBytes)}
                    </span>
                  </div>
                  <Bar pct={pct} warn={pct > 90} label={`Espace utilisé sur ${d.mount}`} />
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
  value: string;
  unit: string;
  sub?: string;
  values: number[];
  max: number;
  color?: string;
}

function LiveCard({ label, value, unit, sub, values, max, color }: LiveCardProps) {
  return (
    <section className="glass shine overflow-hidden rounded-3xl p-5 pb-0">
      <div className="flex items-baseline justify-between gap-2">
        <span className="dot text-[11px] text-accent-2">{label}</span>
        {sub && <span className="text-xs text-zinc-500">{sub}</span>}
      </div>
      <div className="mt-2 flex items-baseline gap-1.5">
        <span className="dot text-3xl leading-none text-white tabular-nums">{value}</span>
        <span className="text-xs text-zinc-500">{unit}</span>
      </div>
      <Sparkline values={values} max={max} color={color} label={`Historique ${label}, 60 secondes`} className="-mx-5 mt-3 h-16 w-[calc(100%+2.5rem)]" />
    </section>
  );
}
