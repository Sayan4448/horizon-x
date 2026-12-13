import { useRef, useState } from "react";
import type { Attachment, Skill } from "../../lib/api";
import { primaryButtonClass } from "../../components/PageHeader";
import { dataUrl, isImage } from "./files";
import { useI18n } from "../../lib/i18n";

/** Cible de contexte : `game:<id>`. */
export interface Target {
  key: string;
  kind: "game";
  label: string;
  sub: string;
}

interface Props {
  input: string;
  setInput: (text: string) => void;
  attachments: Attachment[];
  onRemoveAttachment: (index: number) => void;
  onAddFiles: (files: File[]) => void;
  refs: Target[];
  onAddRef: (t: Target) => void;
  onRemoveRef: (key: string) => void;
  targets: Target[] | null;
  skills: Skill[];
  skill: string | null;
  onSkill: (id: string | null) => void;
  hint: string | null;
  placeholder: string;
  canSend: boolean;
  onSend: () => void;
}

const chip = "flex max-w-56 items-center gap-1.5 rounded-lg border px-2 py-1 text-xs";

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className="cursor-pointer text-zinc-400 hover:text-white">
      ×
    </button>
  );
}

export function Composer(p: Props) {
  const area = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const { t } = useI18n();

  // Autocomplétion « @ » : mot en cours juste avant le curseur.
  const mention = dismissed ? null : p.input.slice(0, caret).match(/(?:^|\s)@([^\s@]*)$/);
  const query = mention?.[1].toLowerCase() ?? "";
  const taken = new Set(p.refs.map((r) => r.key));
  const matches = mention
    ? (p.targets ?? []).filter((x) => !taken.has(x.key) && x.label.toLowerCase().includes(query)).slice(0, 8)
    : [];
  const index = Math.min(active, Math.max(matches.length - 1, 0));

  const update = (text: string, pos: number) => {
    p.setInput(text);
    setCaret(pos);
    setDismissed(false);
    setActive(0);
  };

  const pick = (target: Target) => {
    const start = caret - (mention?.[1].length ?? 0) - 1;
    const text = p.input.slice(0, start) + p.input.slice(caret);
    p.onAddRef(target);
    update(text, start);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(start, start);
    });
  };

  const insertAt = () => {
    const el = area.current;
    const pos = el?.selectionStart ?? p.input.length;
    const before = p.input.slice(0, pos);
    const add = before && !/\s$/.test(before) ? " @" : "@";
    update(before + add + p.input.slice(pos), pos + add.length);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(pos + add.length, pos + add.length);
    });
  };

  const currentSkill = p.skills.find((s) => s.id === p.skill);
  const hasChips = p.attachments.length > 0 || p.refs.length > 0 || currentSkill;

  return (
    <div className="border-t border-white/10 p-4">
      {p.skills.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label={t("assistant.quickActions")}>
          {p.skills.map((s) => (
            <button
              key={s.id}
              type="button"
              title={s.description}
              aria-pressed={p.skill === s.id}
              onClick={() => p.onSkill(p.skill === s.id ? null : s.id)}
              className={`cursor-pointer rounded-full border px-3 py-1 text-xs transition-colors ${
                p.skill === s.id
                  ? "border-accent/60 bg-accent/20 text-white"
                  : "border-white/10 bg-white/[0.03] text-zinc-400 hover:border-accent/40 hover:text-zinc-200"
              }`}
            >
              {s.name}
            </button>
          ))}
        </div>
      )}

      {hasChips && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {currentSkill && (
            <span className={`${chip} border-accent/50 bg-accent/15 text-white`}>
              <span className="dot text-[10px] text-accent-2">Skill</span>
              <span className="truncate">{currentSkill.name}</span>
              <RemoveButton label={t("assistant.removeSkill", { name: currentSkill.name })} onClick={() => p.onSkill(null)} />
            </span>
          )}
          {p.refs.map((r) => (
            <span key={r.key} className={`${chip} border-accent-2/40 bg-accent-2/10 text-zinc-100`} title={r.sub}>
              <span className="text-accent-2">@</span>
              <span className="truncate">{r.label}</span>
              <RemoveButton label={t("assistant.remove", { name: r.label })} onClick={() => p.onRemoveRef(r.key)} />
            </span>
          ))}
          {p.attachments.map((a, i) =>
            isImage(a) ? (
              <span key={i} className="group relative" title={a.name}>
                <img src={dataUrl(a)} alt={a.name} className="size-14 rounded-lg border border-white/10 object-cover" />
                <button
                  type="button"
                  onClick={() => p.onRemoveAttachment(i)}
                  aria-label={t("assistant.remove", { name: a.name })}
                  className="absolute -top-1.5 -right-1.5 grid size-5 cursor-pointer place-items-center rounded-full bg-zinc-800 text-xs text-zinc-200 ring-1 ring-white/20 hover:bg-red-500"
                >
                  ×
                </button>
              </span>
            ) : (
              <span key={i} className={`${chip} border-white/10 bg-white/5 text-zinc-200`} title={a.name}>
                <span className="font-mono text-[10px] text-zinc-500">{a.name.split(".").pop()?.toUpperCase().slice(0, 4) || t("assistant.fileTag")}</span>
                <span className="truncate">{a.name}</span>
                <RemoveButton label={t("assistant.remove", { name: a.name })} onClick={() => p.onRemoveAttachment(i)} />
              </span>
            ),
          )}
        </div>
      )}

      {p.hint && <p className="mb-2 text-xs text-amber-300/90">{p.hint}</p>}

      <form
        className="relative flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (p.canSend) p.onSend();
        }}
      >
        {matches.length > 0 && (
          <div role="listbox" aria-label={t("assistant.targets")} className="glass absolute bottom-full left-0 z-30 mb-2 w-80 animate-rise rounded-2xl bg-zinc-950/90 p-1.5">
            {matches.map((m, i) => (
              <button
                key={m.key}
                type="button"
                role="option"
                aria-selected={i === index}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(m)}
                className={`flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-sm ${i === index ? "bg-accent/20 text-white" : "text-zinc-300"}`}
              >
                <span className="dot w-10 shrink-0 text-[9px] text-accent-2">{t("assistant.gameTag")}</span>
                <span className="min-w-0 flex-1 truncate">{m.label}</span>
                <span className="shrink-0 truncate text-[11px] text-zinc-500">{m.sub}</span>
              </button>
            ))}
          </div>
        )}
        {mention && p.targets && matches.length === 0 && (
          <div className="glass absolute bottom-full left-0 z-30 mb-2 rounded-xl bg-zinc-950/90 px-3 py-2 text-xs text-zinc-400">
            {t("assistant.noTargetMatch")}
          </div>
        )}

        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            p.onAddFiles(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          aria-label={t("assistant.attach")}
          title={t("assistant.attachHint")}
          className="glass grid size-10 shrink-0 cursor-pointer place-items-center rounded-xl text-zinc-400 hover:text-white"
        >
          <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="m21 11-8.5 8.5a5 5 0 0 1-7-7L14 4a3.5 3.5 0 0 1 5 5l-8.6 8.6a2 2 0 0 1-2.8-2.8L15.5 7" />
          </svg>
        </button>
        <button
          type="button"
          onClick={insertAt}
          aria-label={t("assistant.addTarget")}
          title={t("assistant.addTargetHint")}
          className="glass grid size-10 shrink-0 cursor-pointer place-items-center rounded-xl text-sm text-zinc-400 hover:text-white"
        >
          @
        </button>

        <textarea
          ref={area}
          value={p.input}
          onChange={(e) => update(e.target.value, e.target.selectionStart)}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData.files);
            if (files.length) {
              e.preventDefault();
              p.onAddFiles(files);
            }
          }}
          onKeyDown={(e) => {
            if (matches.length) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setActive((index + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
                return;
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                pick(matches[index]);
                return;
              }
            }
            if (mention && e.key === "Escape") {
              e.preventDefault();
              setDismissed(true);
              return;
            }
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (p.canSend) p.onSend();
            }
          }}
          rows={1}
          placeholder={p.placeholder}
          aria-label={t("assistant.message")}
          className="max-h-40 min-h-10 flex-1 resize-none rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2.5 text-sm text-white [field-sizing:content] placeholder:text-zinc-500 focus:border-accent/60 focus:outline-none"
        />
        <button type="submit" className={primaryButtonClass} disabled={!p.canSend}>
          {t("assistant.send")}
        </button>
      </form>
      <p className="mt-2 text-[11px] text-zinc-600">{t("assistant.keysHint")}</p>
    </div>
  );
}
