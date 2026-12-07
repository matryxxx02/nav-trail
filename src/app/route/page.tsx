"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Download, MoreHorizontal, Navigation, Pencil, Trash2, Watch } from "lucide-react";
import { ActivityCard, Stat } from "@/components/cards";
import { ConfirmDialog, RenameDialog } from "@/components/dialogs";
import { ElevationChart } from "@/components/elevation-chart";
import { TrackMap } from "@/components/map/track-map";
import { ManeuverIcon } from "@/components/nav/maneuver-icon";
import { OfflineDownload } from "@/components/offline-download";
import { BackButton, NotFound } from "@/components/page";
import { Button, buttonVariants } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useActivities, useRoute } from "@/hooks/use-data";
import { deleteRoute, saveRoute } from "@/lib/db";
import { fmtDuration, fmtKm } from "@/lib/format";
import { buildTrack, downloadText, pointAt, routeToGPX, slug } from "@/lib/gpx";
import { postNative, useIsNative } from "@/lib/native";
import { cn } from "@/lib/utils";

export default function Page() {
  return (
    <Suspense fallback={<RouteSkeleton />}>
      <RouteDetail />
    </Suspense>
  );
}

/** Estimation du temps (Munter simplifiée) : 4,5 km/h à plat + 1 h / 600 m D+. */
const estimate = (d: number, gain: number) => (d / 1000 / 4.5 + gain / 600) * 3600;

function RouteDetail() {
  const id = useSearchParams().get("id");
  const router = useRouter();
  const { data: route, loading } = useRoute(id);
  const { data: activities } = useActivities();
  const track = useMemo(() => (route ? buildTrack(route.points) : null), [route]);
  const [hoverD, setHoverD] = useState<number | null>(null);
  const [rename, setRename] = useState(false);
  const [del, setDel] = useState(false);
  const segments = useMemo(() => (track ? [track.pts] : []), [track]);
  const native = useIsNative();

  if (loading) return <RouteSkeleton />;
  if (!route || !track) return <NotFound what="Itinéraire" />;

  const done = activities?.filter((a) => a.routeId === route.id) ?? [];
  const highlight = hoverD != null ? pointAt(track, hoverD) : null;
  const samples = track.hasEle ? track.pts.map((p) => ({ d: p.d, ele: p.ele! })) : [];
  const turns = track.turns.filter((t) => t.maneuver !== "arrive");

  return (
    <div className="md:grid md:h-dvh md:grid-cols-[minmax(0,1fr)_420px] lg:grid-cols-[minmax(0,1fr)_460px]">
      <div className="relative h-[42dvh] md:order-2 md:h-full">
        <TrackMap segments={segments} turns={track.turns} highlight={highlight} className="absolute inset-0" />
        <BackButton fallback="/routes/" className="absolute top-[max(env(safe-area-inset-top),0.75rem)] left-3 z-10 md:hidden" />
      </div>

      <div className="relative z-10 -mt-5 rounded-t-3xl bg-background px-4 pt-5 pb-28 md:order-1 md:mt-0 md:overflow-y-auto md:rounded-none md:border-r md:pb-8">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-muted md:hidden" />
        <div className="mb-1 flex items-start gap-2">
          <h1 className="min-w-0 flex-1 text-2xl font-bold tracking-tight break-words">{route.name}</h1>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-lg" aria-label="Plus d'options" />}>
              <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setRename(true)}><Pencil /> Renommer</DropdownMenuItem>
              <DropdownMenuItem onClick={() => downloadText(`${slug(route.name)}.gpx`, routeToGPX(route))}><Download /> Exporter le GPX</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => setDel(true)}><Trash2 /> Supprimer</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <p className="mb-5 text-sm text-muted-foreground">
          {track.turns.length - 1} changements de direction · {done.length ? `fait ${done.length} fois` : "jamais parcouru"}
        </p>

        <div className="mb-5 grid grid-cols-3 gap-3 rounded-2xl bg-muted/50 p-4">
          <Stat label="Distance" value={fmtKm(route.distance, 1)} unit="km" />
          <Stat label="Dénivelé +" value={Math.round(route.gain)} unit="m" />
          <Stat label="Durée est." value={fmtDuration(estimate(route.distance, route.gain), false)} />
          <Stat label="Dénivelé −" value={Math.round(route.loss)} unit="m" size="sm" />
          <Stat label="Alt. max" value={track.hasEle ? Math.round(track.maxEle) : "—"} unit="m" size="sm" />
          <Stat label="Alt. min" value={track.hasEle ? Math.round(track.minEle) : "—"} unit="m" size="sm" />
        </div>

        <div className="mb-6 flex gap-2">
          <Link
            href={`/record/?route=${route.id}`}
            className={cn(buttonVariants({ size: "lg" }), "h-11 flex-1 text-base font-semibold shadow-lg shadow-primary/25")}
          >
            <Navigation className="size-5" /> Démarrer
          </Link>
          <OfflineDownload route={route} />
        </div>
        {native && (
          <Button variant="outline" size="lg" className="-mt-3 mb-6 h-11 w-full" onClick={() => postNative({ type: "route:sendToWatch", route })}>
            <Watch className="size-5" /> Envoyer sur la montre
          </Button>
        )}

        <h2 className="mb-2 text-sm font-semibold">Profil altimétrique</h2>
        <ElevationChart samples={samples} onHover={setHoverD} className="mb-6" height={130} />

        {turns.length > 0 && (
          <>
            <h2 className="mb-2 text-sm font-semibold">Feuille de route</h2>
            <ol className="mb-6 divide-y rounded-2xl border">
              {turns.slice(0, 40).map((t) => (
                <li
                  key={t.i}
                  className="flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm hover:bg-muted/50"
                  onMouseEnter={() => setHoverD(t.d)}
                  onMouseLeave={() => setHoverD(null)}
                  onClick={() => setHoverD(t.d)}
                >
                  <span className="grid size-8 place-items-center rounded-full bg-primary/10 text-primary">
                    <ManeuverIcon maneuver={t.maneuver} className="size-4" />
                  </span>
                  <span className="flex-1">{t.text}</span>
                  <span className="text-muted-foreground tabular-nums">{fmtKm(t.d)} km</span>
                </li>
              ))}
              {turns.length > 40 && <li className="px-3 py-2 text-center text-xs text-muted-foreground">+ {turns.length - 40} autres</li>}
            </ol>
          </>
        )}

        {done.length > 0 && (
          <>
            <h2 className="mb-2 text-sm font-semibold">Tes passages</h2>
            <div className="grid gap-3">{done.slice(0, 3).map((a) => <ActivityCard key={a.id} activity={a} />)}</div>
          </>
        )}
      </div>

      <RenameDialog open={rename} onOpenChange={setRename} initial={route.name} onSave={(name) => saveRoute({ ...route, name })} />
      <ConfirmDialog
        open={del}
        onOpenChange={setDel}
        title="Supprimer l'itinéraire ?"
        description="Tes activités enregistrées sur cet itinéraire sont conservées."
        confirmLabel="Supprimer"
        destructive
        onConfirm={async () => { await deleteRoute(route.id); router.replace("/routes/"); }}
      />
    </div>
  );
}

function RouteSkeleton() {
  return (
    <div>
      <Skeleton className="h-[42dvh] rounded-none" />
      <div className="space-y-3 p-4">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-24" />
        <Skeleton className="h-11" />
      </div>
    </div>
  );
}
