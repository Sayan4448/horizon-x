import { useEffect, useState, type ReactNode } from "react";
import { api, type Provider, type Settings } from "../../lib/api";
import { aiApi, errorHint, type CliStatus, type InstallPlan, type PullProgress, type Recommended } from "../../lib/aiApi";
import { buttonClass, primaryButtonClass } from "../../components/PageHeader";
import { useFormat } from "../../components/format";
import { useI18n, type MessageKey } from "../../lib/i18n";

type Status<T> = { state: "idle" } | { state: "running" } | { state: "ok"; value: T } | { state: "error"; message: string };
const IDLE = { state: "idle" } as const;

interface Props {
  provider: Provider;
  /** Des images sont jointes : les modèles qui les lisent passent devant. */
  vision: boolean;
  onClose: () => void;
  /** Fournisseurs ou réglages modifiés : l'Assistant les relit. */
  onChanged: (settings?: Settings) => void;
}

const TOOL_LABEL: Record<InstallPlan["tool"], string> = { winget: "winget (Microsoft)", npm: "npm (Node.js)", pip: "pip (Python)" };

/** Erreur d'un fournisseur : explication traduite (clé, quota, réseau) puis message brut. */
export function ProviderError({ message, children }: { message: string; children?: ReactNode }) {
  const { t } = useI18n();
  const hint = errorHint(message);
  return (
    <div className="rounded-xl border border-red-400/20 bg-red-500/10 px-3 py-2" role="alert">
      {hint && <div className="text-xs font-medium text-red-200">{t(hint)}</div>}
      <p className="mt-0.5 text-[11px] break-words whitespace-pre-wrap text-red-300">{message}</p>
      {children}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-5">
      <h3 className="dot mb-2 text-[11px] text-zinc-500">{title}</h3>
      {children}
    </section>
  );
}

/** Panneau « installer / configurer » d'un fournisseur IA. */
export function ProviderSetup({ provider, vision, onClose, onChanged }: Props) {
  const { t } = useI18n();
  const { err } = useFormat();
  const id = provider.id;
  const [plan, setPlan] = useState<InstallPlan | null | undefined>(undefined);
  const [install, setInstall] = useState<Status<string>>(IDLE);
  const [cli, setCli] = useState<CliStatus | null>(null);
  const [loginOpened, setLoginOpened] = useState(false);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [url, setUrl] = useState("");
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [key, setKey] = useState("");
  const [models, setModels] = useState<Status<Recommended[]>>(IDLE);
  const [freeModel, setFreeModel] = useState("");
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [pull, setPull] = useState<Status<null> & { progress?: PullProgress }>(IDLE);
  const [test, setTest] = useState<Status<string>>(IDLE);
  const [saveError, setSaveError] = useState<string | null>(null);

  const urlField = id === "ollama" ? "ollamaUrl" : id === "lmstudio" ? "lmstudioUrl" : null;
  const model = settings?.aiModels[id] ?? "";

  const loadCli = () => aiApi.cliStatus(id).then(setCli).catch(() => setCli(null));
  const loadModels = () => {
    setModels({ state: "running" });
    aiApi
      .recommended(id, vision)
      .then((value) => setModels({ state: "ok", value }))
      .catch((e) => setModels({ state: "error", message: err(e) }));
  };

  useEffect(() => {
    aiApi.installPlan(id).then(setPlan).catch(() => setPlan(null));
    api
      .getSettings()
      .then((s) => {
        setSettings(s);
        setFreeModel(s.aiModels[id] ?? "");
        if (urlField) setUrl(s[urlField]);
      })
      .catch(() => {});
    if (provider.group === "cli") loadCli();
    if (provider.group === "cloud") api.secretStatus().then((s) => setHasKey(!!s[id])).catch(() => setHasKey(null));
    if (id === "ollama") aiApi.pullSuggestion().then(setSuggestion).catch(() => {});
  }, [id]);

  // Liste des modèles : dès que le fournisseur répond (installé, lancé, clé saisie).
  useEffect(() => {
    if (provider.available) loadModels();
  }, [id, provider.available, vision]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  const save = (next: Settings) =>
    api
      .saveSettings(next)
      .then(() => {
        setSettings(next);
        setSaveError(null);
        onChanged(next);
      })
      .catch((e) => setSaveError(err(e)));

  const chooseModel = (m: string) => {
    if (!settings) return;
    const aiModels = { ...settings.aiModels };
    if (m.trim()) aiModels[id] = m.trim();
    else delete aiModels[id];
    setFreeModel(m.trim());
    save({ ...settings, aiModels });
  };

  const runInstall = () => {
    setInstall({ state: "running" });
    aiApi
      .install(id)
      .then((r) => {
        setInstall(r.ok ? { state: "ok", value: r.output } : { state: "error", message: r.output });
        if (r.ok) {
          onChanged();
          if (provider.group === "cli") loadCli();
        }
      })
      .catch((e) => setInstall({ state: "error", message: err(e) }));
  };

  const saveKey = (value: string) =>
    api
      .setSecret(id, value)
      .then(() => {
        setHasKey(!!value);
        setKey("");
        setSaveError(null);
        onChanged();
      })
      .catch((e) => setSaveError(err(e)));

  const runPull = (name: string) => {
    setPull({ state: "running" });
    aiApi
      .pull(name, (progress) => setPull({ state: "running", progress }))
      .then(() => {
        setPull({ state: "ok", value: null });
        onChanged();
        loadModels();
      })
      .catch((e) => setPull({ state: "error", message: err(e) }));
  };

  const runTest = () => {
    setTest({ state: "running" });
    aiApi
      .test(id)
      .then((r) => setTest({ state: "ok", value: t("assistant.setup.testOk", { ms: r.ms, reply: r.reply }) }))
      .catch((e) => setTest({ state: "error", message: err(e) }));
  };

  const installed = provider.group === "cli" ? !!cli?.path : provider.available;
  const showInstall = plan && !provider.available && !(provider.group === "cli" && cli?.path);
  const pct = pull.state === "running" && pull.progress?.total ? Math.round(((pull.progress.completed ?? 0) / pull.progress.total) * 100) : null;
  const inputClass = "w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white focus:border-accent/60 focus:outline-none";

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-6 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal aria-label={provider.label} className="glass max-h-[85vh] w-full max-w-lg animate-rise overflow-y-auto rounded-3xl bg-zinc-950/95 p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="dot text-lg text-white">{showInstall ? t("assistant.setup.installTitle", { name: provider.label }) : provider.label}</h2>
            <p className="mt-1 text-xs text-zinc-500">{provider.detail}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={t("assistant.setup.close")} className="cursor-pointer rounded-lg px-2 text-lg text-zinc-400 hover:text-white">
            ×
          </button>
        </div>

        {showInstall && (
          <Section title={t("assistant.setup.install")}>
            <p className="text-sm text-zinc-300">{t("assistant.setup.installExplain", { name: provider.label, tool: TOOL_LABEL[plan.tool], package: plan.package })}</p>
            <code className="mt-2 block rounded-lg bg-black/40 px-3 py-2 text-[11px] break-all text-zinc-300">{plan.command}</code>
            {provider.group === "local" && <p className="mt-2 text-xs text-zinc-500">{t(id === "lmstudio" ? "assistant.setup.lmstudioServer" : "assistant.setup.ollamaRunning")}</p>}
            {!plan.toolFound && <p className="mt-2 text-xs text-amber-300/90">{t(`assistant.setup.toolMissing.${plan.tool}` as MessageKey)}</p>}
            <div className="mt-3 flex items-center gap-3">
              <button type="button" className={primaryButtonClass} disabled={!plan.toolFound || install.state === "running"} onClick={runInstall}>
                {install.state === "running" ? t("assistant.setup.installing") : t("assistant.setup.installConfirm")}
              </button>
              <button type="button" className={buttonClass} onClick={onClose}>
                {t("assistant.setup.cancel")}
              </button>
            </div>
            {install.state === "running" && <p className="mt-2 text-xs text-zinc-400" role="status">{t("assistant.setup.installWait")}</p>}
            {install.state === "error" && (
              <div className="mt-3">
                <ProviderError message={install.message}>
                  <div className="mt-1 text-xs text-red-200">{t("assistant.setup.installFailed")}</div>
                </ProviderError>
              </div>
            )}
          </Section>
        )}
        {install.state === "ok" && <p className="mt-3 text-sm text-accent-2" role="status">{t("assistant.setup.installed", { name: provider.label })}</p>}

        {provider.group === "cli" && cli?.path && (
          <Section title={t("assistant.setup.connection")}>
            <p className="text-xs break-all text-zinc-400">
              {cli.version ?? "?"} · {cli.path}
            </p>
            <p className={`mt-1 text-sm ${cli.loggedIn ? "text-accent-2" : "text-amber-300/90"}`}>
              {t(cli.loggedIn === true ? "assistant.setup.loggedIn" : cli.loggedIn === false ? "assistant.setup.loggedOut" : "assistant.setup.loginUnknown")}
            </p>
            {id === "aider" && <p className="mt-1 text-xs text-zinc-500">{t("assistant.setup.aiderKeys")}</p>}
            <div className="mt-2 flex gap-2">
              {cli.canLogin && (
                <button
                  type="button"
                  className={buttonClass}
                  onClick={() =>
                    aiApi
                      .login(id)
                      .then(() => setLoginOpened(true))
                      .catch((e) => setSaveError(err(e)))
                  }
                >
                  {t("assistant.setup.login")}
                </button>
              )}
              <button type="button" className={buttonClass} onClick={loadCli}>
                {t("assistant.setup.refresh")}
              </button>
            </div>
            {loginOpened && <p className="mt-2 text-xs text-zinc-400">{t("assistant.setup.loginOpened")}</p>}
          </Section>
        )}

        {urlField && settings && (
          <Section title={t("assistant.setup.url")}>
            <div className="flex gap-2">
              <input className={inputClass} value={url} onChange={(e) => setUrl(e.target.value)} aria-label={t("assistant.setup.url")} spellCheck={false} />
              <button type="button" className={buttonClass} disabled={!url.trim() || url === settings[urlField]} onClick={() => save({ ...settings, [urlField]: url.trim().replace(/\/+$/, "") })}>
                {t("assistant.setup.save")}
              </button>
            </div>
          </Section>
        )}

        {provider.group === "cloud" && (
          <Section title={t("assistant.setup.apiKey")}>
            <p className={`text-sm ${hasKey ? "text-accent-2" : "text-zinc-400"}`}>{t(hasKey ? "assistant.setup.keySaved" : "assistant.setup.keyMissing")}</p>
            <div className="mt-2 flex gap-2">
              <input type="password" className={inputClass} value={key} onChange={(e) => setKey(e.target.value)} placeholder={t("assistant.setup.keyPlaceholder")} aria-label={t("assistant.setup.apiKey")} autoComplete="off" />
              <button type="button" className={buttonClass} disabled={!key.trim()} onClick={() => saveKey(key.trim())}>
                {t("assistant.setup.save")}
              </button>
            </div>
            <div className="mt-2 flex gap-2">
              <button type="button" className={buttonClass} onClick={() => aiApi.openKeyPage(id).catch((e) => setSaveError(err(e)))}>
                {t("assistant.setup.getKey")}
              </button>
              {hasKey && (
                <button type="button" className={buttonClass} onClick={() => saveKey("")}>
                  {t("assistant.setup.deleteKey")}
                </button>
              )}
            </div>
            <p className="mt-2 text-[11px] text-zinc-500">{t("assistant.setup.keyStorage")}</p>
          </Section>
        )}

        {installed && (
          <Section title={t("assistant.setup.model")}>
            {provider.group === "cli" ? (
              <div className="flex gap-2">
                <input className={inputClass} list={`models-${id}`} value={freeModel} onChange={(e) => setFreeModel(e.target.value)} placeholder={t("assistant.defaultModel")} aria-label={t("assistant.setup.model")} spellCheck={false} />
                <datalist id={`models-${id}`}>{models.state === "ok" && models.value.map((m) => <option key={m.model} value={m.model} />)}</datalist>
                <button type="button" className={buttonClass} disabled={freeModel.trim() === model} onClick={() => chooseModel(freeModel)}>
                  {t("assistant.setup.save")}
                </button>
              </div>
            ) : (
              <>
                {models.state === "running" && <p className="text-xs text-zinc-500">{t("assistant.loadingModels")}</p>}
                {models.state === "error" && <ProviderError message={models.message} />}
                {models.state === "ok" && (
                  <div className="max-h-56 overflow-y-auto rounded-xl border border-white/10">
                    {[{ model: "", reasons: [], sizeGb: null, recommended: false } as Recommended, ...models.value].map((m) => (
                      <button
                        key={m.model || "-"}
                        type="button"
                        onClick={() => chooseModel(m.model)}
                        className={`flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors ${m.model === model ? "bg-accent/15 text-white" : "text-zinc-300 hover:bg-white/5"}`}
                      >
                        <span className="min-w-0 flex-1 truncate">{m.model || t("assistant.defaultModel")}</span>
                        {m.reasons.map((r) => (
                          <span key={r} className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] ${r === "tooBig" ? "bg-red-500/15 text-red-300" : "bg-accent-2/15 text-accent-2"}`}>
                            {t(`assistant.reason.${r}` as MessageKey, { gb: m.sizeGb ?? 0 })}
                          </span>
                        ))}
                      </button>
                    ))}
                  </div>
                )}
                {models.state === "ok" && models.value.length === 0 && <p className="mt-2 text-xs text-zinc-500">{t("assistant.setup.noModels")}</p>}
              </>
            )}
          </Section>
        )}

        {id === "ollama" && suggestion && (
          <Section title={t("assistant.setup.pullTitle")}>
            <p className="text-sm text-zinc-300">{t("assistant.setup.pullExplain", { model: suggestion })}</p>
            <button type="button" className={`${buttonClass} mt-2`} disabled={pull.state === "running"} onClick={() => runPull(suggestion)}>
              {pull.state === "running" ? t("assistant.setup.pulling") : t("assistant.setup.pull", { model: suggestion })}
            </button>
            {pull.state === "running" && (
              <div className="mt-2" role="status">
                <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full bg-accent transition-[width]" style={{ width: `${pct ?? 0}%` }} />
                </div>
                <p className="mt-1 text-[11px] text-zinc-500">
                  {pull.progress?.status ?? ""}
                  {pct !== null && ` · ${pct} %`}
                </p>
              </div>
            )}
            {pull.state === "ok" && <p className="mt-2 text-xs text-accent-2">{t("assistant.setup.pulled", { model: suggestion })}</p>}
            {pull.state === "error" && (
              <div className="mt-2">
                <ProviderError message={pull.message} />
              </div>
            )}
          </Section>
        )}

        {(provider.available || install.state === "ok") && (
          <Section title={t("assistant.setup.test")}>
            <button type="button" className={buttonClass} disabled={test.state === "running"} onClick={runTest}>
              {test.state === "running" ? t("assistant.setup.testing") : test.state === "error" ? t("assistant.retry") : t("assistant.setup.testButton")}
            </button>
            {test.state === "ok" && <p className="mt-2 text-xs break-words text-accent-2">{test.value}</p>}
            {test.state === "error" && (
              <div className="mt-2">
                <ProviderError message={test.message} />
              </div>
            )}
          </Section>
        )}

        {saveError && (
          <div className="mt-4">
            <ProviderError message={saveError} />
          </div>
        )}
      </div>
    </div>
  );
}
