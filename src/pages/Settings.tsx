import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, type Provider, type Settings as SettingsData } from "../lib/api";
import { PageHeader, buttonClass, primaryButtonClass } from "../components/PageHeader";
import { Switch } from "../components/Switch";
import { Tabs } from "./library/shared";
import { useFormat } from "../components/format";
import { useI18n, type Lang } from "../lib/i18n";
import { ThemePicker } from "../components/ThemePicker";
import { glassEnabled, setGlass } from "../lib/theme";
import { getVersion } from "@tauri-apps/api/app";
import { motionPref, setMotionPref, systemPrefersReduced, useIndicator, type MotionPref } from "../lib/motion";
import { play, setSfxEnabled, setSfxVolume, sfxEnabled, sfxVolume } from "../lib/sfx";

const KEY_PROVIDERS: { id: string; label: string; url: string }[] = [
  { id: "groq", label: "Groq", url: "console.groq.com" },
  { id: "openrouter", label: "OpenRouter", url: "openrouter.ai/keys" },
  { id: "mistral", label: "Mistral AI", url: "console.mistral.ai" },
  { id: "deepseek", label: "DeepSeek", url: "platform.deepseek.com" },
  { id: "xai", label: "Grok (xAI)", url: "console.x.ai" },
];

const SECTIONS = ["general", "safety", "paths", "ai", "about"] as const;

const LANGS: { id: Lang; label: string }[] = [
  { id: "fr", label: "Français" },
  { id: "en", label: "English" },
  { id: "ja", label: "日本語" },
];

export function Settings({ onRestartWizard }: { onRestartWizard: () => void }) {
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [providers, setProviders] = useState<Provider[] | null>(null);
  const [secrets, setSecrets] = useState<Record<string, boolean>>({});
  const [section, setSection] = useState<(typeof SECTIONS)[number]>("general");
  const saveTimer = useRef<number | undefined>(undefined);
  const { t, lang, setLang } = useI18n();
  const [version, setVersion] = useState("…");
  const [glass, setGlassState] = useState(glassEnabled);
  useEffect(() => void getVersion().then(setVersion, () => {}), []);
  const { err } = useFormat();
  const [sectionsRef, sectionPill] = useIndicator<HTMLElement>(settings && section);
  const [langRef, langPill] = useIndicator<HTMLDivElement>(settings && section + lang);
  // Réglages propres à l'interface : stockés dans le navigateur, pas dans settings.json.
  const [motion, setMotion] = useState(motionPref);
  const [sounds, setSounds] = useState(sfxEnabled);
  const [volume, setVolume] = useState(sfxVolume);

  useEffect(() => {
    api.getSettings().then(setSettings).catch((e) => setStatus({ ok: false, text: err(e) }));
    api.secretStatus().then(setSecrets).catch(() => {});
    api.aiProviders().then(setProviders).catch(() => setProviders([]));
  }, []);

  /** Modifie un réglage et l'enregistre (regroupé pour la frappe au clavier). */
  const update = (patch: Partial<SettingsData>) => {
    if (!settings) return;
    const next = { ...settings, ...patch };
    setSettings(next);
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      api
        .saveSettings(next)
        .then(() => setStatus({ ok: true, text: t("settings.saved") }))
        .catch((e) => setStatus({ ok: false, text: err(e) }));
    }, 400);
  };

  if (!settings)
    return status ? (
      <p className="glass rounded-xl px-4 py-3 text-sm text-red-300">{status.text}</p>
    ) : (
      <div className="glass h-64 animate-pulse rounded-3xl" />
    );

  return (
    <div className="animate-rise">
      <PageHeader title={t("settings.title")} counter={t("settings.autosave")}>
        {status && <span className={`dot text-xs ${status.ok ? "text-accent-2" : "text-red-300"}`}>{status.text}</span>}
      </PageHeader>

      <div className="grid grid-cols-[200px_1fr] gap-6">
        <nav ref={sectionsRef} className="relative flex flex-col gap-1 self-start" aria-label={t("settings.sections")}>
          <span aria-hidden style={sectionPill} className="liquid absolute top-0 left-0 rounded-xl bg-white/10" />
          {SECTIONS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSection(s)}
              aria-current={section === s ? "true" : undefined}
              data-active={section === s}
              data-sfx="switch"
              className={`relative cursor-pointer rounded-xl px-3 py-2 text-left text-sm transition-colors duration-300 ${
                section === s ? "text-white" : "text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
              }`}
            >
              {t(`settings.section.${s}`)}
            </button>
          ))}
        </nav>

        <div key={section} className="flex animate-rise flex-col gap-3">
          {section === "general" && (
            <>
              <Card>
                <h3 className="text-sm font-medium text-white">{t("theme.title")}</h3>
                <div className="mt-3"><ThemePicker /></div>
              </Card>
              <Row title={t("glass.title")} desc={t("glass.desc")}>
                <Switch checked={glass} onChange={(v) => (setGlass(v), setGlassState(v))} label={t("glass.title")} />
              </Row>
              <Row title={t("settings.language")} desc={t("settings.languageDesc")}>
                <div ref={langRef} role="group" aria-label={t("settings.language")} className="glass relative flex shrink-0 rounded-xl p-1">
                  <span aria-hidden style={langPill} className="liquid absolute top-0 left-0 rounded-lg bg-white/10" />
                  {LANGS.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      lang={l.id}
                      onClick={() => setLang(l.id)}
                      aria-pressed={lang === l.id}
                      data-active={lang === l.id}
                      data-sfx="switch"
                      className={`relative cursor-pointer rounded-lg px-3 py-1 text-xs transition-colors duration-300 ${
                        lang === l.id ? "text-white" : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
              </Row>
              <Row
                title={t("settings.motion")}
                desc={`${t("settings.motionDesc")}${systemPrefersReduced() ? ` ${t("settings.motionSystemReduced")}` : ""}`}
              >
                <div className="shrink-0">
                  <Tabs<MotionPref>
                    label={t("settings.motion")}
                    value={motion}
                    onChange={(v) => {
                      setMotionPref(v);
                      setMotion(v);
                    }}
                    items={[
                      { id: "system", label: t("settings.motionSystem") },
                      { id: "full", label: t("settings.motionFull") },
                      { id: "reduced", label: t("settings.motionReduced") },
                    ]}
                  />
                </div>
              </Row>
              <Row title={t("settings.sounds")} desc={t("settings.soundsDesc")}>
                <Switch
                  checked={sounds}
                  onChange={(v) => {
                    setSfxEnabled(v);
                    setSounds(v);
                  }}
                  label={t("settings.sounds")}
                />
              </Row>
              <Row title={t("settings.volume")} desc={t("settings.volumeDesc")}>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={volume}
                  disabled={!sounds}
                  onChange={(e) => {
                    setSfxVolume(Number(e.target.value));
                    setVolume(Number(e.target.value));
                  }}
                  onPointerUp={() => play("click")}
                  onKeyUp={() => play("click")}
                  aria-label={t("settings.volume")}
                  aria-valuetext={t("common.percent", { value: Math.round(volume * 100) })}
                  className="w-40 shrink-0 cursor-pointer accent-[var(--color-accent)] disabled:cursor-not-allowed disabled:opacity-40"
                />
              </Row>
              <Row title={t("settings.tray")} desc={t("settings.trayDesc")}>
                <Switch checked={settings.minimizeToTray} onChange={(v) => update({ minimizeToTray: v })} label={t("settings.tray")} />
              </Row>
              <Row title={t("settings.startWithWindows")} desc={t("settings.startWithWindowsDesc")}>
                <Switch checked={settings.startWithWindows} onChange={(v) => update({ startWithWindows: v })} label={t("settings.startWithWindows")} />
              </Row>
              <Row title={t("settings.boostOnLaunch")} desc={t("settings.boostOnLaunchDesc")}>
                <Switch checked={settings.boostOnLaunch} onChange={(v) => update({ boostOnLaunch: v })} label={t("settings.boostOnLaunch")} />
              </Row>
              <Card>
                <h3 className="text-sm font-medium text-white">{t("settings.boostProcesses")}</h3>
                <p className="mt-1 text-xs text-zinc-400">
                  {t("settings.boostProcessesBefore")} <code className="text-accent-2">OneDrive.exe</code>
                  {t("settings.boostProcessesAfter")}
                </p>
                <textarea
                  value={settings.boostCloseProcesses.join("\n")}
                  onChange={(e) => update({ boostCloseProcesses: e.target.value.split("\n").map((l) => l.trim()) })}
                  onBlur={() => update({ boostCloseProcesses: settings.boostCloseProcesses.filter(Boolean) })}
                  rows={4}
                  spellCheck={false}
                  aria-label={t("settings.boostProcesses")}
                  className="mt-3 w-full resize-y rounded-xl border border-white/10 bg-black/30 px-3 py-2 font-mono text-xs text-zinc-200 focus:border-accent/60 focus:outline-none"
                />
              </Card>
              <Row title={t("settings.autoUpdate")} desc={t("settings.autoUpdateDesc")}>
                <Switch checked={settings.autoUpdateSilent} onChange={(v) => update({ autoUpdateSilent: v })} label={t("settings.autoUpdate")} />
              </Row>
              <Row title={t("settings.wizard")} desc={t("settings.wizardDesc")}>
                <button type="button" className={buttonClass} onClick={onRestartWizard}>
                  {t("settings.wizardRestart")}
                </button>
              </Row>
            </>
          )}

          {section === "safety" && (
            <>
              <Row title={t("settings.autoRestore")} desc={t("settings.autoRestoreDesc")}>
                <Switch checked={settings.restorePointBeforeChanges} onChange={(v) => update({ restorePointBeforeChanges: v })} label={t("settings.autoRestore")} />
              </Row>
              <Row title={t("settings.backup")} desc={t("settings.backupDesc")}>
                <Switch checked={settings.backupGameFiles} onChange={(v) => update({ backupGameFiles: v })} label={t("settings.backup")} />
              </Row>
              <RestorePointNow />
            </>
          )}

          {section === "paths" && (
            <>
              <p className="text-xs text-zinc-500">
                {t("settings.pathsHint")}
              </p>
              <PathRow id="steam" label="Steam" placeholder={t("settings.steamDetected")} settings={settings} update={update} />
            </>
          )}

          {section === "ai" && (
            <>
              <Card>
                <h3 className="text-sm font-medium text-white">{t("settings.providers")}</h3>
                <p className="mt-1 text-xs text-zinc-400">
                  {t("settings.providersDesc")}
                </p>
                <ul className="mt-3 grid grid-cols-1 gap-2 xl:grid-cols-2">
                  {providers === null && <li className="text-xs text-zinc-500">{t("settings.detecting")}</li>}
                  {providers?.map((p) => (
                    <li key={p.id} className="flex items-start gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
                      <span className={`mt-1.5 size-1.5 shrink-0 rounded-full ${p.available ? "bg-accent-2" : "bg-zinc-600"}`} />
                      <span className="min-w-0">
                        <span className="text-sm text-white">{p.label}</span>
                        <span className="dot ml-2 text-[9px] text-zinc-500">{p.group}</span>
                        <span className="block truncate text-xs text-zinc-500" title={p.detail}>
                          {p.detail}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>

              <Card>
                <h3 className="text-sm font-medium text-white">{t("settings.apiKeys")}</h3>
                <p className="mt-1 text-xs text-zinc-400">
                  {t("settings.apiKeysDesc")}
                </p>
                <div className="mt-3 flex flex-col gap-2">
                  {KEY_PROVIDERS.map((p) => (
                    <KeyRow key={p.id} provider={p} saved={!!secrets[p.id]} onSaved={(v) => setSecrets((s) => ({ ...s, [p.id]: v }))} />
                  ))}
                </div>
              </Card>

              <Card>
                <h3 className="text-sm font-medium text-white">{t("settings.localModels")}</h3>
                <div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-2">
                  <Field label={t("settings.url", { name: "Ollama" })} value={settings.ollamaUrl} onChange={(v) => update({ ollamaUrl: v })} />
                  <Field label={t("settings.url", { name: "LM Studio" })} value={settings.lmstudioUrl} onChange={(v) => update({ lmstudioUrl: v })} />
                </div>
              </Card>
            </>
          )}

          {section === "about" && (
            <Card>
              <div className="dot text-2xl text-white">Horizon X</div>
              <p className="mt-2 text-sm text-zinc-400">{t("settings.aboutVersion", { version })}</p>
              <button type="button" className={`${buttonClass} mt-3`} onClick={() => api.openUrl("https://github.com/Sayan4448/horizon-x")}>
                GitHub
              </button>
              <p className="mt-3 text-xs text-zinc-500">
                {t("settings.aboutFiles")}
              </p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function Card({ children }: { children: ReactNode }) {
  return <section className="glass rounded-2xl p-5">{children}</section>;
}

function Row({ title, desc, children }: { title: string; desc: string; children: ReactNode }) {
  return (
    <div className="glass flex items-center justify-between gap-6 rounded-2xl p-5">
      <div className="min-w-0">
        <h3 className="text-sm font-medium text-white">{title}</h3>
        <p className="mt-1 text-xs leading-relaxed text-zinc-400">{desc}</p>
      </div>
      {children}
    </div>
  );
}

const inputClass =
  "w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-zinc-200 placeholder:text-zinc-600 focus:border-accent/60 focus:outline-none";

function Field({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs text-zinc-400">{label}</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false} className={inputClass} />
    </label>
  );
}

function PathRow({
  id,
  label,
  placeholder,
  detected,
  settings,
  update,
}: {
  id: string;
  label: string;
  placeholder: string;
  detected?: boolean;
  settings: SettingsData;
  update: (p: Partial<SettingsData>) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="glass grid grid-cols-[180px_1fr] items-center gap-4 rounded-2xl px-5 py-3">
      <span className="flex items-center gap-2 text-sm text-white">
        {detected !== undefined && <span className={`size-1.5 rounded-full ${detected ? "bg-accent-2" : "bg-zinc-600"}`} />}
        {label}
      </span>
      <input
        value={settings.customPaths[id] ?? ""}
        placeholder={placeholder}
        onChange={(e) => update({ customPaths: { ...settings.customPaths, [id]: e.target.value } })}
        spellCheck={false}
        aria-label={t("settings.folderOf", { name: label })}
        className={inputClass}
      />
    </div>
  );
}

function KeyRow({
  provider,
  saved,
  onSaved,
}: {
  provider: { id: string; label: string; url: string };
  saved: boolean;
  onSaved: (saved: boolean) => void;
}) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { t } = useI18n();
  const { err } = useFormat();

  const save = (v: string) => {
    setBusy(true);
    setError(null);
    api
      .setSecret(provider.id, v)
      .then(() => {
        onSaved(!!v.trim());
        setValue("");
      })
      .catch((e) => setError(err(e)))
      .finally(() => setBusy(false));
  };

  return (
    <div className="grid grid-cols-[140px_1fr_auto] items-center gap-3">
      <span className="text-sm text-white">
        {provider.label}
        <span className="block text-[11px] text-zinc-500">{provider.url}</span>
      </span>
      <input
        type="password"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={saved ? t("settings.keySaved") : t("settings.keyPaste")}
        autoComplete="off"
        aria-label={t("settings.keyOf", { name: provider.label })}
        className={inputClass}
      />
      <div className="flex gap-2">
        <button type="button" className={primaryButtonClass} disabled={busy || !value.trim()} onClick={() => save(value)}>
          {t("common.save")}
        </button>
        {saved && (
          <button type="button" className={buttonClass} disabled={busy} onClick={() => save("")}>
            {t("common.delete")}
          </button>
        )}
      </div>
      {error && <p className="col-span-3 text-xs text-red-300">{error}</p>}
    </div>
  );
}

function RestorePointNow() {
  const [state, setState] = useState<{ busy: boolean; text?: string; ok?: boolean }>({ busy: false });
  const { t } = useI18n();
  const { err } = useFormat();
  const run = () => {
    setState({ busy: true });
    api
      .runAction("restore_point")
      .then((r) => {
        setState({ busy: false, ok: true, text: r.message });
        play("success");
      })
      .catch((e) => {
        setState({ busy: false, ok: false, text: err(e) });
        play("error");
      });
  };
  return (
    <Row title={t("settings.restoreNow")} desc={t("settings.restoreNowDesc")}>
      <div className="flex items-center gap-3">
        {state.text && <span className={`text-xs ${state.ok ? "text-accent-2" : "text-red-300"}`}>{state.text}</span>}
        <button type="button" className={buttonClass} onClick={run} disabled={state.busy}>
          {state.busy ? t("optimizer.creating") : t("settings.create")}
        </button>
      </div>
    </Row>
  );
}
