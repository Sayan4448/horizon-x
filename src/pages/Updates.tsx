import { useState } from "react";
import { PageHeader } from "../components/PageHeader";
import { useI18n } from "../lib/i18n";
import { SoftwarePanel } from "./updates/SoftwarePanel";
import { SavesPanel } from "./updates/SavesPanel";

type Tab = "software" | "saves";

/** Mises à jour des logiciels installés (winget) et sauvegardes de jeux. */
export function Updates() {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>("software");
  return (
    <div className="animate-rise">
      <PageHeader title={t("sidebar.updates")}>
        <div className="glass flex gap-1 rounded-xl p-1" role="tablist">
          {(["software", "saves"] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              data-sfx="switch"
              className={`cursor-pointer rounded-lg px-4 py-1.5 text-sm transition-colors duration-150 ${
                tab === id ? "bg-accent/80 text-white shadow-[0_0_18px_-6px_var(--color-accent)]" : "text-zinc-400 hover:bg-white/10 hover:text-zinc-200"
              }`}
            >
              {t(id === "software" ? "updates.tab.software" : "updates.tab.saves")}
            </button>
          ))}
        </div>
      </PageHeader>
      {/* Les deux panneaux restent montés : changer d'onglet n'interrompt pas une mise à jour en cours. */}
      <div hidden={tab !== "software"}>
        <SoftwarePanel />
      </div>
      <div hidden={tab !== "saves"}>
        <SavesPanel />
      </div>
    </div>
  );
}
