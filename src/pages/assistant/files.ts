import type { Attachment } from "../../lib/api";
import { translate, type Lang } from "../../lib/i18n";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

const TEXT_EXT = /\.(txt|log|ini|cfg|json|toml|properties|ya?ml|md|csv|xml|conf|lang)$/i;

/** Lit des fichiers en pièces jointes (base64 sans préfixe data:). Les fichiers trop lourds sont refusés. */
export async function readAttachments(files: File[], lang: Lang): Promise<{ added: Attachment[]; errors: string[] }> {
  const added: Attachment[] = [];
  const errors: string[] = [];
  for (const file of files) {
    if (file.size > MAX_FILE_BYTES) {
      errors.push(translate(lang, "assistant.fileTooBig", { name: file.name }));
      continue;
    }
    try {
      const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      const mime = file.type || (TEXT_EXT.test(file.name) ? "text/plain" : "application/octet-stream");
      added.push({ name: file.name || translate(lang, "assistant.file"), mime, data: url.slice(url.indexOf(",") + 1) });
    } catch {
      errors.push(translate(lang, "assistant.fileUnreadable", { name: file.name }));
    }
  }
  return { added, errors };
}

export const isImage = (a: Attachment) => a.mime.startsWith("image/");
export const dataUrl = (a: Attachment) => `data:${a.mime};base64,${a.data}`;
