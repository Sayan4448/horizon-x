import { useEffect, useRef, useState, type DragEvent } from "react";
import {
  api,
  type ActionInfo,
  type Attachment,
  type ChatMessage,
  type Provider,
  type Settings,
  type Skill,
  type TweakState,
} from "../lib/api";
import { PageHeader, buttonClass } from "../components/PageHeader";
import { Markdown, type TokenKind } from "../components/Markdown";
import { ProviderPicker } from "./assistant/ProviderPicker";
import { ProviderSetup } from "./assistant/ProviderSetup";
import { errorHint, tuneApi } from "../lib/aiApi";
import { Composer, type Target } from "./assistant/Composer";
import { ActionButton, AmazonSearch, FileProposal, TweakToggle } from "./assistant/Widgets";
import { TunePanel } from "./assistant/TunePanel";
import { dataUrl, isImage, readAttachments } from "./assistant/files";
import { useFormat } from "../components/format";
import { useI18n, type MessageKey } from "../lib/i18n";

const PROVIDER_KEY = "aiProvider";

/** Réponse de l'IA : on garde le jeu ciblé pour appliquer son bloc horizon-tune. */
type Msg = ChatMessage & { gameId?: string };
const SUGGESTIONS: MessageKey[] = ["assistant.suggestion1", "assistant.suggestion2", "assistant.suggestion3"];

/** Ce qu'un skill attend pour bien travailler, et la consigne par défaut si la saisie est vide. */
const SKILL_GUIDE: Record<string, { needs?: "game" | "file"; hint?: MessageKey; prompt: MessageKey }> = {
  "game-optimizer": { needs: "game", hint: "assistant.skill.gameOptimizer.hint", prompt: "assistant.skill.gameOptimizer.prompt" },
  "crash-debugger": { needs: "file", hint: "assistant.skill.crashDebugger.hint", prompt: "assistant.skill.crashDebugger.prompt" },
  "pc-cleaner": { prompt: "assistant.skill.pcCleaner.prompt" },
  "hardware-advisor": { prompt: "assistant.skill.hardwareAdvisor.prompt" },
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
  const [targets, setTargets] = useState<Target[] | null>(null);

  const [messages, setMessages] = useState<Msg[]>([]);
  const [research, setResearch] = useState(false);
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [refs, setRefs] = useState<Target[]>([]);
  const [skill, setSkill] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [setupFor, setSetupFor] = useState<string | null>(null);
  const dragDepth = useRef(0);
  const conversation = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);
  const { t, lang } = useI18n();
  const { err } = useFormat();

  const loadProviders = () =>
    api
      .aiProviders()
      .then((list) => {
        setProviders(list);
        // Fournisseur mémorisé indisponible : premier disponible.
        setProvider((p) => (list.some((x) => x.id === p && x.available) ? p : (list.find((x) => x.available)?.id ?? p)));
      })
      .catch((e) => setError(err(e)));

  useEffect(() => {
    loadProviders();
    api.getSettings().then(setSettings).catch(() => {});
    api.aiSkills().then(setSkills).catch(() => {});
    api.listTweaks().then(setTweaks).catch(() => {});
    api.listActions().then(setActions).catch(() => {});
    // Cibles « @ » : les jeux installés.
    api
      .scanGames()
      .catch(() => [])
      .then((games) =>
        setTargets(games.map((g): Target => ({ key: `game:${g.id}`, kind: "game", label: g.name, sub: g.store === "steam" ? "Steam" : "Epic" }))),
      );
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
      .catch((e) => live && setModelsError(err(e)));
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
      .catch((e) => setNotice(t("assistant.modelNotSaved", { error: err(e) })));
  };

  const addFiles = (files: File[]) => {
    if (!files.length) return;
    readAttachments(files, lang).then(({ added, errors }) => {
      setAttachments((a) => [...a, ...added]);
      setNotice(errors.length ? errors.join(" ") : null);
    });
  };

  const ask = (history: Msg[]) => {
    const id = ++conversation.current;
    const gameId = refs.find((r) => r.kind === "game")?.key.replace(/^game:/, "");
    setError(null);
    setPending(true);
    tuneApi
      .ask({ provider, messages: history, skill, refs: refs.map((r) => r.key), research: research && provider === "claude" })
      .then((answer) => id === conversation.current && setMessages((m) => [...m, { role: "assistant", text: answer, gameId }]))
      .catch((e) => id === conversation.current && setError(err(e)))
      .finally(() => id === conversation.current && setPending(false));
  };

  const guide = skill ? SKILL_GUIDE[skill] : undefined;
  const guidePrompt = guide && t(guide.prompt);
  const send = (preset?: string) => {
    const text = (preset ?? input).trim() || guidePrompt || (attachments.length ? t("assistant.analyzeFiles") : "");
    if (!text || pending || !current?.available) return;
    const next: Msg[] = [...messages, { role: "user", text, ...(attachments.length ? { attachments } : {}) }];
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
      : guide?.needs === "file"
        ? !attachments.length && !messages.some((m) => m.attachments?.length)
        : false;

  const renderToken = (kind: TokenKind, value: string) => {
    if (kind === "tweak") return <TweakToggle id={value} tweaks={tweaks} onChange={(tw) => setTweaks((ts) => ts.map((x) => (x.id === tw.id ? tw : x)))} />;
    if (kind === "action") return <ActionButton id={value} actions={actions} />;
    return <AmazonSearch query={value} />;
  };

  const isFileDrag = (e: DragEvent) => e.dataTransfer.types.includes("Files");
  const label = current ? `${current.label}${wantsModels && settings?.aiModels[provider] ? ` · ${settings.aiModels[provider]}` : ""}` : t("assistant.theAi");

  return (
    <div className="flex h-full animate-rise flex-col">
      <PageHeader title={t("assistant.title")} counter={t("assistant.subtitle")}>
        <div className="flex items-center gap-2">
          {messages.length > 0 && (
            <button type="button" onClick={reset} className={`${buttonClass} whitespace-nowrap`}>
              {t("assistant.newConversation")}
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
            onSetup={setSetupFor}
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
            <div className="dot text-lg text-accent-2">{t("assistant.dropHere")}</div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-6">
          {messages.length === 0 && !pending && (
            <div className="grid h-full place-items-center">
              <div className="max-w-md text-center">
                <div className="dot text-3xl text-white">{t("assistant.hello")}</div>
                <p className="mt-3 text-sm text-zinc-400">
                  {t("assistant.intro", { ai: current?.label ?? t("assistant.chosenAi") })}
                </p>
                <div className="mt-6 flex flex-col gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      disabled={!current?.available}
                      onClick={() => send(t(s))}
                      className="cursor-pointer rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2.5 text-sm text-zinc-300 transition-colors hover:border-accent/40 hover:bg-accent/10 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {t(s)}
                    </button>
                  ))}
                </div>
                {providers && !current?.available && (
                  <p className="mt-4 text-xs text-amber-300/90">
                    {t("assistant.noAiHint")}{" "}
                    {current && (
                      <button type="button" onClick={() => setSetupFor(current.id)} className="cursor-pointer underline underline-offset-2">
                        {t("assistant.setup.configure", { name: current.label })}
                      </button>
                    )}
                  </p>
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
                  <Markdown
                    text={m.text}
                    renderToken={renderToken}
                    renderFile={(path, content) => <FileProposal path={path} content={content} />}
                    renderTune={(json) => <TunePanel gameId={m.gameId ?? null} text={json} />}
                  />
                </div>
              ),
            )}
            {pending && (
              <div
                className="flex w-fit animate-rise items-center gap-1.5 rounded-2xl rounded-bl-md border border-white/10 bg-white/[0.04] px-4 py-3"
                role="status"
                aria-label={t("assistant.answering")}
              >
                {[0, 1, 2].map((d) => (
                  <span key={d} className="size-2 animate-pulse-dot rounded-full bg-accent" style={{ animationDelay: `${d * 0.2}s` }} />
                ))}
                <span className="dot ml-2 text-[11px] text-zinc-400">{t("assistant.thinking", { name: label })}</span>
              </div>
            )}
            {error && (
              <div className="max-w-[85%] rounded-2xl border border-red-400/20 bg-red-500/10 px-4 py-3" role="alert">
                <div className="text-xs font-medium text-red-200">{t("assistant.failed", { name: current?.label ?? t("assistant.theAi") })}</div>
                {errorHint(error) && <p className="mt-1 text-xs text-red-200">{t(errorHint(error)!)}</p>}
                <p className="mt-1 text-xs whitespace-pre-wrap text-red-300">{error}</p>
                <div className="mt-2 flex gap-4">
                  {messages.at(-1)?.role === "user" && (
                    <button type="button" onClick={() => ask(messages)} className="cursor-pointer text-xs text-red-100 underline underline-offset-2">
                      {t("assistant.retry")}
                    </button>
                  )}
                  {current && (
                    <button type="button" onClick={() => setSetupFor(current.id)} className="cursor-pointer text-xs text-red-100 underline underline-offset-2">
                      {t("assistant.setup.configure", { name: current.label })}
                    </button>
                  )}
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>
        </div>

        {notice && <p className="px-4 pt-3 text-xs text-amber-300/90">{notice}</p>}
        {skill === "game-optimizer" && (
          <label className="flex cursor-pointer items-center gap-2 px-4 pt-3 text-xs text-zinc-300">
            <input
              type="checkbox"
              className="accent-[var(--color-accent)]"
              checked={research && provider === "claude"}
              disabled={provider !== "claude"}
              onChange={(e) => setResearch(e.target.checked)}
            />
            <span className="shrink-0 whitespace-nowrap">{t("tune.research")}</span>
            <span className="text-zinc-500">· {provider === "claude" ? t("tune.researchHint") : t("tune.researchUnavailable")}</span>
          </label>
        )}
        <Composer
          input={input}
          setInput={setInput}
          attachments={attachments}
          onRemoveAttachment={(i) => setAttachments((a) => a.filter((_, j) => j !== i))}
          onAddFiles={addFiles}
          refs={refs}
          onAddRef={(target) => setRefs((r) => [...r, target])}
          onRemoveRef={(key) => setRefs((r) => r.filter((x) => x.key !== key))}
          targets={targets}
          skills={skills}
          skill={skill}
          onSkill={setSkill}
          hint={missing && guide?.hint ? t(guide.hint) : null}
          placeholder={
            !providers
              ? t("assistant.detecting")
              : current?.available
                ? guidePrompt
                  ? t("assistant.enterToRun", { prompt: guidePrompt })
                  : t("assistant.writeTo", { name: current.label })
                : t("assistant.noAi")
          }
          canSend={!pending && !!current?.available && !!(input.trim() || attachments.length || guide)}
          onSend={() => send()}
        />
      </div>
      {setupFor && providers?.some((p) => p.id === setupFor) && (
        <ProviderSetup
          provider={providers.find((p) => p.id === setupFor)!}
          vision={attachments.some(isImage)}
          onClose={() => setSetupFor(null)}
          onChanged={(next) => {
            if (next) setSettings(next);
            loadProviders();
          }}
        />
      )}
    </div>
  );
}
