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
}

/** Menu déroulant des fournisseurs IA groupés, avec sous-sélecteur de modèle pour local/cloud. */
export function ProviderPicker({ providers, value, onChange, models, modelsError, model, onModel }: Props) {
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
                    <button
                      key={p.id}
                      type="button"
                      role="option"
                      aria-selected={p.id === value}
                      disabled={!p.available}
                      onClick={() => {
                        onChange(p.id);
                        setOpen(false);
                      }}
                      className={`flex w-full cursor-pointer items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors disabled:cursor-not-allowed ${
                        p.id === value ? "bg-accent/15" : "hover:bg-white/5"
                      }`}
                    >
                      <span className={`mt-1.5 size-1.5 shrink-0 rounded-full ${p.available ? "bg-accent-2" : "bg-zinc-600"}`} />
                      <span className="min-w-0 flex-1">
                        <span className={`block text-sm ${p.available ? "text-white" : "text-zinc-500"}`}>{p.label}</span>
                        <span className="block truncate text-[11px] text-zinc-500" title={p.detail}>
                          {p.available && p.model ? `${p.model} · ` : ""}
                          {p.detail}
                        </span>
                        {!p.available && p.needsKey && (
                          <span className="block text-[11px] text-accent-2">{t("assistant.addKeyHint")}</span>
                        )}
                      </span>
                    </button>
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
