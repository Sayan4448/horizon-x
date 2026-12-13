import type { Instance } from "../../lib/api";
import { loaderName } from "./shared";

/** Dégradé par famille de chargeur. */
const GRADIENTS: Record<string, string> = {
  vanilla: "from-emerald-500/40 via-emerald-900/30 to-ink",
  fabric: "from-amber-300/35 via-accent/25 to-ink",
  quilt: "from-fuchsia-400/35 via-accent/25 to-ink",
  forge: "from-orange-500/40 via-zinc-800/40 to-ink",
  neoforge: "from-orange-400/35 via-accent/20 to-ink",
};

/** Visuel généré d'une instance Minecraft (aucune image fournie par les launchers). */
export function InstanceArt({ instance, large }: { instance: Instance; large?: boolean }) {
  const loader = loaderName(instance.loader);
  const gradient = GRADIENTS[loader.toLowerCase()] ?? "from-accent/40 via-accent-2/15 to-ink";
  return (
    <div aria-hidden className={`absolute inset-0 overflow-hidden bg-gradient-to-br ${gradient}`}>
      {/* Grille « blocs » discrète. */}
      <div className="absolute inset-0 bg-[linear-gradient(rgb(255_255_255/0.05)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255/0.05)_1px,transparent_1px)] bg-[size:28px_28px] [mask-image:linear-gradient(to_left,black,transparent)]" />
      <div className={`absolute right-0 bottom-0 flex flex-col items-end text-white/15 ${large ? "p-8" : "p-3"}`}>
        <span className={`dot leading-none ${large ? "text-7xl" : "text-3xl"}`}>{instance.mcVersion ?? "?"}</span>
        <span className={`dot leading-none ${large ? "mt-2 text-3xl" : "mt-1 text-sm"}`}>{loader}</span>
      </div>
    </div>
  );
}
