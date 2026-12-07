"use client";

import { useId, useMemo, useRef, useState } from "react";
import { fmtKm } from "@/lib/format";
import { cn } from "@/lib/utils";

export type ElevSample = { d: number; ele: number };

/**
 * Profil altimétrique interactif (survol / glisser au doigt).
 * `progress` (m) grise la partie déjà parcourue pendant la navigation.
 */
export function ElevationChart({
  samples,
  progress,
  className,
  height = 120,
  onHover,
  compact = false,
}: {
  samples: ElevSample[];
  progress?: number;
  className?: string;
  height?: number;
  onHover?: (d: number | null) => void;
  compact?: boolean;
}) {
  const id = useId();
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const W = 600, H = height, PT = compact ? 6 : 16, PB = compact ? 4 : 18;

  const model = useMemo(() => {
    if (samples.length < 2) return null;
    const step = Math.max(1, Math.floor(samples.length / W));
    const s = samples.filter((_, i) => i % step === 0 || i === samples.length - 1);
    const total = s[s.length - 1].d || 1;
    const eles = s.map((p) => p.ele);
    const min = Math.min(...eles), max = Math.max(...eles);
    const pad = Math.max(10, (max - min) * 0.1);
    const lo = min - pad, hi = max + pad;
    const X = (d: number) => (d / total) * W;
    const Y = (e: number) => PT + (1 - (e - lo) / (hi - lo)) * (H - PT - PB);
    const pathLine = s.map((p, i) => `${i ? "L" : "M"}${X(p.d).toFixed(1)},${Y(p.ele).toFixed(1)}`).join("");
    const area = `${pathLine}L${W},${H}L0,${H}Z`;
    return { s, total, min, max, X, Y, pathLine, area };
  }, [samples, H, PT, PB]);

  if (!model) {
    return (
      <div className={cn("grid place-items-center rounded-xl bg-muted text-xs text-muted-foreground", className)} style={{ height }}>
        Pas de données d&apos;altitude
      </div>
    );
  }

  const at = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    const d = Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * model.total;
    setHover(d);
    onHover?.(d);
  };
  const eleAt = (d: number) => {
    const s = model.s;
    let i = s.findIndex((p) => p.d >= d);
    if (i <= 0) i = 1;
    const a = s[i - 1], b = s[i], u = (d - a.d) / (b.d - a.d || 1);
    return a.ele + u * (b.ele - a.ele);
  };

  return (
    <div className={cn("relative select-none", className)}>
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="block w-full touch-none"
        style={{ height }}
        onPointerMove={(e) => at(e.clientX)}
        onPointerDown={(e) => at(e.clientX)}
        onPointerLeave={() => { setHover(null); onHover?.(null); }}
      >
        <defs>
          <linearGradient id={`g${id}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--primary)" stopOpacity=".55" />
            <stop offset="1" stopColor="var(--primary)" stopOpacity=".05" />
          </linearGradient>
          <clipPath id={`c${id}`}>
            <rect x="0" y="0" width={progress != null ? model.X(progress) : 0} height={H} />
          </clipPath>
        </defs>
        <path d={model.area} fill={`url(#g${id})`} />
        <path d={model.pathLine} fill="none" stroke="var(--primary)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        {progress != null && (
          <>
            <path d={model.area} fill="var(--muted-foreground)" fillOpacity={0.35} clipPath={`url(#c${id})`} />
            <line x1={model.X(progress)} x2={model.X(progress)} y1={0} y2={H} stroke="var(--foreground)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
          </>
        )}
        {hover != null && (
          <line x1={model.X(hover)} x2={model.X(hover)} y1={0} y2={H} stroke="var(--foreground)" strokeOpacity={0.6} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
        )}
      </svg>
      {!compact && (
        <>
          <span className="pointer-events-none absolute top-0 left-1 text-[10px] font-medium text-muted-foreground tabular-nums">{Math.round(model.max)} m</span>
          <span className="pointer-events-none absolute bottom-0 left-1 text-[10px] font-medium text-muted-foreground tabular-nums">{Math.round(model.min)} m</span>
        </>
      )}
      {hover != null && (
        <div
          className="pointer-events-none absolute -top-1 -translate-x-1/2 -translate-y-full rounded-md bg-foreground px-2 py-1 text-[11px] font-semibold whitespace-nowrap text-background tabular-nums shadow"
          style={{ left: `${(hover / model.total) * 100}%` }}
        >
          {fmtKm(hover)} km · {Math.round(eleAt(hover))} m
        </div>
      )}
    </div>
  );
}
