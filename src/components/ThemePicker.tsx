import { THEMES, applyTheme, savedTheme, type Theme } from "../lib/theme";
import { useI18n } from "../lib/i18n";
import { useState } from "react";

/** Trois cartes avec aperçu des couleurs ; le nom est écrit, pas seulement montré par la couleur. */
export function ThemePicker({ onPick }: { onPick?: (t: Theme) => void }) {
  const { t } = useI18n();
  const [current, setCurrent] = useState(savedTheme() ?? "nouveau");
  return (
    <div role="radiogroup" aria-label={t("theme.title")} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {THEMES.map((th) => (
        <button
          key={th.id}
          type="button"
          role="radio"
          aria-checked={current === th.id}
          data-sfx="switch"
          onClick={() => (applyTheme(th.id), setCurrent(th.id), onPick?.(th.id))}
          className={`glass cursor-pointer rounded-2xl p-3 text-left transition-transform hover:-translate-y-0.5 ${current === th.id ? "outline-2 outline-white/70" : ""}`}
        >
          <div className="h-16 rounded-xl" style={{ background: `radial-gradient(circle at 20% 20%, ${th.swatch[0]}, transparent 60%), radial-gradient(circle at 90% 90%, ${th.swatch[1]}, transparent 60%), ${th.swatch[2]}` }} />
          <div className="mt-2 text-sm font-medium text-white">{t(`theme.${th.id}`)}</div>
          <div className="text-xs text-zinc-400">{t(`theme.${th.id}.desc`)}</div>
        </button>
      ))}
    </div>
  );
}
