import { useEffect, useState } from "react";
import { Sidebar, type Page } from "./components/Sidebar";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { TitleBar } from "./components/TitleBar";
import { Splash } from "./components/Splash";
import { api } from "./lib/api";
import { errorText } from "./components/format";
import { useI18n } from "./lib/i18n";
import { Library } from "./pages/Library";
import { Optimizer } from "./pages/Optimizer";
import { Assistant } from "./pages/Assistant";
import { Specs } from "./pages/Specs";
import { Updates } from "./pages/Updates";
import { Settings } from "./pages/Settings";
import { Wizard } from "./pages/Wizard";
import { installSfx } from "./lib/sfx";
import { withViewTransition } from "./lib/motion";

const WIZARD_KEY = "wizardDone";

export default function App() {
  const [wizardDone, setWizardDone] = useState(() => localStorage.getItem(WIZARD_KEY) === "1");
  const [page, setPage] = useState<Page>("library");
  const [elevated, setElevated] = useState<boolean | null>(null);
  const [elevateError, setElevateError] = useState<string | null>(null);
  const [splash, setSplash] = useState(true); // App n'est monté qu'une fois par lancement
  const { lang } = useI18n();

  useEffect(installSfx, []);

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
      <TitleBar />
      {!wizardDone ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Wizard onDone={finishWizard} elevated={elevated} onElevate={elevate} />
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
            </ErrorBoundary>
          </main>
        </div>
      )}
    </div>
  );
}
