export function Badge({ children }: { children: string }) {
  return (
    <span className="dot rounded-md border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] text-zinc-400">
      {children}
    </span>
  );
}
