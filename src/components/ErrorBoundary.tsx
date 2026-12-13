import { Component, type ReactNode } from "react";
import { useI18n } from "../lib/i18n";

function Title() {
  return <>{useI18n().t("common.renderError")}</>;
}

/** Une page qui plante affiche son erreur au lieu de vider toute la fenêtre. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="glass rounded-2xl p-6">
        <div className="dot text-sm text-red-300"><Title /></div>
        <pre className="mt-3 text-xs whitespace-pre-wrap text-zinc-400">{this.state.error.message}</pre>
      </div>
    );
  }
}
