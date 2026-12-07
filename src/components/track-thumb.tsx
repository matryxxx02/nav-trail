import { TRACK } from "@/components/map/layers";
import { rad } from "@/lib/geo";
import { cn } from "@/lib/utils";

/** Miniature SVG d'une trace (aucune tuile nécessaire : fonctionne hors ligne). */
export function TrackThumb({
  points,
  className,
  stroke = TRACK,
}: {
  points: [number, number, ...unknown[]][];
  className?: string;
  stroke?: string;
}) {
  const W = 100, H = 100, PAD = 8;
  if (points.length < 2) return <div className={cn("bg-muted", className)} />;
  const step = Math.max(1, Math.floor(points.length / 300));
  const sample = points.filter((_, i) => i % step === 0);
  const k = Math.cos(rad(sample[0][0]));
  const xs = sample.map((p) => p[1] * k), ys = sample.map((p) => -p[0]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const s = Math.min((W - 2 * PAD) / (maxX - minX || 1), (H - 2 * PAD) / (maxY - minY || 1));
  const ox = (W - (maxX - minX) * s) / 2, oy = (H - (maxY - minY) * s) / 2;
  const d = xs.map((x, i) => `${i ? "L" : "M"}${(ox + (x - minX) * s).toFixed(1)},${(oy + (ys[i] - minY) * s).toFixed(1)}`).join("");
  const [sx, sy] = [ox + (xs[0] - minX) * s, oy + (ys[0] - minY) * s];
  const [ex, ey] = [ox + (xs.at(-1)! - minX) * s, oy + (ys.at(-1)! - minY) * s];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={cn("bg-muted/60", className)} aria-hidden>
      <defs>
        <pattern id="grid" width="10" height="10" patternUnits="userSpaceOnUse">
          <path d="M10 0H0V10" fill="none" stroke="currentColor" strokeOpacity=".06" />
        </pattern>
      </defs>
      <rect width={W} height={H} fill="url(#grid)" />
      <path d={d} fill="none" stroke={stroke} strokeWidth={2.4} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <circle cx={ex} cy={ey} r={3} fill="#111" stroke="#fff" strokeWidth={1.2} />
      <circle cx={sx} cy={sy} r={3} fill="#16a34a" stroke="#fff" strokeWidth={1.2} />
    </svg>
  );
}
