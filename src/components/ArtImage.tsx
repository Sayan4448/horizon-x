import { useState, type ReactNode } from "react";
import { artSrc } from "../lib/api";

interface Props {
  candidates: string[];
  className?: string;
  /** Affiché quand aucun candidat ne charge. */
  fallback?: ReactNode;
}

/** Image qui essaie chaque candidat (cache local, puis CDN) jusqu'à ce qu'un charge. */
export function ArtImage({ candidates, className, fallback = null }: Props) {
  const [index, setIndex] = useState(0);
  const [loaded, setLoaded] = useState(false);
  if (index >= candidates.length) return <>{fallback}</>;
  return (
    <img
      key={candidates[index]}
      src={artSrc(candidates[index])}
      alt=""
      draggable={false}
      loading="lazy"
      decoding="async"
      onLoad={() => setLoaded(true)}
      onError={() => setIndex((i) => i + 1)}
      className={`${className ?? ""} transition-opacity duration-500 ${loaded ? "opacity-100" : "opacity-0"}`}
    />
  );
}
