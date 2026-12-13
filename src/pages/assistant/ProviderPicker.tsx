import { useEffect, useRef, useState } from "react";
import type { Provider } from "../../lib/api";
import { useI18n } from "../../lib/i18n";

const GROUPS = [
  ["cli", "CLI"],
  ["local", "Local"],
  ["cloud", "Cloud"],
] as const;

interface Props {
  providers: Provider[] | null;
  value: string;
  onChange: (id: string) => void;
  models: string[] | null;
  modelsError: string | null;
  model: string;
  onModel: (model: string) => void;
  /** Ouvre le panneau d'installation / configuration d'un fournisseur. */
  onSetup: (id: string) => void;
}

/** Menu déroulant des fournisseurs IA groupés, avec sous-sélecteur de modèle pour local/cloud. */
export function ProviderPicker({ providers, value, onChange, models, modelsError, model, onModel, onSetup }: Props) {
  const [open, setOpen] = useState(false);
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const current = providers?.find((p) => p.id === value);

  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", click);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("mousedown", click);
      window.removeEventListener("keydown", key);
    };
  }, [open]);

  const showModels = current && current.group !== "cli" && current.available;

  return (
    <div className="flex items-center gap-2">
      {showModels &&
        (modelsError ? (
          <span className="max-w-48 truncate text-xs text-red-300" title={modelsError}>
            {t("assistant.modelsUnavailable")}
          </span>
        ) : (
          <select
            value={model}
            onChange={(e) => onModel(e.target.value)}
            disabled={!models}
            aria-label={t("assistant.model")}
            className="glass max-w-56 cursor-pointer truncate rounded-xl px-3 py-2 text-xs text-zinc-200 focus:border-accent/60 focus:outline-none disabled:cursor-wait [&>option]:bg-zinc-900"
          >
            <option value="">{models ? t("assistant.defaultModel") : t("assistant.loadingModels")}</option>
            {model && !models?.includes(model) && <option value={model}>{model}</option>}
            {models?.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        ))}

      <div ref={ref} className="relative">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-haspopup="listbox"
          aria-expanded={open}
          className="glass flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-xs text-zinc-200 transition-colors hover:bg-white/10"
        >
          <span className={`size-1.5 rounded-full ${current?.available ? "bg-accent-2" : "bg-zinc-600"}`} />
          {current?.label ?? (providers ? t("assistant.chooseAi") : t("settings.detecting"))}
          <svg viewBox="0 0 24 24" className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>

        {open && providers && (
          <div
            role="listbox"
            aria-label={t("assistant.provider")}
            className="glass absolute top-full right-0 z-40 mt-2 max-h-[65vh] w-80 animate-rise overflow-y-auto rounded-2xl bg-zinc-950/90 p-2"
          >
            {GROUPS.map(([group, title]) => {
              const items = providers.filter((p) => p.group === group);
              if (!items.length) return null;
              return (
                <div key={group} className="mb-1 last:mb-0">
                  <div className="dot px-2 pt-2 pb-1 text-[10px] text-zinc-500">{title}</div>
                  {items.map((p) => (
                    <div key={p.id} className={`flex items-start rounded-xl transition-colors ${p.id === value ? "bg-accent/15" : "hover:bg-white/5"}`}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={p.id === value}
                        onClick={() => {
                          // Indisponible : le panneau propose d'installer ou de configurer.
                          if (p.available) onChange(p.id);
                          else onSetup(p.id);
                          setOpen(false);
                        }}
                        className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 px-2.5 py-2 text-left"
                      >
                        <span className={`mt-1.5 size-1.5 shrink-0 rounded-full ${p.available ? "bg-accent-2" : "bg-zinc-600"}`} />
                        <span className="min-w-0 flex-1">
                          <span className={`block text-sm ${p.available ? "text-white" : "text-zinc-500"}`}>{p.label}</span>
                          <span className="block truncate text-[11px] text-zinc-500" title={p.detail}>
                            {p.available && p.model ? `${p.model} · ` : ""}
                            {p.detail}
                          </span>
                          {!p.available && (
                            <span className="block text-[11px] text-accent-2">{t(p.needsKey ? "assistant.setup.addKeyHint" : "assistant.setup.installHint")}</span>
                          )}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onSetup(p.id);
                          setOpen(false);
                        }}
                        aria-label={t("assistant.setup.configure", { name: p.label })}
                        title={t("assistant.setup.configure", { name: p.label })}
                        className="mt-1 mr-1 cursor-pointer rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-white/10 hover:text-white"
                      >
                        <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                          <circle cx="12" cy="12" r="3" />
                          <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
                        </svg>
                      </button>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
