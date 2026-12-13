import { useEffect, useRef, useState, type DragEvent } from "react";
import {
  api,
  errorText,
  type ActionInfo,
  type Attachment,
  type ChatMessage,
  type Instance,
  type Provider,
  type Settings,
  type Skill,
  type TweakState,
} from "../lib/api";
import { PageHeader, buttonClass } from "../components/PageHeader";
import { Markdown, type TokenKind } from "../components/Markdown";
import { ProviderPicker } from "./assistant/ProviderPicker";
import { Composer, type Target } from "./assistant/Composer";
import { ActionButton, AmazonSearch, FileProposal, McOptimize, TweakToggle } from "./assistant/Widgets";
import { dataUrl, isImage, readAttachments } from "./assistant/files";

const PROVIDER_KEY = "aiProvider";
const SUGGESTIONS = [
  "Quelles optimisations activer pour mon PC ?",
  "Comment gagner des FPS sur mes jeux installés ?",
  "Mon PC est-il assez puissant pour jouer en 1440p ?",
];

/** Ce qu'un skill attend pour bien travailler, et la consigne par défaut si la saisie est vide. */
const SKILL_GUIDE: Record<string, { needs?: "game" | "instance" | "file"; hint?: string; prompt: string }> = {
  "game-optimizer": {
    needs: "game",
    hint: "Cible un jeu avec @ : l'optimiseur lit ses fichiers de config pour les réécrire.",
    prompt: "Optimise ce jeu pour maximiser les FPS.",
  },
  "mc-cleaner": {
    needs: "instance",
    hint: "Cible une instance Minecraft avec @ pour que l'IA analyse ses mods.",
    prompt: "Analyse cette instance et dis-moi quoi nettoyer.",
  },
  "crash-debugger": {
    needs: "file",
    hint: "Joins le crash-report, le log ou une capture de l'erreur (trombone, glisser-déposer ou Ctrl+V).",
    prompt: "Trouve la cause de ce crash et le correctif.",
  },
  "pc-cleaner": { prompt: "Fais le point sur ce que je peux nettoyer sur mon PC." },
  "hardware-advisor": { prompt: "Quels upgrades me conseilles-tu pour ma config ?" },
};

export function Assistant() {
  const [providers, setProviders] = useState<Provider[] | null>(null);
  const [provider, setProvider] = useState(() => localStorage.getItem(PROVIDER_KEY) ?? "claude");
  const [settings, setSettings] = useState<Settings | null>(null);
  const [models, setModels] = useState<string[] | null>(null);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [tweaks, setTweaks] = useState<TweakState[]>([]);
  const [actions, setActions] = useState<ActionInfo[]>([]);
  const [instances, setInstances] = useState<Instance[]>([]);
  const [targets, setTargets] = useState<Target[] | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [refs, setRefs] = useState<Target[]>([]);
  const [skill, setSkill] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const conversation = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api
      .aiProviders()
      .then((list) => {
        setProviders(list);
        // Fournisseur mémorisé indisponible : premier disponible.
        setProvider((p) => (list.some((x) => x.id === p && x.available) ? p : (list.find((x) => x.available)?.id ?? p)));
      })
      .catch((e) => setError(errorText(e)));
    api.getSettings().then(setSettings).catch(() => {});
    api.aiSkills().then(setSkills).catch(() => {});
    api.listTweaks().then(setTweaks).catch(() => {});
    api.listActions().then(setActions).catch(() => {});
    // Cibles « @ » : jeux et instances, chacun peut échouer seul.
    Promise.all([api.scanGames().catch(() => []), api.mcInstances().catch(() => [])]).then(([games, insts]) => {
      setInstances(insts);
      setTargets([
        ...games.map((g): Target => ({ key: `game:${g.id}`, kind: "game", label: g.name, sub: g.store === "steam" ? "Steam" : "Epic" })),
        ...insts.map((i): Target => ({
          key: `instance:${i.id}`,
          kind: "instance",
          label: i.name,
          sub: [i.loader, i.mcVersion].filter(Boolean).join(" ") || i.launcher,
        })),
      ]);
    });
  }, []);

  const current = providers?.find((p) => p.id === provider);
  const wantsModels = !!current && current.group !== "cli" && current.available;

  useEffect(() => {
    if (!wantsModels) return;
    let live = true;
    setModels(null);
    setModelsError(null);
    api
      .aiModels(provider)
      .then((list) => live && setModels(list))
      .catch((e) => live && setModelsError(errorText(e)));
    return () => {
      live = false;
    };
  }, [provider, wantsModels]);

  // scrollIntoView renvoie une promesse dans WebView2 récent : un effet ne doit rien renvoyer.
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, pending, error]);

  const chooseProvider = (id: string) => {
    setProvider(id);
    localStorage.setItem(PROVIDER_KEY, id);
  };

  const chooseModel = (model: string) => {
    api
      .getSettings()
      .then((s) => {
        const aiModels = { ...s.aiModels };
        if (model) aiModels[provider] = model;
        else delete aiModels[provider];
        const next = { ...s, aiModels };
        return api.saveSettings(next).then(() => setSettings(next));
      })
      .catch((e) => setNotice(`Modèle non enregistré : ${errorText(e)}`));
  };

  const addFiles = (files: File[]) => {
    if (!files.length) return;
    readAttachments(files).then(({ added, errors }) => {
      setAttachments((a) => [...a, ...added]);
      setNotice(errors.length ? errors.join(" ") : null);
    });
  };

  const ask = (history: ChatMessage[]) => {
    const id = ++conversation.current;
    setError(null);
    setPending(true);
    api
      .aiAsk({ provider, messages: history, skill, refs: refs.map((r) => r.key) })
      .then((answer) => id === conversation.current && setMessages((m) => [...m, { role: "assistant", text: answer }]))
      .catch((e) => id === conversation.current && setError(errorText(e)))
      .finally(() => id === conversation.current && setPending(false));
  };

  const guide = skill ? SKILL_GUIDE[skill] : undefined;
  const send = (preset?: string) => {
    const text = (preset ?? input).trim() || guide?.prompt || (attachments.length ? "Analyse ces fichiers." : "");
    if (!text || pending || !current?.available) return;
    const next: ChatMessage[] = [...messages, { role: "user", text, ...(attachments.length ? { attachments } : {}) }];
    setMessages(next);
    setInput("");
    setAttachments([]);
    setNotice(null);
    ask(next);
  };

  const reset = () => {
    conversation.current++;
    setMessages([]);
    setInput("");
    setAttachments([]);
    setRefs([]);
    setSkill(null);
    setPending(false);
    setError(null);
    setNotice(null);
  };

  const missing =
    guide?.needs === "game"
      ? !refs.some((r) => r.kind === "game")
      : guide?.needs === "instance"
        ? !refs.some((r) => r.kind === "instance")
        : guide?.needs === "file"
          ? !attachments.length && !messages.some((m) => m.attachments?.length)
          : false;

  const renderToken = (kind: TokenKind, value: string) => {
    if (kind === "tweak") return <TweakToggle id={value} tweaks={tweaks} onChange={(t) => setTweaks((ts) => ts.map((x) => (x.id === t.id ? t : x)))} />;
    if (kind === "action") return <ActionButton id={value} actions={actions} />;
    if (kind === "mc-optimize") return <McOptimize id={value} instances={instances} />;
    return <AmazonSearch query={value} />;
  };

  const isFileDrag = (e: DragEvent) => e.dataTransfer.types.includes("Files");
  const label = current ? `${current.label}${wantsModels && settings?.aiModels[provider] ? ` · ${settings.aiModels[provider]}` : ""}` : "L'IA";

  return (
    <div className="flex h-full animate-rise flex-col">
      <PageHeader title="Assistant IA" counter="copilote technique : jeux, Minecraft, Windows">
        <div className="flex items-center gap-2">
          {messages.length > 0 && (
            <button type="button" onClick={reset} className={`${buttonClass} whitespace-nowrap`}>
              Nouvelle conversation
            </button>
          )}
          <ProviderPicker
            providers={providers}
            value={provider}
            onChange={chooseProvider}
            models={models}
            modelsError={modelsError}
            model={settings?.aiModels[provider] ?? ""}
            onModel={chooseModel}
          />
        </div>
      </PageHeader>

      <div
        className={`glass relative flex min-h-0 flex-1 flex-col rounded-3xl transition-shadow ${dragging ? "ring-2 ring-accent-2/70" : ""}`}
        onDragEnter={(e) => {
          if (!isFileDrag(e)) return;
          e.preventDefault();
          dragDepth.current++;
          setDragging(true);
        }}
        onDragOver={(e) => {
          if (isFileDrag(e)) e.preventDefault();
        }}
        onDragLeave={() => {
          if (--dragDepth.current <= 0) {
            dragDepth.current = 0;
            setDragging(false);
          }
        }}
        onDrop={(e) => {
          if (!isFileDrag(e)) return;
          e.preventDefault();
          dragDepth.current = 0;
          setDragging(false);
          addFiles(Array.from(e.dataTransfer.files));
        }}
      >
        {dragging && (
          <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-3xl bg-accent-2/10 backdrop-blur-sm">
            <div className="dot text-lg text-accent-2">Dépose tes fichiers ici</div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-6">
          {messages.length === 0 && !pending && (
            <div className="grid h-full place-items-center">
              <div className="max-w-md text-center">
                <div className="dot text-3xl text-white">Salut.</div>
                <p className="mt-3 text-sm text-zinc-400">
                  Je connais ta config, tes jeux et tes instances Minecraft. Cible-les avec @, joins un log ou une capture, ou lance une
                  action rapide. Je réponds avec {current?.label ?? "l'IA choisie"}.
                </p>
                <div className="mt-6 flex flex-col gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      disabled={!current?.available}
                      onClick={() => send(s)}
                      className="cursor-pointer rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2.5 text-sm text-zinc-300 transition-colors hover:border-accent/40 hover:bg-accent/10 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {s}
                    </button>
                  ))}
                </div>
                {providers && !current?.available && (
                  <p className="mt-4 text-xs text-amber-300/90">Aucune IA disponible : installe une CLI, lance Ollama/LM Studio ou ajoute une clé dans Paramètres.</p>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-4">
            {messages.map((m, i) =>
              m.role === "user" ? (
                <div key={i} className="ml-auto flex max-w-[75%] animate-rise flex-col items-end gap-2">
                  {m.attachments && m.attachments.length > 0 && (
                    <div className="flex flex-wrap justify-end gap-2">
                      {m.attachments.map((a, j) =>
                        isImage(a) ? (
                          <img key={j} src={dataUrl(a)} alt={a.name} title={a.name} className="max-h-40 max-w-60 rounded-xl border border-white/10 object-cover" />
                        ) : (
                          <span key={j} className="rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-xs text-zinc-300">
                            📎 {a.name}
                          </span>
                        ),
                      )}
                    </div>
                  )}
                  <div className="rounded-2xl rounded-br-md bg-accent/80 px-4 py-2.5 text-sm whitespace-pre-wrap text-white">{m.text}</div>
                </div>
              ) : (
                <div key={i} className="max-w-[85%] animate-rise rounded-2xl rounded-bl-md border border-white/10 bg-white/[0.04] px-5 py-3">
                  <Markdown text={m.text} renderToken={renderToken} renderFile={(path, content) => <FileProposal path={path} content={content} />} />
                </div>
              ),
            )}
            {pending && (
              <div
                className="flex w-fit animate-rise items-center gap-1.5 rounded-2xl rounded-bl-md border border-white/10 bg-white/[0.04] px-4 py-3"
                role="status"
                aria-label="Réponse en cours"
              >
                {[0, 1, 2].map((d) => (
                  <span key={d} className="size-2 animate-pulse-dot rounded-full bg-accent" style={{ animationDelay: `${d * 0.2}s` }} />
                ))}
                <span className="dot ml-2 text-[11px] text-zinc-400">{label} réfléchit</span>
              </div>
            )}
            {error && (
              <div className="max-w-[85%] rounded-2xl border border-red-400/20 bg-red-500/10 px-4 py-3" role="alert">
                <div className="text-xs font-medium text-red-200">{current?.label ?? "L'IA"} n'a pas pu répondre</div>
                <p className="mt-1 text-xs whitespace-pre-wrap text-red-300">{error}</p>
                {messages.at(-1)?.role === "user" && (
                  <button type="button" onClick={() => ask(messages)} className="mt-2 cursor-pointer text-xs text-red-100 underline underline-offset-2">
                    Réessayer
                  </button>
                )}
              </div>
            )}
            <div ref={endRef} />
          </div>
        </div>

        {notice && <p className="px-4 pt-3 text-xs text-amber-300/90">{notice}</p>}
        <Composer
          input={input}
          setInput={setInput}
          attachments={attachments}
          onRemoveAttachment={(i) => setAttachments((a) => a.filter((_, j) => j !== i))}
          onAddFiles={addFiles}
          refs={refs}
          onAddRef={(t) => setRefs((r) => [...r, t])}
          onRemoveRef={(key) => setRefs((r) => r.filter((x) => x.key !== key))}
          targets={targets}
          skills={skills}
          skill={skill}
          onSkill={setSkill}
          hint={missing ? (guide?.hint ?? null) : null}
          placeholder={
            !providers
              ? "Détection des IA…"
              : current?.available
                ? guide
                  ? `${guide.prompt} (Entrée pour lancer)`
                  : `Écrire à ${current.label}…`
                : "Aucune IA disponible"
          }
          canSend={!pending && !!current?.available && !!(input.trim() || attachments.length || guide)}
          onSend={() => send()}
        />
      </div>
    </div>
  );
}
