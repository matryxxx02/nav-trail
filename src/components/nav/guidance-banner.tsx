"use client";

import { AlertTriangle, ArrowUp, Flag, RotateCcw } from "lucide-react";
import { cardinal } from "@/lib/geo";
import { fmtDistShort } from "@/lib/format";
import type { GuideState } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { ManeuverIcon } from "./maneuver-icon";

/** Bandeau d'instruction en haut de l'écran de navigation. */
export function GuidanceBanner({ g, heading, className }: { g: GuideState; heading: number | null; className?: string }) {
  if (g.arrived) {
    return (
      <Banner className={cn("bg-green-600", className)}>
        <Flag className="size-10 shrink-0" strokeWidth={2.4} />
        <div>
          <div className="text-2xl font-bold">Arrivée !</div>
          <div className="text-sm opacity-90">Bravo, tu as terminé l&apos;itinéraire.</div>
        </div>
      </Banner>
    );
  }

  if (g.offRoute) {
    // flèche relative au cap actuel (ou absolue si cap inconnu → nord en haut)
    const rot = g.rejoinBearing - (heading ?? 0);
    return (
      <Banner className={cn("bg-red-600", className)}>
        <span className="grid size-14 shrink-0 place-items-center rounded-full bg-white/15">
          <ArrowUp className="size-9 transition-transform duration-500" strokeWidth={2.6} style={{ transform: `rotate(${rot}deg)` }} />
        </span>
        <div className="min-w-0">
          <div className="text-xs font-semibold tracking-wider uppercase opacity-90">Hors itinéraire</div>
          <div className="text-3xl leading-tight font-bold tabular-nums">{fmtDistShort(g.distToRoute)}</div>
          <div className="text-sm opacity-90">Rejoins la trace vers le {cardinal(g.rejoinBearing)}</div>
        </div>
      </Banner>
    );
  }

  if (g.wrongWay) {
    return (
      <Banner className={cn("bg-amber-500 text-black", className)}>
        <RotateCcw className="size-11 shrink-0" strokeWidth={2.4} />
        <div>
          <div className="text-2xl font-bold">Mauvais sens</div>
          <div className="text-sm">Fais demi-tour pour suivre l&apos;itinéraire.</div>
        </div>
      </Banner>
    );
  }

  const n = g.next;
  if (!n) return null;
  const soon = g.distToNext < 50;
  const far = g.distToNext > 1000;
  return (
    <Banner className={cn(soon ? "bg-primary" : "bg-neutral-900", "transition-colors", className)}>
      <ManeuverIcon maneuver={far ? "straight" : n.maneuver} className="size-14 shrink-0" strokeWidth={2.6} />
      <div className="min-w-0 flex-1">
        <div className="text-4xl leading-none font-bold tracking-tight tabular-nums">{fmtDistShort(g.distToNext)}</div>
        <div className="mt-1 truncate text-base font-medium opacity-90">
          {far ? `Continue tout droit · ${n.text.toLowerCase()} ensuite` : n.text}
        </div>
      </div>
      {g.then && !far && (
        <div className="flex shrink-0 flex-col items-center rounded-xl bg-white/15 px-2.5 py-1.5 text-[11px] font-semibold">
          puis
          <ManeuverIcon maneuver={g.then.maneuver} className="size-6" strokeWidth={2.6} />
        </div>
      )}
    </Banner>
  );
}

function Banner({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-center gap-4 rounded-2xl px-4 py-3.5 text-white shadow-xl", className)}>{children}</div>
  );
}

export function GpsBadge({ accuracy, error }: { accuracy: number | null; error: string | null }) {
  const lvl = error || accuracy == null ? 0 : accuracy <= 10 ? 3 : accuracy <= 25 ? 2 : 1;
  const label = error ? "GPS indisponible" : accuracy == null ? "Recherche GPS…" : `GPS ±${Math.round(accuracy)} m`;
  return (
    <div className="flex items-center gap-2 rounded-full bg-background/90 px-3 py-1.5 text-xs font-semibold shadow-md backdrop-blur">
      <span className="flex items-end gap-0.5">
        {[1, 2, 3].map((i) => (
          <span
            key={i}
            className={cn("w-1 rounded-sm", i <= lvl ? (lvl === 1 ? "bg-amber-500" : "bg-green-500") : "bg-muted-foreground/30", lvl === 0 && accuracy == null && !error && "animate-pulse")}
            style={{ height: 4 + i * 3 }}
          />
        ))}
      </span>
      {label}
      {error && <AlertTriangle className="size-3.5 text-destructive" />}
    </div>
  );
}
