import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, errorText, type LauncherInfo, type Provider, type Settings as SettingsData } from "../lib/api";
import { PageHeader, buttonClass, primaryButtonClass } from "../components/PageHeader";
import { Switch } from "../components/Switch";

const KEY_PROVIDERS: { id: string; label: string; url: string }[] = [
  { id: "groq", label: "Groq", url: "console.groq.com" },
  { id: "openrouter", label: "OpenRouter", url: "openrouter.ai/keys" },
  { id: "mistral", label: "Mistral AI", url: "console.mistral.ai" },
  { id: "deepseek", label: "DeepSeek", url: "platform.deepseek.com" },
  { id: "xai", label: "Grok (xAI)", url: "console.x.ai" },
];

const SECTIONS = [
  { id: "general", label: "Général" },
  { id: "safety", label: "Sécurité & sauvegardes" },
  { id: "paths", label: "Dossiers" },
  { id: "ai", label: "Intelligence artificielle" },
  { id: "about", label: "À propos" },
] as const;

export function Settings({ onRestartWizard }: { onRestartWizard: () => void }) {
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [launchers, setLaunchers] = useState<LauncherInfo[]>([]);
  const [providers, setProviders] = useState<Provider[] | null>(null);
  const [secrets, setSecrets] = useState<Record<string, boolean>>({});
  const [section, setSection] = useState<(typeof SECTIONS)[number]["id"]>("general");
  const saveTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    api.getSettings().then(setSettings).catch((e) => setStatus({ ok: false, text: errorText(e) }));
    api.mcLaunchers().then(setLaunchers).catch(() => {});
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
        .then(() => setStatus({ ok: true, text: "Enregistré" }))
        .catch((e) => setStatus({ ok: false, text: errorText(e) }));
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
      <PageHeader title="Paramètres" counter="enregistrement automatique">
        {status && <span className={`dot text-xs ${status.ok ? "text-accent-2" : "text-red-300"}`}>{status.text}</span>}
      </PageHeader>

      <div className="grid grid-cols-[200px_1fr] gap-6">
        <nav className="flex flex-col gap-1" aria-label="Sections des paramètres">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSection(s.id)}
              aria-current={section === s.id ? "true" : undefined}
              className={`cursor-pointer rounded-xl px-3 py-2 text-left text-sm transition-colors ${
                section === s.id ? "bg-white/10 text-white" : "text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
              }`}
            >
              {s.label}
            </button>
          ))}
        </nav>

        <div key={section} className="flex animate-rise flex-col gap-3">
          {section === "general" && (
            <>
              <Row title="Réduire dans la zone de notification" desc="Fermer la fenêtre garde Horizon X actif près de l'horloge (clic sur l'icône pour rouvrir).">
                <Switch checked={settings.minimizeToTray} onChange={(v) => update({ minimizeToTray: v })} label="Réduire dans la zone de notification" />
              </Row>
              <Row title="Lancer avec Windows" desc="Démarre Horizon X caché dans la zone de notification à l'ouverture de session.">
                <Switch checked={settings.startWithWindows} onChange={(v) => update({ startWithWindows: v })} label="Lancer avec Windows" />
              </Row>
              <Row
                title="Mode Boost au lancement d'un jeu"
                desc="Avant chaque partie : plan Performances optimales, Mode Jeu, et fermeture des programmes listés ci-dessous."
              >
                <Switch checked={settings.boostOnLaunch} onChange={(v) => update({ boostOnLaunch: v })} label="Mode Boost au lancement" />
              </Row>
              <Card>
                <h3 className="text-sm font-medium text-white">Programmes fermés par le Boost</h3>
                <p className="mt-1 text-xs text-zinc-400">
                  Un nom d'exécutable par ligne (ex. <code className="text-accent-2">OneDrive.exe</code>). Ils sont fermés sans sauvegarde : n'y mettez pas
                  un logiciel où vous travaillez.
                </p>
                <textarea
                  value={settings.boostCloseProcesses.join("\n")}
                  onChange={(e) => update({ boostCloseProcesses: e.target.value.split("\n").map((l) => l.trim()) })}
                  onBlur={() => update({ boostCloseProcesses: settings.boostCloseProcesses.filter(Boolean) })}
                  rows={4}
                  spellCheck={false}
                  aria-label="Programmes fermés par le Boost"
                  className="mt-3 w-full resize-y rounded-xl border border-white/10 bg-black/30 px-3 py-2 font-mono text-xs text-zinc-200 focus:border-accent/60 focus:outline-none"
                />
              </Card>
              <Row title="Assistant de configuration" desc="Rechoisir les catégories d'optimisation à appliquer.">
                <button type="button" className={buttonClass} onClick={onRestartWizard}>
                  Relancer
                </button>
              </Row>
            </>
          )}

          {section === "safety" && (
            <>
              <Row
                title="Point de restauration automatique"
                desc="Avant le premier réglage système (registre HKLM, services, Nagle…) de chaque session. Nécessite le mode administrateur."
              >
                <Switch checked={settings.restorePointBeforeChanges} onChange={(v) => update({ restorePointBeforeChanges: v })} label="Point de restauration automatique" />
              </Row>
              <Row
                title="Sauvegarde des fichiers de jeu"
                desc="Copie .horizon-bak avant toute modification d'options.txt, instance.cfg ou d'un fichier réécrit par l'IA."
              >
                <Switch checked={settings.backupGameFiles} onChange={(v) => update({ backupGameFiles: v })} label="Sauvegarde des fichiers de jeu" />
              </Row>
              <RestorePointNow />
            </>
          )}

          {section === "paths" && (
            <>
              <p className="text-xs text-zinc-500">
                Laissez vide pour la détection automatique. Utile pour une installation portable ou un dossier déplacé.
              </p>
              <PathRow id="steam" label="Steam" placeholder="Détecté via le registre" settings={settings} update={update} />
              {launchers.map((l) => (
                <PathRow
                  key={l.id}
                  id={l.id}
                  label={l.name}
                  placeholder={l.dataDir ?? (l.id === "multimc" ? "Dossier de MultiMC (portable)" : "Non détecté")}
                  detected={l.installed}
                  settings={settings}
                  update={update}
                />
              ))}
            </>
          )}

          {section === "ai" && (
            <>
              <Card>
                <h3 className="text-sm font-medium text-white">Fournisseurs détectés</h3>
                <p className="mt-1 text-xs text-zinc-400">
                  Les CLI utilisent le compte déjà connecté dans votre terminal : aucune clé à saisir ici.
                </p>
                <ul className="mt-3 grid grid-cols-1 gap-2 xl:grid-cols-2">
                  {providers === null && <li className="text-xs text-zinc-500">Détection…</li>}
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
                <h3 className="text-sm font-medium text-white">Clés API (cloud)</h3>
                <p className="mt-1 text-xs text-zinc-400">
                  Stockées dans le Gestionnaire d'identification Windows, jamais en clair sur le disque.
                </p>
                <div className="mt-3 flex flex-col gap-2">
                  {KEY_PROVIDERS.map((p) => (
                    <KeyRow key={p.id} provider={p} saved={!!secrets[p.id]} onSaved={(v) => setSecrets((s) => ({ ...s, [p.id]: v }))} />
                  ))}
                </div>
              </Card>

              <Card>
                <h3 className="text-sm font-medium text-white">Modèles locaux</h3>
                <div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-2">
                  <Field label="URL Ollama" value={settings.ollamaUrl} onChange={(v) => update({ ollamaUrl: v })} />
                  <Field label="URL LM Studio" value={settings.lmstudioUrl} onChange={(v) => update({ lmstudioUrl: v })} />
                </div>
              </Card>
            </>
          )}

          {section === "about" && (
            <Card>
              <div className="dot text-2xl text-white">Horizon X</div>
              <p className="mt-2 text-sm text-zinc-400">Version 1.0.0 · launcher de jeux, instances Minecraft, optimiseur Windows et copilote IA.</p>
              <p className="mt-3 text-xs text-zinc-500">
                Réglages : %APPDATA%\HorizonX\settings.json · Sauvegardes de fichiers : *.horizon-bak à côté du fichier d'origine.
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
        aria-label={`Dossier ${label}`}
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

  const save = (v: string) => {
    setBusy(true);
    setError(null);
    api
      .setSecret(provider.id, v)
      .then(() => {
        onSaved(!!v.trim());
        setValue("");
      })
      .catch((e) => setError(errorText(e)))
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
        placeholder={saved ? "•••••••• clé enregistrée" : "Coller la clé API"}
        autoComplete="off"
        aria-label={`Clé API ${provider.label}`}
        className={inputClass}
      />
      <div className="flex gap-2">
        <button type="button" className={primaryButtonClass} disabled={busy || !value.trim()} onClick={() => save(value)}>
          Enregistrer
        </button>
        {saved && (
          <button type="button" className={buttonClass} disabled={busy} onClick={() => save("")}>
            Supprimer
          </button>
        )}
      </div>
      {error && <p className="col-span-3 text-xs text-red-300">{error}</p>}
    </div>
  );
}

function RestorePointNow() {
  const [state, setState] = useState<{ busy: boolean; text?: string; ok?: boolean }>({ busy: false });
  const run = () => {
    setState({ busy: true });
    api
      .runAction("restore_point")
      .then((r) => setState({ busy: false, ok: true, text: r.message }))
      .catch((e) => setState({ busy: false, ok: false, text: errorText(e) }));
  };
  return (
    <Row title="Créer un point de restauration maintenant" desc="Windows limite la création à un point toutes les 24 h par défaut.">
      <div className="flex items-center gap-3">
        {state.text && <span className={`text-xs ${state.ok ? "text-accent-2" : "text-red-300"}`}>{state.text}</span>}
        <button type="button" className={buttonClass} onClick={run} disabled={state.busy}>
          {state.busy ? "Création…" : "Créer"}
        </button>
      </div>
    </Row>
  );
}
