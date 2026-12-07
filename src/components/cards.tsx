import Link from "next/link";
import { Bike, CloudDownload, Footprints, Mountain, MoveRight } from "lucide-react";
import { TrackThumb } from "@/components/track-thumb";
import { Badge } from "@/components/ui/badge";
import { ACTIVITY_LABEL, fmtDate, fmtDuration, fmtKm, speedStat } from "@/lib/format";
import type { Activity, ActivityType, Route } from "@/lib/types";
import { cn } from "@/lib/utils";

export function Stat({
  label,
  value,
  unit,
  className,
  size = "md",
}: {
  label: string;
  value: React.ReactNode;
  unit?: string;
  className?: string;
  size?: "sm" | "md" | "lg" | "xl";
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="truncate text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{label}</div>
      <div
        className={cn(
          "font-semibold tracking-tight tabular-nums",
          { sm: "text-base", md: "text-xl", lg: "text-3xl", xl: "text-5xl" }[size]
        )}
      >
        {value}
        {unit && <span className="ml-0.5 text-[0.55em] font-medium text-muted-foreground">{unit}</span>}
      </div>
    </div>
  );
}

export function ActivityIcon({ type, className }: { type: ActivityType; className?: string }) {
  const Icon = { run: Footprints, hike: Mountain, ride: Bike }[type];
  return <Icon className={className} />;
}

export function RouteCard({ route }: { route: Route }) {
  return (
    <Link
      href={`/route/?id=${route.id}`}
      className="group flex gap-3 rounded-2xl border bg-card p-3 transition-colors hover:bg-muted/50 active:scale-[.99]"
    >
      <TrackThumb points={route.points} className="size-20 shrink-0 rounded-xl" />
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1">
        <div className="truncate font-semibold">{route.name}</div>
        <div className="flex flex-wrap gap-x-3 text-sm text-muted-foreground tabular-nums">
          <span>{fmtKm(route.distance, 1)} km</span>
          <span>D+ {Math.round(route.gain)} m</span>
          <span>D− {Math.round(route.loss)} m</span>
        </div>
        {route.offline && (
          <Badge variant="secondary" className="w-fit gap-1">
            <CloudDownload className="size-3" /> Disponible hors ligne
          </Badge>
        )}
      </div>
      <MoveRight className="size-4 self-center text-muted-foreground transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

export function ActivityCard({ activity: a, athlete }: { activity: Activity; athlete?: string }) {
  const sp = speedStat(a.type, a.movingTime ? a.distance / a.movingTime : 0);
  return (
    <Link href={`/activity/?id=${a.id}`} className="block overflow-hidden rounded-2xl border bg-card transition-colors hover:bg-muted/40 active:scale-[.995]">
      <div className="flex items-center gap-3 px-4 pt-4">
        <span className="grid size-10 place-items-center rounded-full bg-primary/10 text-primary">
          <ActivityIcon type={a.type} className="size-5" />
        </span>
        <div className="min-w-0">
          <div className="text-sm font-semibold">{athlete || "Moi"}</div>
          <div className="truncate text-xs text-muted-foreground first-letter:uppercase">
            {fmtDate(a.startedAt)} · {ACTIVITY_LABEL[a.type]}
          </div>
        </div>
      </div>
      <div className="px-4 pt-3 text-lg font-bold tracking-tight">{a.name}</div>
      <div className="grid grid-cols-3 gap-2 px-4 py-3">
        <Stat label="Distance" value={fmtKm(a.distance)} unit="km" size="sm" />
        <Stat label={sp.label} value={sp.value} unit={sp.unit} size="sm" />
        <Stat label="Temps" value={fmtDuration(a.movingTime, false)} size="sm" />
      </div>
      <TrackThumb points={a.segments.flat()} className="aspect-[2/1] w-full" />
    </Link>
  );
}
