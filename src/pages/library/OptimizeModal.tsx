import { useEffect, useState, type ReactNode } from "react";
import { api, type Instance, type InstanceReport } from "../../lib/api";
import { buttonClass, primaryButtonClass } from "../../components/PageHeader";
import { Modal } from "./shared";
import { gbUnit, locale, useFormat } from "../../components/format";
import { useI18n, type Lang } from "../../lib/i18n";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-white/10 pt-4 first:border-t-0 first:pt-0">
      <h3 className="dot mb-2 text-xs text-accent-2">{title}</h3>
      {children}
    </section>
  );
}

function Check({
  checked,
  onChange,
  disabled,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  label: string;
  hint?: string;
}) {
  return (
    <label className={`flex items-start gap-2.5 text-sm ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-4 accent-[var(--color-accent)]"
      />
      <span>
        {label}
        {hint && <span className="block text-xs text-zinc-500">{hint}</span>}
      </span>
    </label>
  );
}

const mb = (v: number, lang: Lang) =>
  v >= 1024
    ? `${(v / 1024).toLocaleString(locale(lang), { maximumFractionDigits: 1 })} ${gbUnit(lang)}`
    : `${v} ${lang === "fr" ? "Mo" : "MB"}`;

export function OptimizeModal({ instance, onClose }: { instance: Instance; onClose: () => void }) {
  const [report, setReport] = useState<InstanceReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [clean, setClean] = useState(true);
  const [options, setOptions] = useState(true);
  const [memory, setMemory] = useState(false);
  const [applying, setApplying] = useState(false);
  const [messages, setMessages] = useState<string[]>([]);
  const [linkError, setLinkError] = useState<string | null>(null);
  const { t, lang } = useI18n();
  const { bytes: formatBytes, err } = useFormat();

  const analyze = () => {
    setError(null);
    api
      .mcAnalyze(instance.id)
      .then((r) => {
        setReport(r);
        setMemory((m) => m && r.canApplyMemory);
      })
      .catch((e) => setError(err(e)));
  };
  useEffect(analyze, [instance.id]);

  const apply = () => {
    setApplying(true);
    setMessages([]);
    setError(null);
    api
      .mcApply(instance.id, { cleanJunk: clean, applyOptions: options, applyMemory: memory })
      .then((m) => {
        setMessages(m);
        analyze();
      })
      .catch((e) => setError(err(e)))
      .finally(() => setApplying(false));
  };

  const openLink = (url: string) => {
    setLinkError(null);
    api.openUrl(url).catch((e) => setLinkError(err(e)));
  };

  return (
    <Modal title={t("optimize.title", { name: instance.name })} onClose={onClose} wide>
      {error && <p role="alert" className="mb-4 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
      {!report && !error && (
        <div className="flex flex-col gap-3" aria-busy>
          <p className="text-sm text-zinc-400">{t("optimize.analyzing")}</p>
          {Array.from({ length: 4 }, (_, i) => <div key={i} className="h-16 animate-pulse rounded-xl bg-white/5" />)}
        </div>
      )}
      {report && <ReportView report={report} openLink={openLink} linkError={linkError} />}

      {report && (
        <div className="mt-6 border-t border-white/10 pt-4">
          <h3 className="dot mb-3 text-xs text-accent-2">{t("optimize.apply")}</h3>
          <div className="flex flex-col gap-2.5">
            <Check
              checked={clean}
              onChange={setClean}
              label={t("optimize.cleanJunk")}
              hint={report.junk.length ? t("optimize.toFree", { size: formatBytes(report.junk.reduce((s, j) => s + j.size, 0)) }) : t("optimize.nothingToClean")}
            />
            <Check
              checked={options}
              onChange={setOptions}
              label={t("optimize.applyOptions")}
              hint={report.options.length ? t("optimize.optionsChanged", { n: report.options.length }) : t("optimize.alreadyOptimal")}
            />
            <Check
              checked={memory}
              onChange={setMemory}
              disabled={!report.canApplyMemory}
              label={t("optimize.applyMemory", { size: mb(report.recommendedMemoryMb, lang) })}
              hint={
                report.canApplyMemory
                  ? undefined
                  : t("optimize.memoryUnavailable")
              }
            />
          </div>
          {messages.length > 0 && (
            <ul role="status" className="mt-4 flex flex-col gap-1 rounded-xl bg-accent-2/10 px-3 py-2 text-xs text-accent-2">
              {messages.map((m, i) => (
                <li key={i}>✓ {m}</li>
              ))}
            </ul>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className={buttonClass} onClick={onClose}>
              {t("common.close")}
            </button>
            <button
              type="button"
              className={primaryButtonClass}
              onClick={apply}
              disabled={applying || !(clean || options || memory)}
            >
              {applying ? t("optimize.applying") : t("optimize.apply")}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function ReportView({ report, openLink, linkError }: { report: InstanceReport; openLink: (url: string) => void; linkError: string | null }) {
  const { t, lang } = useI18n();
  const { bytes: formatBytes, backend } = useFormat();
  const heaviest = [...report.mods].sort((a, b) => b.size - a.size).slice(0, 5);
  const disabled = report.mods.filter((m) => !m.enabled).length;

  return (
    <div className="flex flex-col gap-4 text-sm">
      <Section title={t("minecraft.mods")}>
        <p className="text-zinc-300">
          {t("optimize.modCount", { n: report.mods.length })}{disabled > 0 && <span className="text-zinc-500"> · {t("optimize.disabledCount", { n: disabled })}</span>}
        </p>
        {heaviest.length > 0 && (
          <ul className="mt-2 flex flex-col gap-1 text-xs">
            {heaviest.map((m) => (
              <li key={m.file} className="flex justify-between gap-3">
                <span className={`truncate ${m.enabled ? "text-zinc-300" : "text-zinc-500 line-through"}`} title={m.file}>
                  {m.file}
                </span>
                <span className="shrink-0 text-zinc-500">{formatBytes(m.size)}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={t("optimize.perfMods")}>
        {report.perfPresent.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {report.perfPresent.map((p) => (
              <span key={p} className="rounded-full border border-accent-2/40 bg-accent-2/10 px-2.5 py-0.5 text-xs text-accent-2">
                ✓ {p}
              </span>
            ))}
          </div>
        )}
        {report.perfMissing.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-zinc-500">{t("optimize.missing")}</span>
            {report.perfMissing.map((p) => (
              <button
                key={p.name}
                type="button"
                onClick={() => openLink(p.url)}
                className="cursor-pointer rounded-full border border-white/15 px-2.5 py-0.5 text-xs text-zinc-200 hover:border-accent/60 hover:bg-accent/20"
              >
                {p.name} ↗
              </button>
            ))}
          </div>
        ) : (
          <p className="text-xs text-zinc-500">{t("optimize.noneMissing")}</p>
        )}
        {linkError && <p role="alert" className="mt-1 text-xs text-red-300">{linkError}</p>}
      </Section>

      {report.issues.length > 0 && (
        <Section title={t("optimize.issues")}>
          <ul className="flex flex-col gap-1 text-xs text-amber-300">
            {report.issues.map((issue, i) => (
              <li key={i}>⚠ {issue}</li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="options.txt">
        {!report.optionsFile ? (
          <p className="text-xs text-zinc-500">{t("optimize.noOptionsFile")}</p>
        ) : report.options.length === 0 ? (
          <p className="text-xs text-zinc-500">{t("optimize.optionsOk")}</p>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="text-zinc-500">
              <tr>
                <th className="pb-1 font-normal">{t("optimize.setting")}</th>
                <th className="pb-1 font-normal">{t("optimize.current")}</th>
                <th className="pb-1 font-normal">{t("optimize.recommended")}</th>
              </tr>
            </thead>
            <tbody>
              {report.options.map((o) => (
                <tr key={o.key} className="border-t border-white/5">
                  <td className="py-1 pr-3 text-zinc-300">{backend(`mcoption.${o.key}`, o.label)}</td>
                  <td className="py-1 pr-3 text-zinc-500">{o.current ?? "—"}</td>
                  <td className="py-1 text-accent-2">{o.recommended}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title={t("optimize.junk")}>
        {report.junk.length === 0 ? (
          <p className="text-xs text-zinc-500">{t("optimize.nothingToCleanDot")}</p>
        ) : (
          <ul className="flex flex-col gap-1 text-xs">
            {report.junk.map((j) => (
              <li key={j.path} className="flex justify-between gap-3" title={j.path}>
                <span className="truncate text-zinc-300">{backend(`mcjunk.${j.path.split(/[\\/]/).pop()?.replace(/^\./, "")}`, j.label)}</span>
                <span className="shrink-0 text-zinc-500">{formatBytes(j.size)}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={t("optimize.memory")}>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
          <dt className="text-zinc-500">{t("optimize.currentMemory")}</dt>
          <dd className="text-zinc-300">{report.memoryMb ? mb(report.memoryMb, lang) : t("optimize.memoryDefault")}</dd>
          <dt className="text-zinc-500">{t("optimize.recommendedMemory")}</dt>
          <dd className="text-accent-2">{mb(report.recommendedMemoryMb, lang)}</dd>
          <dt className="text-zinc-500">{t("optimize.currentFlags")}</dt>
          <dd className="break-all font-mono text-[11px] text-zinc-400 select-text">{report.jvmArgs || t("optimize.none")}</dd>
          <dt className="text-zinc-500">{t("optimize.recommendedFlags")}</dt>
          <dd className="break-all font-mono text-[11px] text-accent-2/90 select-text">{report.recommendedJvmArgs}</dd>
        </dl>
      </Section>
    </div>
  );
}
