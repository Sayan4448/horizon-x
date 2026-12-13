// Lancer : node --experimental-strip-types src/locales/locales.test.ts
// Vérifie que l'anglais couvre toutes les clés du français, avec les mêmes variables {x}.
// @ts-ignore -- Node exige l'extension .ts ; tsc (moduleResolution bundler) la refuse sans allowImportingTsExtensions.
import { fr } from "./fr.ts";
// @ts-ignore -- idem
import { en } from "./en.ts";

const vars = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
const frDict: Record<string, string> = fr;
const enDict: Record<string, string | undefined> = en;

const errors: string[] = [];
for (const key of Object.keys(frDict)) {
  const text = enDict[key];
  if (text === undefined) errors.push(`clé absente en anglais : ${key}`);
  else if (!text.trim()) errors.push(`traduction vide : ${key}`);
  else if (vars(text) !== vars(frDict[key])) errors.push(`variables différentes pour ${key} : fr {${vars(frDict[key])}} / en {${vars(text)}}`);
}
for (const key of Object.keys(enDict)) if (!(key in frDict)) errors.push(`clé anglaise inconnue du français : ${key}`);

if (errors.length) throw new Error(errors.join("\n"));
console.log(`ok : ${Object.keys(frDict).length} clés, anglais complet`);
