import { useEffect, useState } from "react";
import { Icon } from "./Icon";
import { Logo } from "./Logo";
import { api, type Live } from "../lib/api";
import { useFormat } from "./format";
import { useI18n } from "../lib/i18n";
import { useIndicator } from "../lib/motion";

export type Page = "library" | "optimizer" | "assistant" | "specs" | "updates" | "settings";

const ITEMS: { id: Page; icon: string }[] = [
  { id: "library", icon: "M4 5h16v14H4zM4 9h16M9 5v14" },
  { id: "optimizer", icon: "M13 3 5 14h6l-1 7 8-11h-6z" },
  { id: "assistant", icon: "M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" },
  { id: "specs", icon: "M7 7h10v10H7zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4" },
  { id: "updates", icon: "M12 4v10M8 10l4 4 4-4M5 18h14" },
  { id: "settings", icon: "M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4" },
];

interface Props {
  page: Page;
  onNavigate: (p: Page) => void;
  elevated: boolean | null;
  onElevate: () => void;
}

export function Sidebar({ page, onNavigate, elevated, onElevate }: Props) {
  const { t } = useI18n();
  const { bytes, num } = useFormat();
  const [navRef, pill] = useIndicator<HTMLElement>(page);
  const [live, setLive] = useState<Live | null>(null);

  useEffect(() => {
    let alive = true;
    const poll = () => {
      if (!document.hidden) {
        api.monitorLive(false).then((d) => alive && setLive(d)).catch(() => {});
      }
    };
    poll();
    const id = window.setInterval(poll, 4000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);

  const ramPct = live?.ramTotalBytes ? Math.round((live.ramUsedBytes / live.ramTotalBytes) * 100) : null;

  return (
    <aside className="glass-liquid m-3 mr-0 flex w-64 shrink-0 flex-col overflow-y-auto rounded-3xl p-4">
      <div className="mb-7 flex items-center gap-3 px-2 pt-1">
        <div className="grid size-11 place-items-center rounded-2xl border border-white/20 bg-white/[0.06] shadow-[inset_0_1px_0_0_rgb(255_255_255/0.25),0_0_24px_-6px_rgb(139_108_255/0.6)]">
          <Logo className="size-8 drop-shadow-[0_0_12px_rgb(139_108_255/0.55)]" />
        </div>
        <div>
          <div className="dot text-xl leading-none text-white">Horizon X</div>
          <div className="dot mt-1 text-[10px] text-accent-2/80">games · tweaks · ai</div>
        </div>
      </div>

      <nav ref={navRef} className="relative flex flex-col gap-1.5">
        {/* Pastille liquide glace de l'item actif. */}
        <span
          aria-hidden
          style={pill}
          className="liquid absolute top-0 left-0 rounded-2xl border border-white/20 bg-gradient-to-r from-accent/25 via-white/10 to-accent-2/15 shadow-[inset_0_1px_0_0_rgb(255_255_255/0.25),0_8px_20px_-8px_rgb(139_108_255/0.55)] before:absolute before:top-2.5 before:bottom-2.5 before:left-0 before:w-0.5 before:rounded-full before:bg-accent-2 before:shadow-[0_0_10px_var(--color-accent-2)]"
        />
        {ITEMS.map((item) => {
          const active = item.id === page;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={active ? "page" : undefined}
              data-active={active}
              className={`relative flex cursor-pointer items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left text-sm transition-colors duration-300 ${
                active ? "font-medium text-white" : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100"
              }`}
            >
              <span className={`transition-colors duration-300 ${active ? "text-accent-2" : "text-zinc-400"}`}>
                <Icon d={item.icon} />
              </span>
              {t(`sidebar.${item.id}`)}
            </button>
          );
        })}
      </nav>

      <div className="mt-auto space-y-2.5 pt-4">
        {live && (
          <button
            type="button"
            onClick={() => onNavigate("specs")}
            className="w-full cursor-pointer rounded-2xl border border-white/12 bg-white/[0.04] p-3 text-left transition-colors hover:border-white/20 hover:bg-white/[0.07]"
          >
            <div className="flex items-center justify-between text-[11px]">
              <span className="dot text-zinc-400">CPU</span>
              <span className="dot text-accent-2 tabular-nums">{num(live.cpuPercent)} %</span>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[11px]">
              <span className="dot text-zinc-400">RAM</span>
              <span className={`dot tabular-nums ${ramPct && ramPct > 82 ? "text-amber-300" : "text-zinc-200"}`}>
                {bytes(live.ramUsedBytes)} {ramPct !== null ? `(${ramPct}%)` : ""}
              </span>
            </div>
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10">
              <div
                className={`h-full rounded-full transition-[width] duration-500 ${
                  ramPct && ramPct > 85 ? "bg-gradient-to-r from-amber-400 to-red-400" : "bg-gradient-to-r from-accent to-accent-2"
                }`}
                style={{ width: `${Math.min(ramPct ?? 0, 100)}%` }}
              />
            </div>
          </button>
        )}

        <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-3">
          <div className="flex items-center gap-2">
            <span className={`size-2 rounded-full ${elevated ? "bg-accent-2 shadow-[0_0_8px_var(--color-accent-2)]" : "bg-amber-400"}`} />
            <span className="dot text-[11px] text-zinc-300">{elevated ? t("sidebar.adminMode") : t("sidebar.standardMode")}</span>
          </div>
          {elevated === false && (
            <button
              type="button"
              onClick={onElevate}
              className="mt-2 w-full cursor-pointer rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-zinc-200 transition-colors hover:bg-white/12"
            >
              {t("sidebar.relaunchAdmin")}
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
