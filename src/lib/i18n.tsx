// Traduction FR/EN. Clés plates (`"page.section.texte"`), variables `{nom}`.
// Langue : choix enregistré (localStorage), sinon langue de Windows, sinon français.
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { fr } from "../locales/fr";
import { en } from "../locales/en";
import { ja } from "../locales/ja";

export type Lang = "fr" | "en" | "ja";
export type MessageKey = keyof typeof fr;

const DICTS: Record<Lang, Partial<Record<MessageKey, string>>> = { fr, en, ja };
const STORAGE_KEY = "lang";

function initialLang(): Lang {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === "fr" || saved === "en" || saved === "ja") return saved;
  const nav = navigator.language.toLowerCase();
  return nav.startsWith("fr") ? "fr" : nav.startsWith("ja") ? "ja" : "en";
}

/** Remplace `{nom}` par vars.nom. Clé absente en anglais : texte français. */
export function translate(lang: Lang, key: MessageKey, vars?: Record<string, string | number>): string {
  const text = DICTS[lang][key] ?? (lang === "ja" ? en[key] : undefined) ?? fr[key] ?? key;
  return vars ? text.replace(/\{(\w+)\}/g, (m, name) => (name in vars ? String(vars[name]) : m)) : text;
}

interface I18n {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
}

const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const setLang = useCallback((l: Lang) => {
    localStorage.setItem(STORAGE_KEY, l);
    document.documentElement.lang = l;
    setLangState(l);
  }, []);
  const t = useCallback((key: MessageKey, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang]);
  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useI18n doit être utilisé sous <I18nProvider>");
  return ctx;
}
