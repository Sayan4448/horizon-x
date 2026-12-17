import { useEffect, useRef, useState, type ReactNode } from "react";
import { useFormat } from "../../components/format";
import { useI18n } from "../../lib/i18n";
import { useIndicator } from "../../lib/motion";
import { play } from "../../lib/sfx";

/**
 * Lance une action qui renvoie les étapes du mode Boost, les affiche quelques secondes,
 * garde l'erreur affichée jusqu'au prochain essai.
 */
export function useLaunch(run: () => Promise<string[]>) {
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const { err } = useFormat();
  useEffect(() => () => clearTimeout(timer.current), []);

  const launch = () => {
    setBusy(true);
    setError(null);
    clearTimeout(timer.current);
    run()
      .then((s) => {
        setSteps(s ?? []);
        timer.current = window.setTimeout(() => setSteps([]), 4000);
      })
      .catch((e) => {
        setError(err(e));
        play("error");
      })
      .finally(() => setBusy(false));
  };
  return { busy, steps, error, launch };
}

/** Retour d'un lancement : étapes Boost (brèves) ou erreur. */
export function LaunchFeedback({ steps, error }: { steps: string[]; error: string | null }) {
  const { t } = useI18n();
  if (error) return <p role="alert" className="text-xs text-red-300">{error}</p>;
  if (steps.length === 0) return null;
  return (
    <p role="status" className="animate-rise text-xs text-accent-2">
      {t("library.boostSteps", { steps: steps.join(" · ") })}
    </p>
  );
}

export function ErrorBanner({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="glass mb-4 rounded-xl px-4 py-3 text-sm text-red-300">
      {children}
    </p>
  );
}

/** Fenêtre modale native : piège le focus, Échap ferme, clic sur le fond ferme. */
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    // showModal focalise le premier bouton (Fermer) : React n'émet pas l'attribut autofocus.
    ref.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current.close()}
      className={`m-auto max-h-[85vh] w-[calc(100%-2rem)] bg-transparent p-0 text-zinc-200 backdrop:bg-black/60 backdrop:backdrop-blur-sm ${
        wide ? "max-w-3xl" : "max-w-lg"
      }`}
    >
      <div className="glass animate-rise flex max-h-[85vh] flex-col rounded-3xl bg-zinc-900/85!">
        <header className="flex items-center justify-between gap-4 border-b border-white/10 px-6 py-4">
          <h2 className="dot text-lg text-white">{title}</h2>
          <button
            type="button"
            onClick={() => ref.current?.close()}
            aria-label={t("common.close")}
            className="cursor-pointer rounded-lg px-2 py-1 text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            ✕
          </button>
        </header>
        <div className="overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </dialog>
  );
}

/** Rangée d'onglets (boutons à bascule). */
export function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: { id: T; label: ReactNode; disabled?: boolean; title?: string }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
}) {
  const [ref, pill] = useIndicator<HTMLDivElement>(value);
  return (
    <div ref={ref} role="group" aria-label={label} className="glass relative flex flex-wrap rounded-xl p-1">
      <span aria-hidden style={pill} className="liquid absolute top-0 left-0 rounded-lg bg-white/10" />
      {items.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => onChange(t.id)}
          aria-pressed={value === t.id}
          data-active={value === t.id}
          data-sfx="switch"
          disabled={t.disabled}
          title={t.title}
          className={`relative flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1 text-xs transition-colors duration-300 disabled:cursor-not-allowed disabled:opacity-35 ${
            value === t.id ? "text-white" : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
