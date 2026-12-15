import type { MessageKey } from "../../lib/i18n";
import { useI18n } from "../../lib/i18n";
import type { Target } from "./Composer";

export type Mode = "classic" | "game" | "minecraft";
export const MODES: Mode[] = ["classic", "game", "minecraft"];
export const MODE_KEY = "aiMode";
/** Skill activé d'office par chaque mode. */
export const MODE_SKILL: Record<Mode, string | null> = { classic: null, game: "game-optimizer", minecraft: "modpack-builder" };

export function initialMode(): Mode {
  const saved = localStorage.getItem(MODE_KEY);
  return MODES.includes(saved as Mode) ? (saved as Mode) : "classic";
}

const LABEL: Record<Mode, MessageKey> = { classic: "mode.classic", game: "mode.game", minecraft: "mode.minecraft" };

/** Onglets avec une pastille qui glisse sous l'onglet actif. */
export function ModeTabs({ mode, onChange }: { mode: Mode; onChange: (m: Mode) => void }) {
  const { t } = useI18n();
  const index = MODES.indexOf(mode);
  return (
    <div role="tablist" aria-label={t("mode.label")} className="relative mx-auto mb-3 grid w-full max-w-md grid-cols-3 rounded-full border border-white/10 bg-white/[0.03] p-1">
      <span
        aria-hidden
        className="absolute inset-y-1 left-1 w-[calc((100%-0.5rem)/3)] rounded-full bg-accent/25 ring-1 ring-accent/50 transition-transform duration-300 ease-out"
        style={{ transform: `translateX(${index * 100}%)` }}
      />
      {MODES.map((m) => (
        <button
          key={m}
          type="button"
          role="tab"
          aria-selected={m === mode}
          onClick={() => onChange(m)}
          className={`relative z-10 cursor-pointer rounded-full px-3 py-1.5 text-sm transition-colors ${m === mode ? "text-white" : "text-zinc-400 hover:text-zinc-200"}`}
        >
          {t(LABEL[m])}
        </button>
      ))}
    </div>
  );
}

interface Example {
  title: MessageKey;
  prompt: MessageKey;
  skill?: string;
  /** Remplit la saisie au lieu d'envoyer (il manque un log, un jeu…). */
  fill?: boolean;
}

const EXAMPLES: Record<Mode, Example[]> = {
  classic: [
    { title: "ex.c1.t", prompt: "ex.c1.p" },
    { title: "ex.c2.t", prompt: "ex.c2.p", skill: "crash-debugger", fill: true },
    { title: "ex.c3.t", prompt: "ex.c3.p", skill: "hardware-advisor" },
    { title: "ex.c4.t", prompt: "ex.c4.p", skill: "pc-cleaner" },
  ],
  game: [
    { title: "ex.g1.t", prompt: "ex.g1.p" },
    { title: "ex.g2.t", prompt: "ex.g2.p" },
    { title: "ex.g3.t", prompt: "ex.g3.p" },
  ],
  minecraft: [
    { title: "ex.m1.t", prompt: "ex.m1.p" },
    { title: "ex.m2.t", prompt: "ex.m2.p" },
    { title: "ex.m3.t", prompt: "ex.m3.p" },
    { title: "ex.m4.t", prompt: "ex.m4.p" },
  ],
};

const CAN: Record<Mode, MessageKey> = { classic: "mode.can.classic", game: "mode.can.game", minecraft: "mode.can.minecraft" };

interface ShowcaseProps {
  mode: Mode;
  disabled: boolean;
  /** Jeu ciblé (mode Jeu) : propose le bouton « Optimiser ». */
  game: Target | null;
  onPick: (text: string, opts: { skill?: string; fill?: boolean }) => void;
  onOptimize: () => void;
}

/** État vide : ce que l'assistant sait faire dans ce mode, avec des exemples cliquables. */
export function Showcase({ mode, disabled, game, onPick, onOptimize }: ShowcaseProps) {
  const { t } = useI18n();
  return (
    <div className="mx-auto flex h-full max-w-2xl flex-col items-center justify-center text-center">
      <div className="dot text-3xl text-white">{t(`mode.title.${mode}` as MessageKey)}</div>
      <p className="mt-3 max-w-lg text-sm text-zinc-400">{t(`mode.intro.${mode}` as MessageKey)}</p>
      {mode === "game" && game && (
        <button
          type="button"
          disabled={disabled}
          onClick={onOptimize}
          className="mt-5 cursor-pointer rounded-xl border border-accent/50 bg-accent/20 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-accent/30 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {t("game.optimize", { name: game.label })}
        </button>
      )}
      <div className="mt-5 grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
        {EXAMPLES[mode].map((ex) => (
          <button
            key={ex.title}
            type="button"
            disabled={disabled}
            onClick={() => onPick(t(ex.prompt), { skill: ex.skill, fill: ex.fill })}
            className="cursor-pointer rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-left transition-colors hover:border-accent/40 hover:bg-accent/10 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <div className="text-sm font-medium text-zinc-100">{t(ex.title)}</div>
            <div className="mt-0.5 text-xs text-zinc-400">{t(ex.prompt)}</div>
          </button>
        ))}
      </div>
      <p className="mt-5 max-w-lg text-xs leading-relaxed text-zinc-500">
        <span className="text-zinc-300">{t("mode.canTitle")}</span> {t(CAN[mode])}
      </p>
    </div>
  );
}

/** Mode Jeu : choix du jeu ciblé (remplace la mention @ à la main). */
export function GameBar({ targets, value, onChange }: { targets: Target[] | null; value: Target | null; onChange: (t: Target | null) => void }) {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-2 border-t border-white/10 px-4 pt-3 text-xs text-zinc-300">
      <label htmlFor="game-pick" className="shrink-0 whitespace-nowrap">
        {t("game.pick")}
      </label>
      {targets && targets.length === 0 ? (
        <span className="text-zinc-500">{t("game.none")}</span>
      ) : (
        <select
          id="game-pick"
          value={value?.key ?? ""}
          onChange={(e) => onChange(targets?.find((x) => x.key === e.target.value) ?? null)}
          className="min-w-0 max-w-xs flex-1 cursor-pointer rounded-lg border border-white/10 bg-zinc-900 px-2 py-1 text-zinc-100"
        >
          <option value="">{t("game.choose")}</option>
          {(targets ?? []).map((x) => (
            <option key={x.key} value={x.key}>
              {x.label} · {x.sub}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
