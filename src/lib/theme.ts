// Thème visuel : attribut data-theme sur <html>, lu par index.css. Choix enregistré localement.
export type Theme = "nouveau" | "aurore" | "classique";
export const THEMES: { id: Theme; swatch: [string, string, string] }[] = [
  { id: "nouveau", swatch: ["#8b6cff", "#3ee0d0", "#4f46e5"] },
  { id: "aurore", swatch: ["#ff4fa3", "#3d8bff", "#7a3cff"] },
  { id: "classique", swatch: ["#8b6cff", "#3ee0d0", "#18181b"] },
];
const KEY = "theme";
export const savedTheme = () => localStorage.getItem(KEY) as Theme | null;
export function applyTheme(t: Theme) {
  localStorage.setItem(KEY, t);
  document.documentElement.dataset.theme = t;
}
document.documentElement.dataset.theme = savedTheme() ?? "nouveau";

// Glassmorphism (verre réfractant façon Apple) : coûteux pour le GPU, donc auto seulement sur un PC costaud.
const GLASS_KEY = "glass";
export const strongPc = () => navigator.hardwareConcurrency >= 8 && ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) >= 8;
export const glassEnabled = () => {
  const v = localStorage.getItem(GLASS_KEY);
  return v === null ? strongPc() : v === "1";
};
export function setGlass(on: boolean) {
  localStorage.setItem(GLASS_KEY, on ? "1" : "0");
  document.documentElement.dataset.glass = on ? "on" : "off";
}
document.documentElement.dataset.glass = glassEnabled() ? "on" : "off";
// Filtre de réfraction utilisé par backdrop-filter (Chromium/WebView2) : déforme légèrement ce qui est derrière.
document.body.insertAdjacentHTML(
  "beforeend",
  `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="hx-refract" x="0" y="0" width="100%" height="100%">
<feTurbulence type="fractalNoise" baseFrequency="0.008 0.012" numOctaves="2" seed="4" result="n"/>
<feGaussianBlur in="n" stdDeviation="2" result="b"/>
<feDisplacementMap in="SourceGraphic" in2="b" scale="38" xChannelSelector="R" yChannelSelector="G"/></filter></svg>`,
);
