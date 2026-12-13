import { useEffect, useState, type ReactNode } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getVersion } from "@tauri-apps/api/app";
import { Logo } from "./Logo";
import { UpdateBadge } from "./UpdateBadge";
import { useI18n } from "../lib/i18n";

/** Barre de titre intégrée (fenêtre sans cadre Windows) : zone de déplacement + boutons. */
export function TitleBar() {
  const { t } = useI18n();
  const [maximized, setMaximized] = useState(false);
  const [version, setVersion] = useState("");

  useEffect(() => {
    const win = getCurrentWindow();
    win.isMaximized().then(setMaximized).catch(() => {});
    getVersion().then(setVersion).catch(() => {});
    const unlisten = win.onResized(() => win.isMaximized().then(setMaximized).catch(() => {}));
    return () => {
      unlisten.then((f) => f()).catch(() => {});
    };
  }, []);

  const win = () => getCurrentWindow();

  return (
    <header
      data-tauri-drag-region
      className="relative z-50 flex h-10 shrink-0 items-center justify-between border-b border-white/[0.06] bg-ink/60 px-3 backdrop-blur-xl select-none"
    >
      <div data-tauri-drag-region className="flex items-center gap-2">
        <Logo className="pointer-events-none size-4" />
        <span className="dot pointer-events-none text-[11px] text-zinc-300">Horizon X</span>
        {version && <span className="dot pointer-events-none text-[10px] text-zinc-600">v{version}</span>}
        <UpdateBadge />
      </div>
      <div className="flex items-center gap-1.5">
        <WindowButton label={t("titlebar.minimize")} tone="accent-2" onClick={() => win().minimize()}>
          <path d="M7 12h10" />
        </WindowButton>
        <WindowButton label={maximized ? t("titlebar.restore") : t("titlebar.maximize")} tone="accent" onClick={() => win().toggleMaximize()}>
          {maximized ? <path d="M9 7h8v8M7 9h8v8H7z" /> : <path d="M7.5 7.5h9v9h-9z" />}
        </WindowButton>
        <WindowButton label={t("titlebar.close")} tone="danger" onClick={() => win().close()}>
          <path d="M8 8l8 8M16 8l-8 8" />
        </WindowButton>
      </div>
    </header>
  );
}

const TONES = {
  accent: "hover:border-accent/70 hover:bg-accent/25 hover:text-white hover:shadow-[0_0_14px_-2px_var(--color-accent)]",
  "accent-2": "hover:border-accent-2/70 hover:bg-accent-2/20 hover:text-white hover:shadow-[0_0_14px_-2px_var(--color-accent-2)]",
  danger: "hover:border-rose-400/80 hover:bg-gradient-to-br hover:from-rose-500/80 hover:to-fuchsia-600/80 hover:text-white hover:shadow-[0_0_16px_-2px_rgb(244_63_94)]",
} as const;

/** Bouton de fenêtre « verre néon » : pastille arrondie, halo coloré au survol. */
function WindowButton({
  label,
  onClick,
  tone,
  children,
}: {
  label: string;
  onClick: () => void;
  tone: keyof typeof TONES;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`grid h-7 w-9 cursor-pointer place-items-center rounded-lg border border-white/10 bg-white/[0.04] text-zinc-400 shadow-[inset_0_1px_0_0_rgb(255_255_255/0.06)] transition-[background-color,border-color,box-shadow,color,transform] duration-150 active:scale-90 ${TONES[tone]}`}
    >
      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {children}
      </svg>
    </button>
  );
}
