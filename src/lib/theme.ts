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
