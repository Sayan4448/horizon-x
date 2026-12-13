import { useEffect, useState } from "react";
import {
  api,
  CATEGORIES,
  type ActionInfo,
  type CategoryId,
  type TweakState,
} from "../lib/api";
import { PageHeader, buttonClass } from "../components/PageHeader";
import { Switch } from "../components/Switch";
import { Icon } from "../components/Icon";
import { Badge } from "./optimizer/Badge";
import { NetworkPanel } from "./optimizer/NetworkPanel";
import { BoostPanel } from "./optimizer/BoostPanel";
import { ProcessPanel } from "./optimizer/ProcessPanel";
import { useFormat } from "../components/format";
import { useI18n } from "../lib/i18n";

export { Badge };

interface Props {
  elevated: boolean | null;
  onElevate: () => void;
}

export function Optimizer({ elevated, onElevate }: Props) {
  const [tweaks, setTweaks] = useState<TweakState[] | null>(null);
  const [actions, setActions] = useState<ActionInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<CategoryId>("performance");
  const { t } = useI18n();
  const { err } = useFormat();

  const loadActions = () => api.listActions().then(setActions).catch(() => {});
  useEffect(() => {
    api.listTweaks().then(setTweaks).catch((e) => setError(err(e)));
    loadActions();
  }, []);

  const all = tweaks ?? [];
  const active = all.filter((tw) => tw.enabled).length;
  const score = all.length ? Math.round((active / all.length) * 100) : 0;
  const items = all.filter((tw) => tw.category === category);
  // La purge DNS est déjà dans le panneau DNS.
  const categoryActions = actions.filter((a) => a.category === category && a.id !== "flush_dns");
  const restorePoint = actions.find((a) => a.id === "restore_point");
  const replace = (next: TweakState) => setTweaks((ts) => ts?.map((tw) => (tw.id === next.id ? next : tw)) ?? null);

  return (
    <div className="animate-rise">
      <PageHeader title={t("optimizer.title")} counter={t("optimizer.activeCount", { active, total: all.length })}>
        {restorePoint && <ActionButton action={restorePoint} label={t("optimizer.restorePoint")} />}
      </PageHeader>

      {elevated === false && all.some((tw) => tw.needsAdmin) && (
        <div className="glass mb-6 flex items-center justify-between gap-4 rounded-2xl border-amber-400/20 px-5 py-4">
          <p className="text-sm text-zinc-300">
            {t("optimizer.adminNoticeBefore")} <Badge>{t("common.admin")}</Badge> {t("optimizer.adminNoticeAfter")}
          </p>
          <button type="button" className={buttonClass} onClick={onElevate}>
            {t("common.relaunchAdmin")}
          </button>
        </div>
      )}

      {error && <p className="glass mb-4 rounded-xl px-4 py-3 text-sm text-red-300">{error}</p>}

      <div className="mb-6 grid grid-cols-[auto_1fr] gap-5">
        <ScoreRing value={score} />
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {CATEGORIES.map((cat) => {
            const catTweaks = all.filter((tw) => tw.category === cat.id);
            const on = catTweaks.filter((tw) => tw.enabled).length;
            const selected = cat.id === category;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                aria-pressed={selected}
                className={`glass shine cursor-pointer rounded-2xl p-4 text-left transition-[border-color,background-color] duration-200 ${
                  selected ? "border-accent/50 bg-accent/10" : "hover:bg-white/5"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className={selected ? "text-accent" : "text-zinc-400"}>
                    <Icon d={cat.icon} className="size-5" />
                  </span>
                  <span className="dot text-xs text-zinc-400">
                    {catTweaks.length ? `${on}/${catTweaks.length}` : t("optimizer.action")}
                  </span>
                </div>
                <div className="mt-3 text-sm font-medium text-white">{t(`category.${cat.id}.label`)}</div>
                <div className="mt-0.5 text-xs text-zinc-500">{t(`category.${cat.id}.description`)}</div>
              </button>
            );
          })}
        </div>
      </div>

      {category === "network" && (
        <>
          <NetworkPanel elevated={elevated} onElevate={onElevate} />
          <div className="dot mb-3 text-[11px] text-accent-2">{t("net.tweaks")}</div>
        </>
      )}

      <div key={category} className="grid animate-rise grid-cols-[repeat(auto-fill,minmax(340px,1fr))] gap-3">
        {tweaks === null &&
          Array.from({ length: 4 }, (_, i) => <div key={i} className="glass h-32 animate-pulse rounded-2xl" />)}
        {items.map((tw) => (
          <TweakCard key={tw.id} tweak={tw} onChange={replace} />
        ))}
        {categoryActions.map((a) => (
          <ActionCard key={a.id} action={a} onDone={loadActions} />
        ))}
      </div>

      <div className="mt-8 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <BoostPanel />
        <ProcessPanel />
      </div>
    </div>
  );
}

function ScoreRing({ value }: { value: number }) {
  const { t } = useI18n();
  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <div className="glass relative grid size-[150px] place-items-center rounded-3xl">
      <svg viewBox="0 0 120 120" className="absolute size-[130px] -rotate-90" aria-hidden>
        <circle cx="60" cy="60" r={r} fill="none" stroke="rgb(255 255 255 / 0.07)" strokeWidth="6" />
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="none"
          stroke="url(#score)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - value / 100)}
          style={{ transition: "stroke-dashoffset 0.8s var(--ease-out-expo)" }}
        />
        <defs>
          <linearGradient id="score" x1="0" x2="1">
            <stop offset="0" stopColor="var(--color-accent)" />
            <stop offset="1" stopColor="var(--color-accent-2)" />
          </linearGradient>
        </defs>
      </svg>
      <div className="text-center">
        <div className="dot text-4xl leading-none text-white">{value}</div>
        <div className="dot mt-1 text-[10px] text-zinc-500">{t("optimizer.score")}</div>
      </div>
    </div>
  );
}

function TweakCard({ tweak, onChange }: { tweak: TweakState; onChange: (t: TweakState) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(tweak.error);
  const { t } = useI18n();
  const { err, backend } = useFormat();
  const label = backend(`tweak.${tweak.id}.label`, tweak.label);
  // Conseil « quand l'activer », pour les réglages qui en ont un (réseau).
  const when = backend(`tweak.${tweak.id}.when`, "");

  const toggle = (enabled: boolean) => {
    setBusy(true);
    setError(null);
    api
      .setTweak(tweak.id, enabled)
      .then(onChange)
      .catch((e) => setError(err(e)))
      .finally(() => setBusy(false));
  };

  return (
    <article
      className={`glass flex gap-4 rounded-2xl p-5 transition-[border-color,box-shadow] duration-300 ${
        tweak.enabled ? "border-accent/30 shadow-[inset_0_1px_0_0_rgb(255_255_255/0.08),0_0_40px_-20px_var(--color-accent)]" : ""
      }`}
    >
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-medium text-white">{label}</h3>
        <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{backend(`tweak.${tweak.id}.description`, tweak.description)}</p>
        {when && <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">{when}</p>}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {tweak.needsAdmin && <Badge>{t("common.admin")}</Badge>}
          {tweak.needsReboot && <Badge>{t("optimizer.reboot")}</Badge>}
          {busy && <Badge>{t("common.inProgress")}</Badge>}
        </div>
        {error && <p className="mt-2 text-xs text-red-300">{error}</p>}
      </div>
      <Switch checked={tweak.enabled} onChange={toggle} disabled={busy} label={label} />
    </article>
  );
}

function useAction(action: ActionInfo, onDone?: () => void) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const { err } = useFormat();
  const run = () => {
    setBusy(true);
    setResult(null);
    api
      .runAction(action.id)
      .then((r) => {
        setResult({ ok: true, text: r.message });
        onDone?.();
      })
      .catch((e) => setResult({ ok: false, text: err(e) }))
      .finally(() => setBusy(false));
  };
  return { busy, result, run };
}

function ActionButton({ action, label }: { action: ActionInfo; label: string }) {
  const { busy, result, run } = useAction(action);
  const { t } = useI18n();
  const { backend } = useFormat();
  return (
    <div className="flex items-center gap-3">
      {result && <span className={`text-xs ${result.ok ? "text-accent-2" : "text-red-300"}`}>{result.text}</span>}
      <button type="button" className={buttonClass} onClick={run} disabled={busy} title={backend(`action.${action.id}.description`, action.description)}>
        {busy ? t("optimizer.creating") : label}
      </button>
    </div>
  );
}

function ActionCard({ action, onDone }: { action: ActionInfo; onDone: () => void }) {
  const { busy, result, run } = useAction(action, onDone);
  const { t } = useI18n();
  const { bytes, backend } = useFormat();
  return (
    <article className="glass flex items-start gap-4 rounded-2xl p-5">
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-sm font-medium text-white">{backend(`action.${action.id}.label`, action.label)}</h3>
          {action.sizeBytes !== null && (
            <span className="dot text-sm text-accent-2">{bytes(action.sizeBytes)}</span>
          )}
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{backend(`action.${action.id}.description`, action.description)}</p>
        {result && <p className={`mt-2 text-xs ${result.ok ? "text-accent-2" : "text-red-300"}`}>{result.text}</p>}
      </div>
      <button type="button" className={buttonClass} onClick={run} disabled={busy}>
        {busy ? "…" : action.sizeBytes !== null ? t("optimizer.clean") : t("optimizer.run")}
      </button>
    </article>
  );
}
