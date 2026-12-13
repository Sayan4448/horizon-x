import { useState, type ReactNode } from "react";
import { api, type ActionInfo, type TweakState } from "../../lib/api";
import { Switch } from "../../components/Switch";
import { useFormat } from "../../components/format";
import { useI18n } from "../../lib/i18n";

const card = "rounded-xl border border-accent/30 bg-accent/10 px-4 py-3";
const smallBtn =
  "cursor-pointer rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-zinc-200 transition-colors hover:bg-white/10 disabled:cursor-wait disabled:opacity-50";
const accentBtn =
  "cursor-pointer rounded-lg border border-accent/60 bg-accent/80 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent disabled:cursor-wait disabled:opacity-50";

/** Exécute `run` ; message ou erreur affiché sous le bouton. */
function useRun() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const { err } = useFormat();
  const run = (task: () => Promise<string>) => {
    setBusy(true);
    setResult(null);
    task()
      .then((text) => setResult({ ok: true, text }))
      .catch((e) => setResult({ ok: false, text: err(e) }))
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
  const { t } = useI18n();
  if (!asking)
    return (
      <button type="button" className={accentBtn} disabled={busy} onClick={() => setAsking(true)}>
        {busy ? t("common.inProgress") : label}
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
        {t("common.confirm")}
      </button>
      <button type="button" className={smallBtn} onClick={() => setAsking(false)}>
        {t("common.cancel")}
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
  const { t } = useI18n();
  const { err, backend } = useFormat();
  const tweak = tweaks.find((tw) => tw.id === id);
  if (!tweak) return <div className="text-xs text-zinc-500">{t("assistant.unknownTweak", { id })}</div>;

  const toggle = (enabled: boolean) => {
    setBusy(true);
    setError(null);
    api
      .setTweak(id, enabled)
      .then(onChange)
      .catch((e) => setError(err(e)))
      .finally(() => setBusy(false));
  };

  const flags = [tweak.needsAdmin && t("wizard.noteAdmin"), tweak.needsReboot && t("assistant.rebootRequired")].filter(Boolean).join(" · ");
  const label = backend(`tweak.${tweak.id}.label`, tweak.label);
  return (
    <div className={card}>
      <Row
        title={label}
        sub={error ? <span className="text-red-300">{error}</span> : flags || backend(`tweak.${tweak.id}.description`, tweak.description)}
      >
        <Switch checked={tweak.enabled} onChange={toggle} disabled={busy} label={label} />
      </Row>
    </div>
  );
}

export function ActionButton({ id, actions }: { id: string; actions: ActionInfo[] }) {
  const { busy, run, feedback } = useRun();
  const { t } = useI18n();
  const { bytes, backend } = useFormat();
  const info = actions.find((a) => a.id === id);
  const label = info ? backend(`action.${id}.label`, info.label) : id;
  const go = () =>
    run(() =>
      api.runAction(id).then((r) => (r.freedBytes ? t("assistant.freed", { message: r.message, size: bytes(r.freedBytes) }) : r.message)),
    );
  const cleanup = info?.category === "cleanup" || /clean|temp|cache/i.test(id);
  const sub = [
    info && backend(`action.${id}.description`, info.description),
    info?.sizeBytes ? `≈ ${bytes(info.sizeBytes)}` : null,
    info?.needsAdmin ? t("wizard.noteAdmin") : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className={card}>
      <Row title={label} sub={sub || undefined}>
        {cleanup ? (
          <ConfirmButton label={t("optimizer.clean")} confirm={t("assistant.permanentDelete")} busy={busy} onConfirm={go} />
        ) : (
          <button type="button" className={accentBtn} disabled={busy} onClick={go}>
            {busy ? t("common.inProgress") : t("assistant.execute")}
          </button>
        )}
      </Row>
      {feedback}
    </div>
  );
}

export function AmazonSearch({ query }: { query: string }) {
  const [error, setError] = useState<string | null>(null);
  const { t } = useI18n();
  const { err } = useFormat();
  const open = () => {
    setError(null);
    api.openUrl(`https://www.amazon.fr/s?k=${encodeURIComponent(query)}`).catch((e) => setError(err(e)));
  };
  return (
    <div className={card}>
      <Row title={query} sub={t("assistant.amazonHint")}>
        <button type="button" className={smallBtn} onClick={open}>
          {t("assistant.amazonOpen")}
        </button>
      </Row>
      {error && <div className="mt-2 text-xs text-red-300">{error}</div>}
    </div>
  );
}

export function FileProposal({ path, content }: { path: string; content: string }) {
  const { busy, run, feedback } = useRun();
  const { t } = useI18n();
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
          <span className="shrink-0 text-[11px] text-zinc-500">{t("assistant.lines", { n: lines })}</span>
        </summary>
        <pre className="mx-4 mb-3 max-h-80 overflow-auto rounded-lg bg-black/40 p-3 font-mono text-xs leading-relaxed text-zinc-200">
          <code>{content}</code>
        </pre>
      </details>
      <div className="border-t border-white/10 px-4 py-3">
        <ConfirmButton
          label={t("assistant.applyFile")}
          confirm={t("assistant.applyFileConfirm")}
          busy={busy}
          onConfirm={() => run(() => api.aiWriteFile(path, content))}
        />
        {feedback}
      </div>
    </div>
  );
}
