import { useEffect, useState } from "react";
import { tuneApi, type TuneOutcome, type TunePlan, type TuneProposal } from "../../lib/aiApi";
import { useFormat } from "../../components/format";
import { useI18n, type MessageKey } from "../../lib/i18n";

const GROUPS = ["file", "launch_option", "tweak"] as const;
const IMPACT_CLASS: Record<string, string> = {
  fps: "border-accent/40 bg-accent/15 text-accent-2",
  latency: "border-sky-400/30 bg-sky-400/10 text-sky-200",
  quality: "border-amber-300/30 bg-amber-300/10 text-amber-200",
};
const smallBtn =
  "cursor-pointer rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-zinc-200 transition-colors hover:bg-white/10 disabled:cursor-wait disabled:opacity-50";
const accentBtn =
  "cursor-pointer rounded-lg border border-accent/60 bg-accent/80 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50";

function detail(p: TuneProposal): string {
  if (p.kind === "file") return `${p.path.split(/[\\/]/).pop()} › ${p.section ? `[${p.section}] ` : ""}${p.key} = ${p.value}`;
  if (p.kind === "launch_option") return p.value;
  return p.id;
}

/** Changements d'un bloc ```horizon-tune``` : cases à cocher groupées par type, application
 *  en un clic (après validation Rust) et annulation de la dernière application. */
export function TunePanel({ gameId, text }: { gameId: string | null; text: string }) {
  const [plan, setPlan] = useState<TunePlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [results, setResults] = useState<Map<number, TuneOutcome>>(new Map());
  const [busy, setBusy] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [undone, setUndone] = useState<string[] | null>(null);
  const { t } = useI18n();
  const { err } = useFormat();

  useEffect(() => {
    if (!gameId) return;
    let live = true;
    tuneApi
      .parse(gameId, text)
      .then((p) => {
        if (!live) return;
        setPlan(p);
        setSelected(new Set(p.changes.map((_, i) => i)));
      })
      .catch((e) => live && setError(err(e)));
    tuneApi.canUndo().then((v) => live && setCanUndo(v)).catch(() => {});
    return () => {
      live = false;
    };
  }, [gameId, text]);

  if (!gameId) return <div className="rounded-xl border border-white/10 px-4 py-3 text-xs text-zinc-400">{t("tune.noGame")}</div>;
  if (error) return <div className="rounded-xl border border-red-400/20 bg-red-500/10 px-4 py-3 text-xs text-red-300">{error}</div>;
  if (!plan) return <div className="px-1 py-2 text-xs text-zinc-500">{t("tune.reading")}</div>;

  const apply = (indexes: number[]) => {
    if (!indexes.length) return;
    setBusy(true);
    setError(null);
    setUndone(null);
    tuneApi
      .apply(gameId, indexes.map((i) => plan.changes[i]))
      .then((out) => {
        setResults((r) => new Map([...r, ...indexes.map((i, j) => [i, out[j]] as const)]));
        if (out.some((o) => o.ok)) setCanUndo(true);
      })
      .catch((e) => setError(err(e)))
      .finally(() => setBusy(false));
  };

  const undo = () => {
    setBusy(true);
    tuneApi
      .undo()
      .then((done) => {
        setUndone(done);
        setResults(new Map());
        setCanUndo(false);
      })
      .catch((e) => setUndone([err(e)]))
      .finally(() => setBusy(false));
  };

  const toggle = (i: number) =>
    setSelected((s) => {
      const next = new Set(s);
      if (!next.delete(i)) next.add(i);
      return next;
    });

  const all = plan.changes.map((_, i) => i);
  return (
    <div className="rounded-xl border border-accent/30 bg-accent/[0.06] p-4">
      {plan.changes.length === 0 && <p className="text-xs text-zinc-400">{t("tune.noChanges")}</p>}
      {GROUPS.map((kind) => {
        const items = all.filter((i) => plan.changes[i].kind === kind);
        if (!items.length) return null;
        return (
          <div key={kind} className="mb-3">
            <div className="dot mb-1.5 text-[11px] tracking-wider text-zinc-400 uppercase">{t(`tune.kind.${kind}` as MessageKey)}</div>
            <ul className="space-y-1.5">
              {items.map((i) => {
                const p = plan.changes[i];
                const r = results.get(i);
                return (
                  <li key={i} className="rounded-lg border border-white/5 bg-black/20 px-3 py-2">
                    <label className="flex cursor-pointer items-start gap-3">
                      <input type="checkbox" className="mt-0.5 accent-[var(--color-accent)]" checked={selected.has(i)} onChange={() => toggle(i)} disabled={busy} />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-sm text-white">{p.label || detail(p)}</span>
                          <span className={`rounded-full border px-2 py-px text-[10px] ${IMPACT_CLASS[p.impact] ?? IMPACT_CLASS.fps}`}>
                            {t(`tune.impact.${p.impact}` as MessageKey)}
                          </span>
                        </span>
                        {p.why && <span className="mt-0.5 block text-xs text-zinc-400">{p.why}</span>}
                        <span className="mt-0.5 block truncate font-mono text-[11px] text-zinc-500" title={p.kind === "file" ? p.path : undefined}>
                          {detail(p)}
                        </span>
                        {r && <span className={`mt-1 block text-xs ${r.ok ? "text-accent-2" : "text-red-300"}`}>{r.ok ? "✓ " : "✗ "}{r.message}</span>}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      {plan.rejected.length > 0 && (
        <details className="mb-3 text-xs text-zinc-500">
          <summary className="cursor-pointer">{t("tune.rejected", { n: plan.rejected.length })}</summary>
          <ul className="mt-1 list-disc pl-5">
            {plan.rejected.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        </details>
      )}
      {plan.changes.length > 0 && <p className="mb-3 text-[11px] text-zinc-500">{t("tune.backupNote")}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {plan.changes.length > 0 && (
          <>
            <button type="button" className={accentBtn} disabled={busy} onClick={() => apply(all)}>
              {busy ? t("tune.applying") : t("tune.applyAll")}
            </button>
            {selected.size > 0 && selected.size < all.length && (
              <button type="button" className={smallBtn} disabled={busy} onClick={() => apply(all.filter((i) => selected.has(i)))}>
                {t("tune.applySelected", { n: selected.size })}
              </button>
            )}
          </>
        )}
        {canUndo && (
          <button type="button" className={smallBtn} disabled={busy} onClick={undo}>
            {t("tune.undo")}
          </button>
        )}
      </div>
      {undone && (
        <div className="mt-2 text-xs text-zinc-300">
          {t("tune.undone")}
          <ul className="mt-1 list-disc pl-5 text-zinc-400">
            {undone.map((u, i) => (
              <li key={i}>{u}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
