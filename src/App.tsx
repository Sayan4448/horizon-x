import { Suspense, lazy, useEffect, useState } from "react";
import { Sidebar, type Page } from "./components/Sidebar";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { TitleBar } from "./components/TitleBar";
import { Splash } from "./components/Splash";
import { api } from "./lib/api";
import { errorText } from "./components/format";
import { useI18n } from "./lib/i18n";
import { Library } from "./pages/Library";
import { installSfx } from "./lib/sfx";
import { installGlassGlow } from "./components/glassGlow";
import { withViewTransition } from "./lib/motion";

// Pages lourdes chargées à la demande : démarrage plus léger, la bibliothèque reste immédiate.
import { ThemePicker } from "./components/ThemePicker";
import { savedTheme } from "./lib/theme";
const Optimizer = lazy(() => import("./pages/Optimizer").then((m) => ({ default: m.Optimizer })));
const Assistant = lazy(() => import("./pages/Assistant").then((m) => ({ default: m.Assistant })));
const Specs = lazy(() => import("./pages/Specs").then((m) => ({ default: m.Specs })));
const Updates = lazy(() => import("./pages/Updates").then((m) => ({ default: m.Updates })));
const Settings = lazy(() => import("./pages/Settings").then((m) => ({ default: m.Settings })));
const Wizard = lazy(() => import("./pages/Wizard").then((m) => ({ default: m.Wizard })));

const WIZARD_KEY = "wizardDone";

export default function App() {
  const [wizardDone, setWizardDone] = useState(() => localStorage.getItem(WIZARD_KEY) === "1");
  const [page, setPage] = useState<Page>("library");
  const [elevated, setElevated] = useState<boolean | null>(null);
  const [elevateError, setElevateError] = useState<string | null>(null);
  const [themeChosen, setThemeChosen] = useState(() => savedTheme() !== null);
  const [splash, setSplash] = useState(true); // App n'est monté qu'une fois par lancement
  const { lang, t } = useI18n();

  useEffect(installSfx, []);
  useEffect(installGlassGlow, []);

  useEffect(() => {
    api.isElevated().then(setElevated).catch(() => setElevated(false));
  }, []);

  const elevate = () => api.relaunchAsAdmin().catch((e) => setElevateError(errorText(e, lang)));

  const finishWizard = () => {
    localStorage.setItem(WIZARD_KEY, "1");
    setWizardDone(true);
  };

  return (
    <div className="flex h-full flex-col">
      {splash && <Splash onDone={() => setSplash(false)} />}
      {!splash && !themeChosen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-8 backdrop-blur-md">
          <div className="glass w-full max-w-3xl animate-rise rounded-3xl p-6">
            <h2 className="dot text-2xl text-white">{t("theme.title")}</h2>
            <p className="mt-1 mb-4 text-sm text-zinc-400">{t("theme.firstRun")}</p>
            <ThemePicker onPick={() => setTimeout(() => setThemeChosen(true), 350)} />
          </div>
        </div>
      )}
      <TitleBar />
      {!wizardDone ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Suspense fallback={null}>
            <Wizard onDone={finishWizard} elevated={elevated} onElevate={elevate} />
          </Suspense>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          <Sidebar page={page} onNavigate={(p) => p !== page && withViewTransition(() => setPage(p))} elevated={elevated} onElevate={elevate} />
          <main className="min-w-0 flex-1 overflow-y-auto p-8 [view-transition-name:page]">
            {elevateError && (
              <p className="glass mb-4 rounded-xl px-4 py-3 text-sm text-red-300" role="alert">
                {elevateError}
              </p>
            )}
            <ErrorBoundary key={page}>
              <Suspense fallback={null}>
              {page === "library" && <Library />}
              {page === "optimizer" && <Optimizer elevated={elevated} onElevate={elevate} />}
              {page === "assistant" && <Assistant />}
              {page === "specs" && <Specs />}
              {page === "updates" && <Updates />}
              {page === "settings" && (
                <Settings
                  onRestartWizard={() => {
                    localStorage.removeItem(WIZARD_KEY);
                    setWizardDone(false);
                  }}
                />
              )}
              </Suspense>
            </ErrorBoundary>
          </main>
        </div>
      )}
    </div>
  );
}
