import type { ReactNode } from "react";
import { api } from "../lib/api";

export type TokenKind = "tweak" | "action" | "amazon";

interface Props {
  text: string;
  /** Jetons `[[kind:valeur]]` posés seuls sur une ligne. */
  renderToken?: (kind: TokenKind, value: string) => ReactNode;
  /** Blocs ```file:CHEMIN … ``` : réécriture complète proposée par l'IA. */
  renderFile?: (path: string, content: string) => ReactNode;
  /** Bloc ```horizon-tune``` : changements typés proposés par l'optimiseur de jeu. */
  renderTune?: (json: string) => ReactNode;
}

const TOKEN = /^\[\[(tweak|action|amazon):(.+)\]\]$/;

/** Markdown minimal (titres, listes, gras, italique, code, blocs ```) rendu en éléments React :
 *  jamais de HTML brut. */
export function Markdown({ text, renderToken, renderFile, renderTune }: Props) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: ReactNode[] } | null = null;
  const flush = () => {
    if (list) {
      const cls = `my-2 space-y-1 pl-5 ${list.ordered ? "list-decimal" : "list-disc"}`;
      blocks.push(list.ordered ? <ol key={blocks.length} className={cls}>{list.items}</ol> : <ul key={blocks.length} className={cls}>{list.items}</ul>);
    }
    list = null;
  };

  const lines = text.replace(/\r\n/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trimEnd();
    const fence = line.trim().match(/^```\s*(.*)$/);
    if (fence) {
      flush();
      const body: string[] = [];
      // Bloc non fermé (réponse tronquée) : jusqu'à la fin.
      while (++i < lines.length && !/^\s*```\s*$/.test(lines[i])) body.push(lines[i]);
      const info = fence[1].trim();
      const content = body.join("\n");
      if (info === "horizon-tune" && renderTune) {
        blocks.push(<div key={blocks.length} className="my-3">{renderTune(content)}</div>);
      } else if (info.startsWith("file:") && renderFile) {
        blocks.push(<div key={blocks.length} className="my-3">{renderFile(info.slice(5).trim(), content)}</div>);
      } else {
        blocks.push(
          <pre key={blocks.length} className="my-3 overflow-x-auto rounded-xl border border-white/10 bg-black/40 p-3 font-mono text-xs leading-relaxed text-zinc-200">
            {info && <div className="mb-2 text-[10px] tracking-wider text-zinc-500 uppercase">{info}</div>}
            <code>{content}</code>
          </pre>,
        );
      }
      continue;
    }

    const token = line.trim().match(TOKEN);
    const bullet = line.match(/^\s*([-*+]|\d+[.)])\s+(.*)$/);
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (token && renderToken) {
      flush();
      blocks.push(<div key={blocks.length} className="my-2">{renderToken(token[1] as TokenKind, token[2].trim())}</div>);
    } else if (bullet) {
      const ordered = /\d/.test(bullet[1]);
      if (list && list.ordered !== ordered) flush();
      list ??= { ordered, items: [] };
      list.items.push(<li key={i}>{inline(bullet[2])}</li>);
    } else {
      flush();
      if (heading) {
        const size = heading[1].length <= 2 ? "text-base" : "text-sm";
        blocks.push(<h3 key={blocks.length} className={`dot mt-4 mb-1 text-white ${size}`}>{inline(heading[2])}</h3>);
      } else if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
        blocks.push(<hr key={blocks.length} className="my-3 border-white/10" />);
      } else if (line.trim()) {
        blocks.push(<p key={blocks.length} className="my-1.5">{inline(line)}</p>);
      }
    }
  }
  flush();
  return <div className="text-sm leading-relaxed break-words text-zinc-300">{blocks}</div>;
}

function inline(text: string): ReactNode[] {
  return text.split(/(\[[^\]]+\]\(https:\/\/[^\s)]+\)|https:\/\/[^\s)\]]+|\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g).map((part, i) => {
    const link = part.match(/^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/) ?? (part.startsWith("https://") ? [part, part, part] : null);
    if (link)
      return (
        <a key={i} href={link[2]} onClick={(e) => (e.preventDefault(), confirm(`Ouvrir ${new URL(link[2]).host} ?`) && api.openUrl(link[2]))} className="text-accent-2 underline underline-offset-2 hover:text-white">
          {link[1]}
        </a>
      );
    if (part.length > 4 && part.startsWith("**") && part.endsWith("**"))
      return <strong key={i} className="font-semibold text-white">{part.slice(2, -2)}</strong>;
    if (part.length > 2 && part.startsWith("`") && part.endsWith("`"))
      return <code key={i} className="rounded bg-white/10 px-1 py-0.5 text-[0.85em] text-accent-2">{part.slice(1, -1)}</code>;
    if (part.length > 2 && part.startsWith("*") && part.endsWith("*")) return <em key={i}>{part.slice(1, -1)}</em>;
    return part;
  });
}
