import { useState, type ReactNode } from "react";
import { api, errorText, formatBytes, type ActionInfo, type Instance, type InstanceReport, type TweakState } from "../../lib/api";
import { Switch } from "../../components/Switch";

const card = "rounded-xl border border-accent/30 bg-accent/10 px-4 py-3";
const smallBtn =
  "cursor-pointer rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-zinc-200 transition-colors hover:bg-white/10 disabled:cursor-wait disabled:opacity-50";
const accentBtn =
  "cursor-pointer rounded-lg border border-accent/60 bg-accent/80 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent disabled:cursor-wait disabled:opacity-50";

/** Exécute `run` ; message ou erreur affiché sous le bouton. */
function useRun() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (task: () => Promise<string>) => {
    setBusy(true);
    setResult(null);
    task()
      .then((text) => setResult({ ok: true, text }))
      .catch((e) => setResult({ ok: false, text: errorText(e) }))
      .finally(() => setBusy(false));
  };
  const feedback = result && (
    <div className={`mt-2 text-xs whitespace-pre-wrap ${result.ok ? "text-accent-2" : "text-red-300"}`}>{result.text}</div>
  );
  return { busy, run, feedback };
}

/** Bouton à deux temps : « Confirmer » / « Annuler » avant d'agir. */
function ConfirmButton({ label, confirm, busy, onConfirm }: { label: string; confirm?: string; busy: boolean; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <button type="button" className={accentBtn} disabled={busy} onClick={() => setAsking(true)}>
        {busy ? "En cours…" : label}
      </button>
    );
  return (
    <span className="flex flex-wrap items-center gap-2">
      {confirm && <span className="text-xs text-zinc-300">{confirm}</span>}
      <button
        type="button"
        className={accentBtn}
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        Confirmer
      </button>
      <button type="button" className={smallBtn} onClick={() => setAsking(false)}>
        Annuler
      </button>
    </span>
  );
}

function Row({ title, sub, children }: { title: string; sub?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-white">{title}</div>
        {sub && <div className="mt-0.5 text-xs text-zinc-400">{sub}</div>}
      </div>
      {children}
    </div>
  );
}

export function TweakToggle({ id, tweaks, onChange }: { id: string; tweaks: TweakState[]; onChange: (t: TweakState) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tweak = tweaks.find((t) => t.id === id);
  if (!tweak) return <div className="text-xs text-zinc-500">Optimisation inconnue : {id}</div>;

  const toggle = (enabled: boolean) => {
    setBusy(true);
    setError(null);
    api
      .setTweak(id, enabled)
      .then(onChange)
      .catch((e) => setError(errorText(e)))
      .finally(() => setBusy(false));
  };

  const flags = [tweak.needsAdmin && "admin", tweak.needsReboot && "redémarrage requis"].filter(Boolean).join(" · ");
  return (
    <div className={card}>
      <Row title={tweak.label} sub={error ? <span className="text-red-300">{error}</span> : flags || tweak.description}>
        <Switch checked={tweak.enabled} onChange={toggle} disabled={busy} label={tweak.label} />
      </Row>
    </div>
  );
}

export function ActionButton({ id, actions }: { id: string; actions: ActionInfo[] }) {
  const { busy, run, feedback } = useRun();
  const info = actions.find((a) => a.id === id);
  const label = info?.label ?? id;
  const go = () =>
    run(() =>
      api.runAction(id).then((r) => (r.freedBytes ? `${r.message} (${formatBytes(r.freedBytes)} libérés)` : r.message)),
    );
  const cleanup = info?.category === "cleanup" || /clean|temp|cache/i.test(id);
  const sub = [info?.description, info?.sizeBytes ? `≈ ${formatBytes(info.sizeBytes)}` : null, info?.needsAdmin ? "admin" : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className={card}>
      <Row title={label} sub={sub || undefined}>
        {cleanup ? (
          <ConfirmButton label="Nettoyer" confirm="Suppression définitive." busy={busy} onConfirm={go} />
        ) : (
          <button type="button" className={accentBtn} disabled={busy} onClick={go}>
            {busy ? "En cours…" : "Exécuter"}
          </button>
        )}
      </Row>
      {feedback}
    </div>
  );
}

export function McOptimize({ id, instances }: { id: string; instances: Instance[] }) {
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<InstanceReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const instance = instances.find((i) => i.id === id);
  const analyze = () => {
    setBusy(true);
    setError(null);
    api
      .mcAnalyze(id)
      .then(setReport)
      .catch((e) => setError(errorText(e)))
      .finally(() => setBusy(false));
  };
  const junk = report?.junk.reduce((n, j) => n + j.size, 0) ?? 0;
  return (
    <div className={card}>
      <Row
        title={`Optimiser ${instance?.name ?? "l'instance Minecraft"}`}
        sub={instance ? [instance.loader, instance.mcVersion, `${instance.modsCount} mods`].filter(Boolean).join(" · ") : id}
      >
        <button type="button" className={accentBtn} disabled={busy} onClick={analyze}>
          {busy ? "Analyse…" : report ? "Réanalyser" : "Voir le résumé"}
        </button>
      </Row>
      {error && <div className="mt-2 text-xs text-red-300">{error}</div>}
      {report && (
        <ul className="mt-3 space-y-1 border-t border-white/10 pt-3 text-xs text-zinc-300">
          <li>
            {report.mods.length} mods ({report.mods.filter((m) => !m.enabled).length} désactivés)
          </li>
          {report.perfMissing.length > 0 && <li>Mods de perf manquants : {report.perfMissing.map((m) => m.name).join(", ")}</li>}
          {report.options.length > 0 && <li>{report.options.length} réglages options.txt à ajuster</li>}
          {junk > 0 && <li>{formatBytes(junk)} de fichiers inutiles (caches, crash-reports)</li>}
          {report.memoryMb !== null && report.memoryMb !== report.recommendedMemoryMb && (
            <li>
              Mémoire : {report.memoryMb} Mo → {report.recommendedMemoryMb} Mo conseillés
            </li>
          )}
          {report.issues.map((issue) => (
            <li key={issue} className="text-amber-300">
              {issue}
            </li>
          ))}
          <li className="pt-1 text-zinc-500">Pour appliquer : Bibliothèque › Minecraft › {instance?.name ?? "l'instance"} › Optimiser.</li>
        </ul>
      )}
    </div>
  );
}

export function AmazonSearch({ query }: { query: string }) {
  const [error, setError] = useState<string | null>(null);
  const open = () => {
    setError(null);
    api.openUrl(`https://www.amazon.fr/s?k=${encodeURIComponent(query)}`).catch((e) => setError(errorText(e)));
  };
  return (
    <div className={card}>
      <Row title={query} sub="Prix et gains = estimations de l'IA, à vérifier.">
        <button type="button" className={smallBtn} onClick={open}>
          Voir sur Amazon.fr ↗
        </button>
      </Row>
      {error && <div className="mt-2 text-xs text-red-300">{error}</div>}
    </div>
  );
}

export function FileProposal({ path, content }: { path: string; content: string }) {
  const { busy, run, feedback } = useRun();
  const lines = content.split("\n").length;
  return (
    <div className="rounded-xl border border-accent-2/30 bg-accent-2/5">
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm text-white">
          <svg viewBox="0 0 24 24" className="size-3.5 shrink-0 transition-transform group-open:rotate-90" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <path d="m9 6 6 6-6 6" />
          </svg>
          <span className="min-w-0 flex-1 truncate font-mono text-xs" title={path}>
            {path}
          </span>
          <span className="shrink-0 text-[11px] text-zinc-500">{lines} lignes</span>
        </summary>
        <pre className="mx-4 mb-3 max-h-80 overflow-auto rounded-lg bg-black/40 p-3 font-mono text-xs leading-relaxed text-zinc-200">
          <code>{content}</code>
        </pre>
      </details>
      <div className="border-t border-white/10 px-4 py-3">
        <ConfirmButton
          label="Appliquer au fichier"
          confirm="Remplacer le fichier (copie .horizon-bak conservée) ?"
          busy={busy}
          onConfirm={() => run(() => api.aiWriteFile(path, content))}
        />
        {feedback}
      </div>
    </div>
  );
}
