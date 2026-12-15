import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api, type Game, type Provider } from "../../lib/api";
import { errorHint, tuneApi } from "../../lib/aiApi";
import { Markdown } from "../../components/Markdown";
import { TunePanel } from "../assistant/TunePanel";
import { useFormat } from "../../components/format";
import { useI18n } from "../../lib/i18n";

/** Même mémoire que l'Assistant : le fournisseur choisi là-bas est proposé ici. */
const PROVIDER_KEY = "aiProvider";
const accentBtn =
  "cursor-pointer rounded-lg border border-accent/60 bg-accent/80 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50";

/** Optimisation IA d'un jeu depuis la Bibliothèque : analyse, puis application en un clic. */
export function TuneModal({ game, onClose }: { game: Game; onClose: () => void }) {
  const [providers, setProviders] = useState<Provider[] | null>(null);
  const [provider, setProvider] = useState(() => localStorage.getItem(PROVIDER_KEY) ?? "claude");
  const [research, setResearch] = useState(false);
  const [pending, setPending] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { t } = useI18n();
  const { err } = useFormat();

  useEffect(() => {
    api
      .aiProviders()
      .then((list) => {
        const available = list.filter((p) => p.available);
        setProviders(available);
        setProvider((p) => (available.some((x) => x.id === p) ? p : (available[0]?.id ?? p)));
      })
      .catch((e) => setError(err(e)));
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const claude = provider === "claude";
  const analyze = () => {
    setPending(true);
    setError(null);
    setAnswer(null);
    tuneApi
      .ask({
        provider,
        messages: [{ role: "user", text: t("tune.prompt") }],
        skill: "game-optimizer",
        refs: [`game:${game.id}`],
        research: research && claude,
      })
      .then(setAnswer)
      .catch((e) => setError(err(e)))
      .finally(() => setPending(false));
  };

  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-6 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        role="dialog"
        aria-modal
        aria-label={t("tune.optimizeGame", { name: game.name })}
        className="glass flex max-h-[88vh] w-full max-w-2xl animate-rise flex-col rounded-3xl bg-zinc-950/95"
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/10 p-6 pb-4">
          <div className="min-w-0">
            <div className="dot text-[11px] tracking-wider text-zinc-500 uppercase">{t("tune.title")}</div>
            <h2 className="dot truncate text-lg text-white">{game.name}</h2>
          </div>
          <button type="button" onClick={onClose} className="cursor-pointer rounded-lg px-2 py-1 text-sm text-zinc-400 hover:bg-white/10 hover:text-white" aria-label={t("common.close")}>
            ✕
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-6 pt-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs text-zinc-400">
              {t("tune.provider")}
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                disabled={pending || !providers?.length}
                className="rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-sm text-white"
              >
                {providers?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className={accentBtn} onClick={analyze} disabled={pending || !providers?.some((p) => p.id === provider)}>
              {pending ? t("tune.analyzing") : t("tune.analyze")}
            </button>
          </div>
          {providers && !providers.length && <p className="mt-2 text-xs text-amber-300/90">{t("tune.noProvider")}</p>}

          <label className={`mt-3 flex items-center gap-2 text-xs ${claude ? "cursor-pointer text-zinc-300" : "text-zinc-500"}`}>
            <input type="checkbox" className="accent-[var(--color-accent)]" checked={research && claude} disabled={!claude || pending} onChange={(e) => setResearch(e.target.checked)} />
            {t("tune.research")}
          </label>
          <p className="mt-1 pl-6 text-[11px] text-zinc-500">{claude ? t("tune.researchHint") : t("tune.researchUnavailable")}</p>

          {pending && (
            <div className="mt-5 flex items-center gap-1.5" role="status">
              {[0, 1, 2].map((d) => (
                <span key={d} className="size-2 animate-pulse-dot rounded-full bg-accent" style={{ animationDelay: `${d * 0.2}s` }} />
              ))}
              <span className="dot ml-2 text-[11px] text-zinc-400">{t("tune.analyzing")}</span>
            </div>
          )}
          {error && (
            <div className="mt-4 rounded-xl border border-red-400/20 bg-red-500/10 px-4 py-3 text-xs text-red-300" role="alert">
              {errorHint(error) && <p className="mb-1 text-red-200">{t(errorHint(error)!)}</p>}
              <p className="whitespace-pre-wrap">{error}</p>
            </div>
          )}
          {answer && (
            <div className="mt-5">
              <Markdown text={answer} renderTune={(json) => <TunePanel gameId={game.id} text={json} />} />
              {!answer.includes("```horizon-tune") && <p className="mt-3 text-xs text-zinc-500">{t("tune.noChanges")}</p>}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
