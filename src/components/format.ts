// Formats dépendant de la langue (nombres, tailles, durées, dates relatives, erreurs).
import { errorText as rawErrorText } from "../lib/api";
import { translate, useI18n, type Lang, type MessageKey } from "../lib/i18n";

export const locale = (lang: Lang) => ({ fr: "fr-FR", en: "en-US", ja: "ja-JP" })[lang];

export function formatNumber(value: number, lang: Lang, digits = 0): string {
  return value.toLocaleString(locale(lang), { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** 1,5 Go / 1.5 GB */
export function formatBytes(bytes: number, lang: Lang): string {
  const [kb, mb, gb] = lang === "fr" ? ["Ko", "Mo", "Go"] : ["KB", "MB", "GB"];
  if (bytes >= 1024 ** 3) return `${formatNumber(bytes / 1024 ** 3, lang, 1)} ${gb}`;
  if (bytes >= 1024 ** 2) return `${formatNumber(bytes / 1024 ** 2, lang)} ${mb}`;
  return `${formatNumber(bytes / 1024, lang)} ${kb}`;
}

/** Go / GB entiers, ex. capacité d'un disque ou de la RAM. */
export function gbUnit(lang: Lang): string {
  return lang === "fr" ? "Go" : "GB";
}

export function formatPlaytime(minutes: number | null, lang: Lang): string | null {
  if (!minutes) return null;
  return minutes < 60 ? `${minutes} min` : `${formatNumber(Math.round(minutes / 60), lang)} h`;
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 31536000],
  ["month", 2592000],
  ["week", 604800],
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
];

/** Secondes Unix -> « il y a 3 jours » / « 3 days ago », « hier » / « yesterday »… */
export function relativeTime(unixSeconds: number, lang: Lang): string {
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  const diff = unixSeconds - Date.now() / 1000;
  for (const [unit, size] of UNITS) {
    if (Math.abs(diff) >= size) return rtf.format(Math.round(diff / size), unit);
  }
  return rtf.format(0, "second");
}

/** Erreur Tauri -> texte ; seul « droits admin requis » est un texte du front. */
export function errorText(e: unknown, lang: Lang): string {
  return (e as { kind?: string } | undefined)?.kind === "needsAdmin" ? translate(lang, "common.needsAdmin") : rawErrorText(e);
}

/** Texte du backend traduit par clé dérivée de l'id ; repli sur le texte reçu. */
export function backendText(lang: Lang, key: string, fallback: string): string {
  const text = translate(lang, key as MessageKey);
  return text === key ? fallback : text;
}

export function useFormat() {
  const { lang } = useI18n();
  return {
    lang,
    num: (value: number, digits = 0) => formatNumber(value, lang, digits),
    bytes: (bytes: number) => formatBytes(bytes, lang),
    gb: gbUnit(lang),
    playtime: (minutes: number | null) => formatPlaytime(minutes, lang),
    ago: (unixSeconds: number) => relativeTime(unixSeconds, lang),
    err: (e: unknown) => errorText(e, lang),
    backend: (key: string, fallback: string) => backendText(lang, key, fallback),
  };
}
