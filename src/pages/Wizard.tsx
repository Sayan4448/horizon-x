import { useEffect, useState, type ReactNode } from "react";
import { api, CATEGORIES, errorText, formatBytes, type ActionInfo, type CategoryId, type TweakState } from "../lib/api";
import { buttonClass, primaryButtonClass } from "../components/PageHeader";
import { Icon } from "../components/Icon";

type Step = "welcome" | "categories" | "review" | "done";
const STEPS: Step[] = ["welcome", "categories", "review", "done"];

interface Props {
  onDone: () => void;
  elevated: boolean | null;
  onElevate: () => void;
}

interface Change {
  id: string;
  label: string;
  note: string;
  run: () => Promise<unknown>;
}

export function Wizard({ onDone, elevated, onElevate }: Props) {
  const [step, setStep] = useState<Step>("welcome");
  const [tweaks, setTweaks] = useState<TweakState[]>([]);
  const [actions, setActions] = useState<ActionInfo[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<CategoryId>>(new Set(["performance", "cleanup"]));
  const [restorePoint, setRestorePoint] = useState(true);
  const [results, setResults] = useState<{ label: string; error: string | null }[]>([]);
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => {
    api.listTweaks().then(setTweaks).catch((e) => setLoadError(errorText(e)));
    api.listActions().then(setActions).catch(() => {});
  }, []);

  // Seules les optimisations encore inactives seront modifiées ; les actions de la catégorie sont lancées.
  const changes: Change[] = [
    ...tweaks
      .filter((t) => selected.has(t.category) && !t.enabled)
      .map((t) => ({
        id: t.id,
        label: t.label,
        note: [t.needsAdmin && "admin", t.needsReboot && "redémarrage"].filter(Boolean).join(" · ") || "immédiat",
        run: () => api.setTweak(t.id, true),
      })),
    ...actions
      .filter((a) => a.category !== "system" && selected.has(a.category))
      .map((a) => ({
        id: a.id,
        label: a.label,
        note: a.sizeBytes !== null ? `${formatBytes(a.sizeBytes)} à libérer` : "action ponctuelle",
        run: () => api.runAction(a.id),
      })),
  ];
  const needsAdmin = tweaks.some((t) => t.needsAdmin && selected.has(t.category) && !t.enabled);

  const toggleCategory = (id: CategoryId) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const apply = async () => {
    const all: Change[] = restorePoint && elevated
      ? [{ id: "restore_point", label: "Point de restauration", note: "", run: () => api.runAction("restore_point") }, ...changes]
      : changes;
    const out: { label: string; error: string | null }[] = [];
    for (const [i, c] of all.entries()) {
      setProgress(i / all.length);
      out.push({ label: c.label, error: await c.run().then(() => null, errorText) });
    }
    setResults(out);
    setProgress(null);
    setStep("done");
  };

  const index = STEPS.indexOf(step);

  return (
    <div className="grid h-full place-items-center p-6">
      <div key={step} className="glass w-full max-w-2xl animate-rise rounded-3xl p-8">
        <div className="mb-6 flex items-center justify-between">
          <span className="dot text-xs text-accent-2">Assistant</span>
          <div className="flex gap-1.5" aria-label={`Étape ${index + 1} sur ${STEPS.length}`}>
            {STEPS.map((s, i) => (
              <span
                key={s}
                className={`h-1.5 rounded-full transition-all duration-300 ${i <= index ? "w-6 bg-accent" : "w-1.5 bg-white/15"}`}
              />
            ))}
          </div>
        </div>

        {step === "welcome" && (
          <>
            <h1 className="dot text-5xl text-white">Horizon X</h1>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-zinc-400">
              Tous vos jeux au même endroit, et un Windows réglé pour jouer. Choisissez les optimisations à appliquer :
              chacune reste réversible depuis l'Optimiseur.
            </p>
            {loadError && <p className="mt-4 text-sm text-red-300">{loadError}</p>}
            <Footer>
              <button type="button" className={buttonClass} onClick={onDone}>
                Passer
              </button>
              <button type="button" className={primaryButtonClass} onClick={() => setStep("categories")}>
                Commencer
              </button>
            </Footer>
          </>
        )}

        {step === "categories" && (
          <>
            <h2 className="dot text-2xl text-white">Catégories</h2>
            <div className="mt-6 grid grid-cols-2 gap-3">
              {CATEGORIES.map((cat) => {
                const count =
                  tweaks.filter((t) => t.category === cat.id).length + actions.filter((a) => a.category === cat.id).length;
                const on = selected.has(cat.id);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => toggleCategory(cat.id)}
                    className={`shine cursor-pointer rounded-2xl border p-4 text-left transition-colors duration-150 ${
                      on
                        ? "border-accent/60 bg-accent/10 shadow-[inset_0_1px_0_0_rgb(255_255_255/0.08)]"
                        : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className={on ? "text-accent" : "text-zinc-500"}>
                        <Icon d={cat.icon} className="size-5" />
                      </span>
                      <span
                        className={`grid size-5 place-items-center rounded-md border text-[11px] transition-colors ${
                          on ? "border-accent bg-accent text-white" : "border-white/20"
                        }`}
                        aria-hidden
                      >
                        {on ? "✓" : ""}
                      </span>
                    </div>
                    <div className="mt-3 text-sm font-medium text-white">{cat.label}</div>
                    <p className="mt-1 text-xs text-zinc-400">{cat.description}</p>
                    <p className="dot mt-3 text-[10px] text-zinc-500">{count} réglages</p>
                  </button>
                );
              })}
            </div>
            <Footer>
              <button type="button" className={buttonClass} onClick={() => setStep("welcome")}>
                Retour
              </button>
              <button type="button" className={primaryButtonClass} onClick={() => setStep("review")}>
                Continuer
              </button>
            </Footer>
          </>
        )}

        {step === "review" && (
          <>
            <h2 className="dot text-2xl text-white">Récapitulatif</h2>
            {changes.length === 0 ? (
              <p className="mt-4 text-sm text-zinc-400">Tout est déjà actif dans ces catégories. Rien à modifier.</p>
            ) : (
              <ul className="mt-6 flex max-h-72 flex-col gap-2 overflow-y-auto pr-1">
                {changes.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2.5">
                    <span className="text-sm text-white">{c.label}</span>
                    <span className="dot shrink-0 text-[10px] text-zinc-500">{c.note}</span>
                  </li>
                ))}
              </ul>
            )}

            {needsAdmin && elevated === false && (
              <div className="mt-4 flex items-center justify-between gap-4 rounded-xl border border-amber-400/20 bg-amber-400/5 px-4 py-3">
                <p className="text-xs text-amber-200/80">Certains réglages exigent les droits administrateur.</p>
                <button type="button" className={buttonClass} onClick={onElevate}>
                  Relancer en admin
                </button>
              </div>
            )}
            {elevated && needsAdmin && (
              <label className="mt-4 flex cursor-pointer items-center gap-3 text-sm text-zinc-300">
                <input
                  type="checkbox"
                  checked={restorePoint}
                  onChange={(e) => setRestorePoint(e.target.checked)}
                  className="size-4 accent-[var(--color-accent)]"
                />
                Créer un point de restauration avant (recommandé)
              </label>
            )}

            {progress !== null && (
              <div className="mt-5 h-1.5 overflow-hidden rounded-full bg-white/5">
                <div className="h-full bg-gradient-to-r from-accent to-accent-2 transition-[width] duration-300" style={{ width: `${progress * 100}%` }} />
              </div>
            )}

            <Footer>
              <button type="button" className={buttonClass} onClick={() => setStep("categories")} disabled={progress !== null}>
                Retour
              </button>
              <button
                type="button"
                className={primaryButtonClass}
                onClick={changes.length ? apply : () => setStep("done")}
                disabled={progress !== null}
              >
                {progress !== null ? "Application…" : changes.length ? `Appliquer (${changes.length})` : "Continuer"}
              </button>
            </Footer>
          </>
        )}

        {step === "done" && (
          <>
            <h2 className="dot text-2xl text-white">Terminé</h2>
            <ul className="mt-6 flex max-h-72 flex-col gap-2 overflow-y-auto pr-1">
              {results.map((r) => (
                <li key={r.label} className="flex items-center justify-between gap-4 text-sm">
                  <span className="text-zinc-300">{r.label}</span>
                  <span className={`dot shrink-0 text-xs ${r.error ? "text-red-300" : "text-accent-2"}`}>{r.error ?? "OK"}</span>
                </li>
              ))}
            </ul>
            {results.some((r) => r.error) && (
              <p className="mt-4 text-xs text-zinc-500">
                Les réglages en échec peuvent être réessayés depuis l'Optimiseur, en mode administrateur.
              </p>
            )}
            <Footer>
              <button type="button" className={primaryButtonClass} onClick={onDone}>
                Ouvrir le launcher
              </button>
            </Footer>
          </>
        )}
      </div>
    </div>
  );
}

function Footer({ children }: { children: ReactNode }) {
  return <div className="mt-8 flex justify-end gap-3">{children}</div>;
}
