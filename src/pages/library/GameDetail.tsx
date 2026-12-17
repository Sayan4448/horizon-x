import { useEffect, useState } from "react";
import { STORE_LABEL, api, type Game } from "../../lib/api";
import { ArtImage } from "../../components/ArtImage";
import { primaryButtonClass, buttonClass } from "../../components/PageHeader";
import { useFormat } from "../../components/format";
import { useI18n } from "../../lib/i18n";
import { LaunchFeedback, Modal, useLaunch } from "./shared";
import { TuneModal } from "./TuneModal";

/** Fiche d'un jeu : visuel, infos du scanner, Jouer / Optimiser / Ouvrir le dossier. Échap ferme. */
export function GameDetail({ game, onClose, onRemoved }: { game: Game; onClose: () => void; onRemoved: () => void }) {
  const { t } = useI18n();
  const { playtime, ago, err, bytes } = useFormat();
  const { busy, steps, error, launch } = useLaunch(() => api.launchGame(game.id, game.launchUri));
  const [tuning, setTuning] = useState(false);
  const [size, setSize] = useState<number | null | undefined>(undefined); // undefined = en cours
  const [folderError, setFolderError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setSize(undefined);
    api.gameSize(game.id).then((n) => live && setSize(n), () => live && setSize(null));
    return () => {
      live = false;
    };
  }, [game.id]);

  const rows: [string, string][] = [
    [t("detail.store"), STORE_LABEL[game.store]],
    [t("detail.playtime"), playtime(game.playtimeMinutes) || t("detail.never")],
    [t("detail.lastPlayed"), game.lastPlayed ? ago(game.lastPlayed) : t("detail.never")],
    [t("detail.size"), size === undefined ? t("detail.sizeLoading") : size === null ? t("detail.sizeUnknown") : bytes(size)],
  ];

  return (
    <>
      {!tuning && (
      <Modal title={game.name} onClose={onClose} wide>
        <div className="-mx-6 -mt-5 mb-5 h-48 overflow-hidden">
          <div className="relative size-full">
            <ArtImage
              candidates={game.art.hero}
              className="absolute inset-0 size-full object-cover"
              fallback={
                <ArtImage
                  candidates={game.art.cover}
                  className="absolute inset-0 size-full scale-125 object-cover blur-xl"
                  fallback={
                    <div className="grid size-full place-items-center bg-gradient-to-br from-accent/30 via-ink to-accent-2/20">
                      <ArtImage candidates={game.art.logo} className="size-24 rounded-2xl object-contain drop-shadow-2xl" />
                    </div>
                  }
                />
              }
            />
            {game.art.logo.length > 0 && (game.art.hero.length > 0 || game.art.cover.length > 0) && (
              <ArtImage
                candidates={game.art.logo}
                className="absolute bottom-4 left-6 z-10 max-h-14 max-w-48 rounded-xl object-contain drop-shadow-[0_4px_16px_rgb(0_0_0/0.85)]"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-zinc-900 via-zinc-900/30 to-transparent" />
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {rows.map(([k, v]) => (
            <div key={k} className="glass rounded-xl px-3 py-2">
              <dt className="text-[10px] tracking-wide text-zinc-400 uppercase">{k}</dt>
              <dd className="dot truncate text-sm text-white" title={v}>
                {v}
              </dd>
            </div>
          ))}
        </dl>

        <div className="mt-4 space-y-3 text-sm">
          <div>
            <div className="text-[10px] tracking-wide text-zinc-400 uppercase">{t("detail.installPath")}</div>
            <code className="block break-all text-xs text-zinc-300 select-text">{game.installDir}</code>
          </div>
          <div>
            <div className="text-[10px] tracking-wide text-zinc-400 uppercase">{t("detail.launchOptions")}</div>
            <code className="block break-all text-xs text-zinc-300 select-text">{game.launchUri}</code>
            <p className="mt-1 text-xs text-zinc-500">{t("detail.launchHint")}</p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button type="button" onClick={launch} disabled={busy} data-sfx="launch" data-autofocus className={primaryButtonClass}>
            <span className="dot">{busy ? t("library.launching") : t("library.play")}</span>
          </button>
          <button type="button" onClick={() => setTuning(true)} className={buttonClass}>
            {t("tune.optimize")}
          </button>
          <button
            type="button"
            onClick={() => api.openGameFolder(game.id).then(() => setFolderError(null), (e) => setFolderError(err(e)))}
            className={buttonClass}
          >
            {t("detail.openFolder")}
          </button>
          {game.store === "local" && (
            <button type="button" onClick={() => api.removeCustomGame(game.id).then(onRemoved, (e) => setFolderError(err(e)))} className={buttonClass}>
              {t("detail.remove")}
            </button>
          )}
          <LaunchFeedback steps={steps} error={error} />
          {folderError && (
            <p role="alert" className="text-xs text-red-300">
              {folderError}
            </p>
          )}
        </div>
      </Modal>
      )}
      {tuning && <TuneModal game={game} onClose={() => setTuning(false)} />}
    </>
  );
}
