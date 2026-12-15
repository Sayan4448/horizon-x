import { PageHeader } from "../components/PageHeader";
import { useI18n } from "../lib/i18n";

/** Mises à jour des logiciels installés et sauvegardes de jeux (contenu en cours de construction). */
export function Updates() {
  const { t } = useI18n();
  return (
    <div className="animate-rise">
      <PageHeader title={t("sidebar.updates")} />
    </div>
  );
}
