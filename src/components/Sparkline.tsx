import { useId } from "react";

interface Props {
  values: number[];
  /** Valeur qui touche le haut du graphique. */
  max: number;
  /** Nombre de points affichés ; l'historique se remplit par la droite. */
  points?: number;
  color?: string;
  label: string;
  className?: string;
}

export function Sparkline({ values, max, points = 60, color = "var(--color-accent)", label, className = "h-12 w-full" }: Props) {
  const id = `spark${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const w = points - 1;
  const shown = values.slice(-points);
  const coords = shown.map((v, i) => {
    const y = 100 - Math.min(Math.max(max > 0 ? v / max : 0, 0), 1) * 100;
    return `${w - (shown.length - 1 - i)},${y.toFixed(1)}`;
  });

  return (
    <svg viewBox={`0 0 ${w} 100`} preserveAspectRatio="none" className={className} role="img" aria-label={label}>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.35" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {[25, 50, 75].map((y) => (
        <line key={y} x1="0" x2={w} y1={y} y2={y} stroke="rgb(255 255 255 / 0.05)" vectorEffect="non-scaling-stroke" />
      ))}
      {coords.length > 1 && (
        <>
          <polygon points={`${w - (shown.length - 1)},100 ${coords.join(" ")} ${w},100`} fill={`url(#${id})`} />
          <polyline
            points={coords.join(" ")}
            fill="none"
            stroke={color}
            strokeWidth="1.5"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </>
      )}
    </svg>
  );
}
