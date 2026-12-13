import type { Live, Specs } from "../../lib/api";
import { estimateBottleneck, healthScore, scoreCpu, scoreGpu } from "../../lib/bottleneck";
import { useI18n, type MessageKey } from "../../lib/i18n";
import { Bar, Card } from "./ui";

// shortcut: bottleneck.ts renvoie du français ; on reconnaît ses phrases pour les traduire. À remplacer par des clés si bottleneck.ts change.
const HEALTH_PATTERNS: [RegExp, MessageKey, string[]][] = [
  [/^Mémoire saturée \((\d+) %\)/, "diagnostic.ramFull", ["pct"]],
  [/^Mémoire chargée \((\d+) %\)/, "diagnostic.ramHigh", ["pct"]],
  [/^Disque (.+) presque plein \((\d+) % libre\)/, "diagnostic.diskFull", ["mount", "pct"]],
  [/^Disque (.+) : moins de 10 %/, "diagnostic.diskLow", ["mount"]],
  [/^(.+) très chaud \((\d+) °C\)/, "diagnostic.veryHot", ["name", "temp"]],
  [/^(.+) chaud \((\d+) °C\)/, "diagnostic.hot", ["name", "temp"]],
];

export function Diagnostic({ specs, live }: { specs: Specs; live: Live | null }) {
  const { t } = useI18n();
  const issueText = (text: string) => {
    for (const [re, key, names] of HEALTH_PATTERNS) {
      const m = re.exec(text);
      if (m) return t(key, Object.fromEntries(names.map((n, i) => [n, m[i + 1]])));
    }
    return text;
  };
  const cpu = scoreCpu(specs.cpu);
  // Avec un iGPU + une carte dédiée, on juge la meilleure des deux.
  const gpu = specs.gpus
    .map((g) => ({ name: g.name, score: scoreGpu(g.name) }))
    .filter((g): g is { name: string; score: number } => g.score !== null)
    .sort((a, b) => b.score - a.score)[0];
  const bottleneck = cpu !== null && gpu ? estimateBottleneck(cpu, gpu.score) : null;
  const health = healthScore({
    ramUsedBytes: live?.ramUsedBytes ?? specs.ramUsedBytes,
    ramTotalBytes: live?.ramTotalBytes ?? specs.ramBytes,
    disks: specs.disks,
    temperatures: live?.temperatures ?? [],
  });
  // Curseur : gauche = processeur limitant, droite = carte graphique limitante.
  const cursor = bottleneck
    ? 50 + (bottleneck.verdict === "cpu" ? -1 : bottleneck.verdict === "gpu" ? 1 : 0) * Math.min(bottleneck.percent, 45)
    : 50;
  const verdictKey = bottleneck
    ? bottleneck.verdict === "balanced"
      ? "balanced"
      : `${bottleneck.verdict}${bottleneck.percent >= 20 ? "Strong" : "Light"}` as const
    : null;

  return (
    <Card label={t("diagnostic.title")} className="mb-4">
      <div className="grid gap-8 lg:grid-cols-[1fr_260px]">
        <div>
          <div className="grid gap-4 sm:grid-cols-2">
            <ScoreRow kind={t("specs.cpu")} name={specs.cpu} score={cpu} />
            <ScoreRow kind={t("specs.gpu")} name={gpu?.name ?? specs.gpus[0]?.name ?? "—"} score={gpu?.score ?? null} />
          </div>

          {bottleneck && verdictKey ? (
            <div className="mt-6">
              <div className="flex items-baseline justify-between gap-4">
                <h3 className="text-base font-medium text-white">{t(`diagnostic.${verdictKey}.label`)}</h3>
                <span className="dot text-2xl text-accent-2">{t("common.percent", { value: bottleneck.percent })}</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-zinc-400">{t(`diagnostic.${verdictKey}.advice`)}</p>
              <div className="relative mt-4 h-2 rounded-full bg-gradient-to-r from-amber-400/40 via-accent-2/50 to-accent/40">
                <span
                  className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-ink shadow-[0_0_14px_var(--color-accent-2)]"
                  style={{ left: `${cursor}%`, transition: "left 0.8s var(--ease-out-expo)" }}
                  aria-hidden
                />
              </div>
              <div className="mt-2 flex justify-between text-[11px] text-zinc-500">
                <span>{t("diagnostic.cpuLimited")}</span>
                <span>{t("diagnostic.balanced")}</span>
                <span>{t("diagnostic.gpuLimited")}</span>
              </div>
            </div>
          ) : (
            <p className="mt-6 text-xs text-zinc-500">
              {t("diagnostic.unknownModel")}
            </p>
          )}
        </div>

        <div className="lg:border-l lg:border-white/10 lg:pl-8">
          <div className="text-xs text-zinc-500">{t("diagnostic.health")}</div>
          <div className="mt-1 flex items-baseline gap-1">
            <span
              className={`dot text-5xl leading-none ${
                health.score >= 80 ? "text-accent-2" : health.score >= 50 ? "text-amber-300" : "text-red-400"
              }`}
            >
              {health.score}
            </span>
            <span className="dot text-sm text-zinc-500">/100</span>
          </div>
          <ul className="mt-4 space-y-2 text-xs">
            {health.issues.length === 0 && <li className="text-zinc-400">{t("diagnostic.noIssues")}</li>}
            {health.issues.map((i) => (
              <li key={i.text} className={i.severity === "bad" ? "text-red-300" : "text-amber-200"}>
                {issueText(i.text)}
              </li>
            ))}
          </ul>
          {!live?.temperatures.length && (
            <p className="mt-3 text-[11px] text-zinc-600">{t("diagnostic.noTemps")}</p>
          )}
        </div>
      </div>
    </Card>
  );
}

function ScoreRow({ kind, name, score }: { kind: string; name: string; score: number | null }) {
  const { t } = useI18n();
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs text-zinc-500">{kind}</span>
        <span className="dot text-sm text-white">{score ?? "?"}</span>
      </div>
      <p className="mt-0.5 truncate text-sm text-zinc-200" title={name}>
        {name}
      </p>
      <div className="mt-2">
        <Bar pct={score ?? 0} label={t("diagnostic.index", { kind })} />
      </div>
    </div>
  );
}
