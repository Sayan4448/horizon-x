import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { useFormat } from "../../components/format";
import { useI18n } from "../../lib/i18n";
import { primaryButtonClass } from "../../components/PageHeader";

export function BoostPanel() {
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [auto, setAuto] = useState<{ on: boolean; closing: number } | null>(null);
  const { t } = useI18n();
  const { err } = useFormat();

  useEffect(() => {
    api
      .getSettings()
      .then((s) => setAuto({ on: s.boostOnLaunch, closing: s.boostCloseProcesses.filter((p) => p.trim()).length }))
      .catch(() => {});
  }, []);

  const run = () => {
    setBusy(true);
    setError(null);
    setSteps(null);
    api
      .runBoost()
      .then(setSteps)
      .catch((e) => setError(err(e)))
      .finally(() => setBusy(false));
  };

  return (
    <section className="glass shine flex flex-col rounded-3xl p-6">
      <div className="flex items-center justify-between gap-3">
        <div className="dot text-[11px] text-accent-2">{t("boost.title")}</div>
        {auto && (
          <span className={`dot text-[10px] ${auto.on ? "text-accent-2" : "text-zinc-500"}`}>
            {auto.on ? t("boost.autoOn") : t("boost.autoOff")}
          </span>
        )}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-zinc-400">
        {auto ? t("boost.descriptionCount", { n: auto.closing }) : t("boost.description")}
      </p>

      <div className="mt-4">
        <button type="button" className={primaryButtonClass} onClick={run} disabled={busy}>
          {busy ? t("boost.running") : t("boost.test")}
        </button>
      </div>

      {error && <p className="mt-3 text-xs text-red-300">{error}</p>}
      {steps && (
        <ol className="mt-4 space-y-1.5 text-xs">
          {steps.length === 0 && <li className="text-zinc-400">{t("boost.nothing")}</li>}
          {steps.map((s, i) => (
            <li key={i} className="flex gap-2 text-zinc-200">
              <span className="text-accent-2">✓</span>
              {s}
            </li>
          ))}
        </ol>
      )}

      <p className="mt-auto pt-5 text-[11px] text-zinc-500">
        {t("boost.settingsHint")}
      </p>
    </section>
  );
}
