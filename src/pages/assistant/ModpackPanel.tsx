import { useEffect, useState } from "react";
import { modpackApi, type InstallReport, type ModpackPlan, type ModpackProgress, type Proposal } from "../../lib/aiApi";
import { errorText } from "../../lib/api";
import { useI18n } from "../../lib/i18n";

export type Loader = "fabric" | "neoforge" | "quilt";
export const LOADERS: Loader[] = ["fabric", "neoforge", "quilt"];
const VERSIONS = ["1.21.4", "1.21.1", "1.20.6", "1.20.4", "1.20.1", "1.19.4", "1.18.2", "1.16.5"];
const CONFIG_KEY = "aiMcConfig";

export interface McConfig {
  version: string;
  loader: Loader;
  folder: string | null;
}

export const validVersion = (v: string) => /^\d{1,3}\.\d{1,3}(\.\d{1,3})?$/.test(v);

export function loadMcConfig(): McConfig {
  try {
    const c = JSON.parse(localStorage.getItem(CONFIG_KEY) ?? "{}");
    return {
      version: typeof c.version === "string" && validVersion(c.version) ? c.version : "1.21.1",
      loader: LOADERS.includes(c.loader) ? c.loader : "fabric",
      folder: typeof c.folder === "string" ? c.folder : null,
    };
  } catch {
    return { version: "1.21.1", loader: "fabric", folder: null };
  }
}

export function saveMcConfig(c: McConfig) {
  localStorage.setItem(CONFIG_KEY, JSON.stringify(c));
}

/** Version, chargeur et dossier cible du modpack. */
export function ModpackConfig({ value, onChange }: { value: McConfig; onChange: (c: McConfig) => void }) {
  const { t } = useI18n();
  const pick = () =>
    modpackApi
      .pickFolder()
      .then((f) => f && onChange({ ...value, folder: f }))
      .catch(() => {});
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-white/10 px-4 pt-3 text-xs text-zinc-300">
      <label className="flex items-center gap-2">
        {t("mc.version")}
        <input
          list="mc-versions"
          value={value.version}
          onChange={(e) => onChange({ ...value, version: e.target.value.trim() })}
          aria-invalid={!validVersion(value.version)}
          className={`w-24 rounded-lg border bg-zinc-900 px-2 py-1 text-zinc-100 ${validVersion(value.version) ? "border-white/10" : "border-red-400/60"}`}
        />
        <datalist id="mc-versions">
          {VERSIONS.map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
      </label>
      <div className="flex items-center gap-2" role="group" aria-label={t("mc.loader")}>
        {t("mc.loader")}
        {LOADERS.map((l) => (
          <button
            key={l}
            type="button"
            aria-pressed={value.loader === l}
            onClick={() => onChange({ ...value, loader: l })}
            className={`cursor-pointer rounded-full border px-2.5 py-1 capitalize transition-colors ${
              value.loader === l ? "border-accent/60 bg-accent/20 text-white" : "border-white/10 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {l === "neoforge" ? "NeoForge" : l}
          </button>
        ))}
      </div>
      <div className="flex min-w-0 items-center gap-2">
        <button type="button" onClick={pick} className="cursor-pointer rounded-lg border border-white/10 px-2.5 py-1 hover:border-accent/40">
          {t("mc.pickFolder")}
        </button>
        <span className="truncate text-zinc-500" title={value.folder ?? undefined}>
          {value.folder ?? t("mc.noFolder")}
        </span>
      </div>
    </div>
  );
}

const btn = "cursor-pointer rounded-lg border px-3 py-1.5 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40";

/** Carte affichée sous la réponse de l'IA : résolution Modrinth, test, installation. */
export function ModpackCard({ json, config, onFolder }: { json: string; config: McConfig; onFolder: (f: string) => void }) {
  const { t } = useI18n();
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [plan, setPlan] = useState<ModpackPlan | null>(null);
  const [issues, setIssues] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<"resolve" | "install" | null>(null);
  const [progress, setProgress] = useState<ModpackProgress | null>(null);
  const [report, setReport] = useState<InstallReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    modpackApi.parse(json).then(setProposal).catch((e) => setError(errorText(e)));
  }, [json]);

  const mb = (n: number) => t("mc.mb", { n: (n / 1048576).toFixed(1) });
  const run = <T,>(kind: "resolve" | "install", job: () => Promise<T>, done: (v: T) => void) => {
    setBusy(kind);
    setError(null);
    job()
      .then(done)
      .catch((e) => setError(errorText(e)))
      .finally(() => setBusy(null));
  };

  const resolve = () =>
    proposal &&
    run(
      "resolve",
      () => modpackApi.resolve(config.version, config.loader, proposal.mods),
      (p) => {
        setPlan(p);
        setIssues(null);
        setReport(null);
      },
    );

  const test = () => plan && modpackApi.check(plan).then(setIssues).catch((e) => setError(errorText(e)));

  const install = async () => {
    if (!plan) return;
    const folder = config.folder ?? (await modpackApi.pickFolder().catch(() => null));
    if (!folder) return;
    onFolder(folder);
    run("install", () => modpackApi.install(plan, folder, setProgress), setReport);
  };

  const hardMissing = plan?.missing.filter((m) => !m.optional) ?? [];
  const staleConfig = plan && (plan.mcVersion !== config.version || plan.loader !== config.loader);

  return (
    <div className="mt-3 rounded-2xl border border-accent/30 bg-accent/[0.06] p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-medium text-zinc-100">{proposal?.name ? t("mc.proposed", { name: proposal.name }) : t("mc.proposedNoName")}</div>
        {proposal && <span className="text-xs text-zinc-400">{t("mc.modsCount", { n: proposal.mods.length })}</span>}
      </div>

      {!plan && proposal && (
        <ul className="mt-2 grid gap-x-4 gap-y-1 text-xs text-zinc-300 sm:grid-cols-2">
          {proposal.mods.map((m) => (
            <li key={m.slug} className="truncate" title={m.why}>
              <span className="text-zinc-100">{m.slug}</span>
              {m.why && <span className="text-zinc-500"> · {m.why}</span>}
            </li>
          ))}
        </ul>
      )}

      {plan && (
        <>
          <ul className="mt-3 max-h-64 divide-y divide-white/5 overflow-y-auto rounded-xl border border-white/10 text-xs">
            {plan.mods.map((m) => (
              <li key={m.projectId} className="flex items-center justify-between gap-3 px-3 py-1.5">
                <span className="min-w-0 truncate">
                  <span className="text-zinc-100">{m.title}</span> <span className="text-zinc-500">{m.version}</span>
                  <span className="ml-2 rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] text-zinc-300">
                    {m.reason === "dependency" && m.requiredBy ? t("mc.requiredBy", { name: m.requiredBy }) : t(`mc.reason.${m.reason}` as "mc.reason.ai")}
                  </span>
                </span>
                <span className="shrink-0 text-zinc-400">{mb(m.size)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-zinc-300">{t("mc.total", { count: plan.mods.length, size: mb(plan.totalSize) })}</p>
          {plan.missing.length > 0 && (
            <div className="mt-2 text-xs">
              {hardMissing.length > 0 && <div className="text-amber-300">{t("mc.missing")}</div>}
              {plan.missing.map((m) => (
                <div key={m.slug} className={m.optional ? "text-zinc-500" : "text-amber-200/90"}>
                  {m.slug} — {m.reason}
                  {m.optional && ` (${t("mc.optionalSkipped")})`}
                </div>
              ))}
            </div>
          )}
          {issues && (
            <div className={`mt-2 rounded-lg px-3 py-2 text-xs ${issues.length ? "bg-red-500/10 text-red-200" : "bg-emerald-500/10 text-emerald-200"}`} role="status">
              {issues.length === 0 ? t("mc.testOk") : [t("mc.testIssues"), ...issues].map((l, i) => <div key={i}>{l}</div>)}
            </div>
          )}
          {staleConfig && <p className="mt-2 text-xs text-amber-300">{t("mc.stale", { version: plan.mcVersion, loader: plan.loader })}</p>}
        </>
      )}

      {error && (
        <p className="mt-2 text-xs whitespace-pre-wrap text-red-300" role="alert">
          {error}
        </p>
      )}
      {busy === "install" && progress && (
        <p className="mt-2 text-xs text-zinc-300" role="status">
          {t("mc.installing", { index: progress.index, total: progress.total, name: progress.name })}
        </p>
      )}
      {report && (
        <div className="mt-2 rounded-lg bg-white/5 px-3 py-2 text-xs text-zinc-200" role="status">
          <div>{t("mc.done", { written: report.written.length, skipped: report.skipped.length, failed: report.failed.length })}</div>
          <div className="text-zinc-400">{t("mc.doneWhere", { dir: report.modsDir })}</div>
          {report.failed.map((f) => (
            <div key={f} className="text-red-300">
              {f}
            </div>
          ))}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!plan || staleConfig ? (
          <button type="button" onClick={resolve} disabled={!proposal || busy !== null || !validVersion(config.version)} className={`${btn} border-accent/50 bg-accent/20 text-white hover:bg-accent/30`}>
            {busy === "resolve" ? t("mc.resolving") : t("mc.resolve")}
          </button>
        ) : (
          <>
            <button type="button" onClick={test} disabled={busy !== null} className={`${btn} border-white/15 text-zinc-200 hover:border-accent/40`}>
              {t("mc.test")}
            </button>
            <button
              type="button"
              onClick={install}
              disabled={busy !== null || plan.mods.length === 0}
              className={`${btn} border-accent/50 bg-accent/20 text-white hover:bg-accent/30`}
            >
              {busy === "install" ? t("mc.installingShort") : config.folder ? t("mc.install", { folder: config.folder }) : t("mc.installPick")}
            </button>
          </>
        )}
      </div>
      <p className="mt-2 text-[11px] text-zinc-500">{t("mc.safety")}</p>
    </div>
  );
}
