import { Icon } from "./Icon";
import { Logo } from "./Logo";

export type Page = "library" | "optimizer" | "assistant" | "specs" | "settings";

const ITEMS: { id: Page; label: string; icon: string }[] = [
  { id: "library", label: "Bibliothèque", icon: "M4 5h16v14H4zM4 9h16M9 5v14" },
  { id: "optimizer", label: "Optimiseur PC", icon: "M13 3 5 14h6l-1 7 8-11h-6z" },
  { id: "assistant", label: "Assistant IA", icon: "M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" },
  { id: "specs", label: "Specs matérielles", icon: "M7 7h10v10H7zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4" },
  { id: "settings", label: "Paramètres", icon: "M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4" },
];

interface Props {
  page: Page;
  onNavigate: (p: Page) => void;
  elevated: boolean | null;
  onElevate: () => void;
}

export function Sidebar({ page, onNavigate, elevated, onElevate }: Props) {
  return (
    <aside className="glass m-3 mr-0 flex w-60 shrink-0 flex-col overflow-y-auto rounded-2xl p-4">
      <div className="mb-8 flex items-center gap-3 px-2 pt-1">
        <Logo className="size-10 drop-shadow-[0_0_14px_rgb(139_108_255/0.45)]" />
        <div>
          <div className="dot text-xl leading-none text-white">Horizon X</div>
          <div className="dot mt-1 text-[10px] text-zinc-500">games · tweaks · ai</div>
        </div>
      </div>

      <nav className="flex flex-col gap-1">
        {ITEMS.map((item) => {
          const active = item.id === page;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={active ? "page" : undefined}
              className={`relative flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors duration-150 ${
                active
                  ? "bg-white/10 text-white shadow-[inset_0_1px_0_0_rgb(255_255_255/0.08)]"
                  : "text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
              }`}
            >
              {active && <span className="absolute top-2.5 bottom-2.5 left-0 w-0.5 rounded-full bg-accent" />}
              <span className={active ? "text-accent" : ""}>
                <Icon d={item.icon} />
              </span>
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="mt-auto rounded-xl border border-white/10 bg-white/[0.03] p-3">
        <div className="flex items-center gap-2">
          <span className={`size-2 rounded-full ${elevated ? "bg-accent-2 shadow-[0_0_8px_var(--color-accent-2)]" : "bg-amber-400"}`} />
          <span className="dot text-[11px] text-zinc-300">{elevated ? "Mode admin" : "Mode standard"}</span>
        </div>
        {elevated === false && (
          <button
            type="button"
            onClick={onElevate}
            className="mt-2 w-full cursor-pointer rounded-lg bg-white/5 px-2 py-1.5 text-xs text-zinc-300 transition-colors hover:bg-white/10"
          >
            Relancer en administrateur
          </button>
        )}
      </div>
    </aside>
  );
}
