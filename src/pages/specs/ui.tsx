import type { ReactNode } from "react";
import { formatNumber } from "../../components/format";
import type { Lang } from "../../lib/i18n";

export function Card({ label, title, children, className = "" }: { label: string; title?: string; children?: ReactNode; className?: string }) {
  return (
    <section className={`glass shine rounded-3xl p-6 ${className}`}>
      <div className="dot text-[11px] text-accent-2">{label}</div>
      {title && <h2 className="mt-2 text-lg font-medium leading-snug text-white">{title}</h2>}
      {children && <div className={title ? "mt-5" : "mt-3"}>{children}</div>}
    </section>
  );
}

export function Stats({ items }: { items: [string, string][] }) {
  return (
    <div className="flex flex-wrap gap-x-8 gap-y-4">
      {items.map(([value, unit]) => (
        <div key={unit}>
          <div className="dot text-3xl leading-none text-white">{value}</div>
          <div className="mt-1.5 text-xs text-zinc-500">{unit}</div>
        </div>
      ))}
    </div>
  );
}

export function Bar({ pct, warn, label }: { pct: number; warn?: boolean; label: string }) {
  const value = Math.min(Math.max(pct, 0), 100);
  return (
    <div
      className="h-2 overflow-hidden rounded-full bg-white/5"
      role="meter"
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={`h-full rounded-full bg-gradient-to-r ${warn ? "from-amber-400 to-red-400" : "from-accent to-accent-2"}`}
        style={{ width: `${value}%`, transition: "width 0.8s var(--ease-out-expo)" }}
      />
    </div>
  );
}

export const gb = (bytes: number, lang: Lang) => formatNumber(bytes / 1024 ** 3, lang, 1);

export function formatUptime(secs: number, lang: Lang): string {
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  return d ? `${d} ${lang === "fr" ? "j" : "d"} ${h} h ${m} min` : `${h} h ${m} min`;
}
