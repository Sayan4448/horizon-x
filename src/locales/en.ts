import type { fr } from "./fr";

export const en: Partial<Record<keyof typeof fr, string>> = {
  "titlebar.minimize": "Minimize",
  "titlebar.maximize": "Maximize",
  "titlebar.restore": "Restore",
  "titlebar.close": "Close",

  "update.available": "Update {version}",
  "update.install": "Update now",
  "update.downloading": "Downloading… {percent}%",
  "update.installing": "Installing…",
  "update.upToDate": "Up to date",
  "update.checking": "Checking for updates…",
  "update.error": "Update failed: {message}",
  "update.notes": "What's new in {version}",
  "update.later": "Later",
  "update.restartHint": "Horizon X will restart automatically.",
};
