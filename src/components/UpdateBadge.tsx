import { useEffect, useRef, useState } from "react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { useI18n } from "../lib/i18n";
import { api } from "../lib/api";

const RECHECK_MS = 6 * 60 * 60 * 1000;

type State =
  | { kind: "idle" }
  | { kind: "available"; update: Update }
  | { kind: "downloading"; update: Update; percent: number }
  | { kind: "installing"; update: Update }
  | { kind: "error"; update: Update; message: string };

/** Pastille de mise à jour de la titlebar : vérifie les Releases GitHub au démarrage puis toutes les 6 h.
 *  Avec « Mises à jour automatiques », une version trouvée au démarrage s'installe sans clic. */
export function UpdateBadge() {
  const { t } = useI18n();
  const [state, setState] = useState<State>({ kind: "idle" });
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const installRef = useRef<((update: Update) => void) | null>(null);

  useEffect(() => {
    const run = (atStartup: boolean) =>
      check()
        .then(async (update) => {
          if (!update) return;
          setState((s) => (s.kind === "idle" ? { kind: "available", update } : s));
          // Installation sans clic seulement au démarrage : jamais au milieu d'une utilisation.
          const auto = atStartup && (await api.getSettings().then((x) => x.autoInstallUpdates).catch(() => false));
          if (auto) installRef.current?.(update);
        })
        // Hors ligne ou dépôt sans release : pas de pastille, on réessaiera plus tard.
        .catch(() => {});
    run(true);
    const id = window.setInterval(() => run(false), RECHECK_MS);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!panelRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  const installUpdate = async (update: Update) => {
    let total = 0;
    let done = 0;
    setState({ kind: "downloading", update, percent: 0 });
    try {
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") total = event.data.contentLength ?? 0;
        if (event.event === "Progress") {
          done += event.data.chunkLength;
          setState({ kind: "downloading", update, percent: total ? Math.min(100, Math.round((done / total) * 100)) : 0 });
        }
        if (event.event === "Finished") setState({ kind: "installing", update });
      });
      await relaunch();
    } catch (e) {
      setState({ kind: "error", update, message: String(e) });
    }
  };
  installRef.current = installUpdate;

  if (state.kind === "idle") return null;
  const { update } = state;
  const install = () => installUpdate(update);

  const busy = state.kind === "downloading" || state.kind === "installing";
  const label =
    state.kind === "downloading"
      ? t("update.downloading", { percent: state.percent })
      : state.kind === "installing"
        ? t("update.installing")
        : t("update.available", { version: update.version });

  return (
    <div ref={panelRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="dot flex h-6 cursor-pointer items-center gap-1.5 rounded-full border border-accent-2/50 bg-accent-2/15 px-2.5 text-[10px] text-accent-2 shadow-[0_0_14px_-4px_var(--color-accent-2)] transition-colors hover:bg-accent-2/25"
      >
        <span className={`size-1.5 rounded-full bg-accent-2 ${busy ? "animate-pulse-dot" : ""}`} />
        {label}
      </button>

      {open && (
        <div className="glass absolute top-8 left-0 z-50 w-80 animate-rise rounded-2xl p-4 shadow-2xl">
          <div className="dot text-xs text-accent-2">{t("update.notes", { version: update.version })}</div>
          {update.body && (
            <p className="mt-2 max-h-40 overflow-y-auto text-xs leading-relaxed whitespace-pre-wrap text-zinc-300">{update.body}</p>
          )}
          {state.kind === "downloading" && (
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
              <div className="h-full bg-gradient-to-r from-accent to-accent-2 transition-[width] duration-300" style={{ width: `${state.percent}%` }} />
            </div>
          )}
          {state.kind === "error" && <p className="mt-2 text-xs text-red-300">{t("update.error", { message: state.message })}</p>}
          <p className="mt-3 text-[11px] text-zinc-500">{t("update.restartHint")}</p>
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              disabled={busy}
              className="cursor-pointer rounded-lg px-3 py-1.5 text-xs text-zinc-400 hover:bg-white/10 disabled:opacity-40"
            >
              {t("update.later")}
            </button>
            <button
              type="button"
              onClick={install}
              disabled={busy}
              className="cursor-pointer rounded-lg border border-accent/60 bg-accent/80 px-3 py-1.5 text-xs font-medium text-white shadow-[0_0_18px_-6px_var(--color-accent)] hover:bg-accent disabled:cursor-wait disabled:opacity-60"
            >
              {busy ? label : t("update.install")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
