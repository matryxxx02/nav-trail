"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Download, MapPlus, MoreHorizontal, Pencil, Route as RouteIcon, Share2, Trash2 } from "lucide-react";
import { ActivityIcon, Stat } from "@/components/cards";
import { ConfirmDialog, RenameDialog } from "@/components/dialogs";
import { ElevationChart } from "@/components/elevation-chart";
import { TrackMap } from "@/components/map/track-map";
import { BackButton, NotFound } from "@/components/page";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useActivity } from "@/hooks/use-data";
import { deleteActivity, saveActivity, saveRoute, uid } from "@/lib/db";
import { ACTIVITY_LABEL, fmtDate, fmtDuration, fmtKm, fmtPace, fmtSpeed, speedStat } from "@/lib/format";
import { activityToGPX, downloadText, routeFromGPX, parseGPX, slug } from "@/lib/gpx";
import { distance } from "@/lib/geo";
import { elevationSamples, splits } from "@/lib/stats";

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="h-dvh rounded-none" />}>
      <ActivityDetail />
    </Suspense>
  );
}

function ActivityDetail() {
  const id = useSearchParams().get("id");
  const router = useRouter();
  const { data: a, loading } = useActivity(id);
  const [hoverD, setHoverD] = useState<number | null>(null);
  const [rename, setRename] = useState(false);
  const [del, setDel] = useState(false);

  const segments = useMemo(() => a?.segments.map((s) => s.map((p) => ({ lat: p[0], lon: p[1] }))) ?? [], [a]);
  const samples = useMemo(() => (a ? elevationSamples(a) : []), [a]);
  const kms = useMemo(() => (a ? splits(a) : []), [a]);
  // position sur la carte correspondant au survol du profil
  const highlight = (() => {
    if (hoverD == null || !a) return null;
    let d = 0;
    for (const seg of a.segments)
      for (let i = 1; i < seg.length; i++) {
        d += distance({ lat: seg[i - 1][0], lon: seg[i - 1][1] }, { lat: seg[i][0], lon: seg[i][1] });
        if (d >= hoverD) return { lat: seg[i][0], lon: seg[i][1] };
      }
    return null;
  })();

  if (loading) return <Skeleton className="h-dvh rounded-none" />;
  if (!a) return <NotFound what="Activité" />;

  const avg = a.movingTime ? a.distance / a.movingTime : 0;
  const sp = speedStat(a.type, avg);
  const maxSp = speedStat(a.type, a.maxSpeed);
  const fastest = kms.filter((k) => k.dist >= 999).reduce((m, k) => Math.min(m, k.time), Infinity);
  const slowest = Math.max(...kms.map((k) => (k.time / k.dist) * 1000), 1);

  const saveAsRoute = async () => {
    const pts = a.segments.flat();
    const gpx = activityToGPX({ ...a, segments: [pts] });
    const r = await saveRoute({ id: uid(), createdAt: Date.now(), ...routeFromGPX(parseGPX(gpx)), name: a.name });
    toast.success("Itinéraire créé", { action: { label: "Voir", onClick: () => router.push(`/route/?id=${r.id}`) } });
  };

  const share = async () => {
    const text = `${a.name} — ${fmtKm(a.distance)} km en ${fmtDuration(a.movingTime)} · D+ ${Math.round(a.gain)} m`;
    const file = new File([activityToGPX(a)], `${slug(a.name)}.gpx`, { type: "application/gpx+xml" });
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ title: a.name, text, files: [file] });
      else if (navigator.share) await navigator.share({ title: a.name, text });
      else { await navigator.clipboard.writeText(text); toast.success("Résumé copié"); }
    } catch {}
  };

  return (
    <div className="md:grid md:h-dvh md:grid-cols-[minmax(0,1fr)_420px] lg:grid-cols-[minmax(0,1fr)_460px]">
      <div className="relative h-[42dvh] md:order-2 md:h-full">
        <TrackMap segments={segments} highlight={highlight} className="absolute inset-0" />
        <BackButton fallback="/activities/" className="absolute top-[max(env(safe-area-inset-top),0.75rem)] left-3 z-10 md:hidden" />
      </div>

      <div className="relative z-10 -mt-5 rounded-t-3xl bg-background px-4 pt-5 pb-28 md:order-1 md:mt-0 md:overflow-y-auto md:rounded-none md:border-r md:pb-8">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-muted md:hidden" />
        <div className="mb-1 flex items-center gap-2 text-sm text-muted-foreground">
          <ActivityIcon type={a.type} className="size-4" />
          <span className="first-letter:uppercase">{fmtDate(a.startedAt)}</span>
          <span>· {ACTIVITY_LABEL[a.type]}</span>
        </div>
        <div className="mb-4 flex items-start gap-2">
          <h1 className="min-w-0 flex-1 text-2xl font-bold tracking-tight break-words">{a.name}</h1>
          <Button variant="ghost" size="icon-lg" onClick={share} aria-label="Partager"><Share2 /></Button>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-lg" aria-label="Plus d'options" />}>
              <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setRename(true)}><Pencil /> Renommer</DropdownMenuItem>
              <DropdownMenuItem onClick={() => downloadText(`${slug(a.name)}.gpx`, activityToGPX(a))}><Download /> Exporter le GPX</DropdownMenuItem>
              <DropdownMenuItem onClick={saveAsRoute}><MapPlus /> Créer un itinéraire</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => setDel(true)}><Trash2 /> Supprimer</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {a.routeId && (
          <Link href={`/route/?id=${a.routeId}`} className="mb-4 flex items-center gap-2 rounded-xl bg-muted/60 px-3 py-2 text-sm">
            <RouteIcon className="size-4 text-primary" />
            <span className="flex-1 truncate">Itinéraire : <b>{a.routeName}</b></span>
            {a.routeCompletion != null && <span className="text-muted-foreground tabular-nums">{Math.round(Math.min(1, a.routeCompletion) * 100)} %</span>}
          </Link>
        )}

        <div className="mb-6 grid grid-cols-3 gap-x-3 gap-y-4 rounded-2xl bg-muted/50 p-4">
          <Stat label="Distance" value={fmtKm(a.distance)} unit="km" />
          <Stat label={sp.label} value={sp.value} unit={sp.unit} />
          <Stat label="Temps" value={fmtDuration(a.movingTime)} />
          <Stat label="Dénivelé +" value={Math.round(a.gain)} unit="m" size="sm" />
          <Stat label={a.type === "ride" ? "Vit. max" : "Allure max"} value={maxSp.value} unit={maxSp.unit} size="sm" />
          <Stat label="Temps écoulé" value={fmtDuration(a.elapsedTime)} size="sm" />
        </div>

        <h2 className="mb-2 text-sm font-semibold">Altitude</h2>
        <ElevationChart samples={samples} onHover={setHoverD} height={120} className="mb-6" />

        {kms.length > 0 && (
          <>
            <h2 className="mb-2 text-sm font-semibold">Splits</h2>
            <div className="mb-6 overflow-hidden rounded-2xl border text-sm">
              <div className="grid grid-cols-[3rem_1fr_4rem_3.5rem] gap-2 bg-muted/50 px-3 py-2 text-xs font-medium text-muted-foreground">
                <span>Km</span><span>{a.type === "ride" ? "Vitesse" : "Allure"}</span><span className="text-right">Temps</span><span className="text-right">D+</span>
              </div>
              {kms.map((k) => {
                const v = k.dist / Math.max(1, k.time);
                const rel = ((k.time / k.dist) * 1000) / slowest;
                return (
                  <div key={k.km} className="grid grid-cols-[3rem_1fr_4rem_3.5rem] items-center gap-2 border-t px-3 py-2 tabular-nums">
                    <span className="font-medium">{k.dist < 999 ? fmtKm(k.dist) : k.km}</span>
                    <span className="flex items-center gap-2">
                      <span className="w-11">{a.type === "ride" ? fmtSpeed(v) : fmtPace(v)}</span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                        <span
                          className={k.time === fastest ? "block h-full rounded-full bg-primary" : "block h-full rounded-full bg-primary/40"}
                          style={{ width: `${Math.max(10, (1 - rel) * 100 + 30)}%` }}
                        />
                      </span>
                    </span>
                    <span className="text-right">{fmtDuration(k.time)}</span>
                    <span className="text-right text-muted-foreground">{Math.round(k.gain)} m</span>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      <RenameDialog open={rename} onOpenChange={setRename} initial={a.name} onSave={(name) => saveActivity({ ...a, name })} />
      <ConfirmDialog
        open={del}
        onOpenChange={setDel}
        title="Supprimer cette activité ?"
        description="Cette action est définitive."
        confirmLabel="Supprimer"
        destructive
        onConfirm={async () => { await deleteActivity(a.id); router.replace("/activities/"); }}
      />
    </div>
  );
}
