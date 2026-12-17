import { useEffect, useState } from "react";
import { api, type BrowserInfo, type TrimResult } from "../../lib/api";
import { buttonClass, primaryButtonClass } from "../../components/PageHeader";
import { Switch } from "../../components/Switch";
import { useFormat } from "../../components/format";
import { useI18n } from "../../lib/i18n";
import { play } from "../../lib/sfx";

export function BrowserPanel() {
  const [browsers, setBrowsers] = useState<BrowserInfo[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [error, setError] = useState<string | null>(null);
  const { t } = useI18n();
  const { bytes, err } = useFormat();

  const load = () => {
    api
      .browserList()
      .then(setBrowsers)
      .catch((e) => setError(err(e)));
  };

  useEffect(() => {
    load();
    const id = window.setInterval(() => {
      if (!document.hidden) load();
    }, 5000);
    return () => window.clearInterval(id);
  }, []);

  const updateOne = (next: BrowserInfo) =>
    setBrowsers((list) => list?.map((b) => (b.id === next.id ? next : b)) ?? null);

  const togglePolicy = (b: BrowserInfo, setting: string, enabled: boolean) => {
    setBusyId(`${b.id}:${setting}`);
    api
      .browserSetPolicy(b.id, setting, enabled)
      .then((next) => {
        updateOne(next);
        setFeedback((f) => ({ ...f, [b.id]: { ok: true, text: t("browser.policyUpdated") } }));
      })
      .catch((e) => setFeedback((f) => ({ ...f, [b.id]: { ok: false, text: err(e) } })))
      .finally(() => setBusyId(null));
  };

  const optimizeSafe = (b: BrowserInfo) => {
    setBusyId(`${b.id}:opt`);
    api
      .browserOptimizeSafe(b.id)
      .then((next) => {
        updateOne(next);
        play("success");
        setFeedback((f) => ({ ...f, [b.id]: { ok: true, text: t("browser.optimizedSafe") } }));
      })
      .catch((e) => setFeedback((f) => ({ ...f, [b.id]: { ok: false, text: err(e) } })))
      .finally(() => setBusyId(null));
  };

  const trimRam = (b: BrowserInfo) => {
    setBusyId(`${b.id}:trim`);
    api
      .browserTrimRam(b.id)
      .then((res: TrimResult) => {
        play("success");
        setFeedback((f) => ({
          ...f,
          [b.id]: {
            ok: true,
            text: t("browser.ramTrimmed", {
              before: bytes(res.beforeBytes),
              after: bytes(res.afterBytes),
              freed: bytes(res.freedBytes),
            }),
          },
        }));
        load();
      })
      .catch((e) => setFeedback((f) => ({ ...f, [b.id]: { ok: false, text: err(e) } })))
      .finally(() => setBusyId(null));
  };

  const cleanCache = (b: BrowserInfo) => {
    setBusyId(`${b.id}:cache`);
    api
      .browserCleanCache(b.id)
      .then((res) => {
        play("success");
        setFeedback((f) => ({
          ...f,
          [b.id]: { ok: true, text: `${res.message} (${bytes(res.freedBytes)})` },
        }));
        load();
      })
      .catch((e) => setFeedback((f) => ({ ...f, [b.id]: { ok: false, text: err(e) } })))
      .finally(() => setBusyId(null));
  };

  const totalRam = browsers?.reduce((s, b) => s + b.ramBytes, 0) ?? 0;

  return (
    <div className="mb-6 flex flex-col gap-4">
      <section className="glass-liquid rounded-3xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="dot text-[11px] text-accent-2">{t("browser.title")}</div>
            <h2 className="mt-1.5 text-base font-medium text-white">{t("browser.subtitle")}</h2>
            <p className="mt-1 text-xs leading-relaxed text-zinc-400">{t("browser.safeGuarantee")}</p>
          </div>
          <div className="rounded-2xl border border-white/15 bg-white/[0.04] px-4 py-2.5 text-right">
            <div className="text-[10px] tracking-wider text-zinc-400 uppercase">{t("browser.totalRam")}</div>
            <div className={`dot mt-0.5 text-2xl ${totalRam >= 2 * 1024 ** 3 ? "text-amber-300" : "text-accent-2"}`}>
              {browsers === null ? "…" : bytes(totalRam)}
            </div>
          </div>
        </div>
      </section>

      {error && <p className="glass rounded-xl px-4 py-3 text-xs text-red-300">{error}</p>}

      {browsers === null && (
        <div className="grid gap-4 lg:grid-cols-2">
          {Array.from({ length: 2 }, (_, i) => (
            <div key={i} className="glass h-56 animate-pulse rounded-3xl" />
          ))}
        </div>
      )}

      {browsers?.length === 0 && (
        <p className="glass rounded-2xl p-5 text-sm text-zinc-400">{t("browser.noneFound")}</p>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {browsers?.map((b) => {
          const heavyRam = b.ramBytes >= 2 * 1024 ** 3;
          const fb = feedback[b.id];
          const busy = busyId?.startsWith(`${b.id}:`) ?? false;
          return (
            <article
              key={b.id}
              className={`glass shine flex flex-col gap-4 rounded-3xl p-6 ${
                heavyRam ? "border-amber-400/30" : ""
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className={`size-2 rounded-full ${b.running ? "bg-accent-2 shadow-[0_0_8px_var(--color-accent-2)]" : "bg-zinc-600"}`} />
                    <h3 className="text-base font-medium text-white">{b.name}</h3>
                    {b.running && (
                      <span className="dot rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-zinc-400">
                        {t("browser.processes", { n: b.processCount })}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-zinc-400">
                    {t("browser.cacheSize", { size: bytes(b.cacheBytes) })}
                  </p>
                </div>
                <div className="text-right">
                  <div className={`dot text-xl tabular-nums ${heavyRam ? "text-amber-300" : b.running ? "text-white" : "text-zinc-500"}`}>
                    {b.running ? bytes(b.ramBytes) : t("browser.closed")}
                  </div>
                  <div className="text-[10px] text-zinc-500">RAM</div>
                </div>
              </div>

              {b.supportsPolicies && (
                <div className="space-y-2.5 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                  <PolicyRow
                    label={t("browser.memorySaver")}
                    desc={t("browser.memorySaverDesc")}
                    checked={b.memorySaver}
                    disabled={busy}
                    onChange={(v) => togglePolicy(b, "memory_saver", v)}
                  />
                  <PolicyRow
                    label={t("browser.backgroundOff")}
                    desc={t("browser.backgroundOffDesc")}
                    checked={b.backgroundOff}
                    disabled={busy}
                    onChange={(v) => togglePolicy(b, "background_off", v)}
                  />
                  <PolicyRow
                    label={t("browser.preloadOff")}
                    desc={t("browser.preloadOffDesc")}
                    checked={b.preloadOff}
                    disabled={busy}
                    onChange={(v) => togglePolicy(b, "preload_off", v)}
                  />
                </div>
              )}

              <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                {b.supportsPolicies && (
                  <button type="button" className={primaryButtonClass} disabled={busy} onClick={() => optimizeSafe(b)}>
                    {busyId === `${b.id}:opt` ? t("optimize.applying") : t("browser.optimizeSafe")}
                  </button>
                )}
                {b.running && (
                  <button type="button" className={buttonClass} disabled={busy} onClick={() => trimRam(b)}>
                    {busyId === `${b.id}:trim` ? "…" : t("browser.trimRam")}
                  </button>
                )}
                <button type="button" className={buttonClass} disabled={busy || b.cacheBytes === 0} onClick={() => cleanCache(b)}>
                  {busyId === `${b.id}:cache` ? "…" : t("browser.cleanCache")}
                </button>
              </div>

              {fb && (
                <p className={`text-xs ${fb.ok ? "text-accent-2" : "text-red-300"}`} role="status">
                  {fb.text}
                </p>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}

function PolicyRow({
  label,
  desc,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  desc: string;
  checked: boolean;
  disabled: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <div className="text-xs font-medium text-zinc-100">{label}</div>
        <div className="text-[11px] text-zinc-500">{desc}</div>
      </div>
      <Switch checked={checked} onChange={onChange} disabled={disabled} label={label} />
    </div>
  );
}
