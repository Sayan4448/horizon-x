import type { ReactNode } from "react";

export function PageHeader({ title, counter, children }: { title: string; counter?: string; children?: ReactNode }) {
  return (
    <header className="mb-6 flex items-end justify-between gap-4">
      <div>
        <h1 className="dot text-3xl text-white">{title}</h1>
        {counter && <p className="dot mt-1 text-xs text-zinc-500">{counter}</p>}
      </div>
      {children}
    </header>
  );
}

export const buttonClass =
  "glass cursor-pointer rounded-xl px-4 py-2 text-sm text-zinc-200 transition-colors duration-150 hover:bg-white/10 disabled:cursor-wait disabled:opacity-50";

export const primaryButtonClass =
  "cursor-pointer rounded-xl border border-accent/60 bg-accent/80 px-5 py-2.5 text-sm font-medium text-white shadow-[0_0_24px_-6px_var(--color-accent)] transition-colors duration-150 hover:bg-accent disabled:cursor-wait disabled:opacity-50";
