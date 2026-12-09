"use client";

import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  ChevronUp, Compass, FlaskConical, Layers, LocateFixed, Navigation2, Pause, Play, Square, Volume2, VolumeX,
} from "lucide-react";
import { ActivityIcon, Stat } from "@/components/cards";
import { ConfirmDialog } from "@/components/dialogs";
import { ElevationChart } from "@/components/elevation-chart";
import { BackButton } from "@/components/page";
import { GpsBadge, GuidanceBanner } from "@/components/nav/guidance-banner";
import { NavMap } from "@/components/nav/nav-map";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useRoute } from "@/hooks/use-data";
import { discardPendingSession, getPendingSession, useSession } from "@/hooks/use-session";
import { BASEMAPS } from "@/lib/basemaps";
import { useNativeLocation } from "@/lib/native";
import { distance } from "@/lib/geo";
import { ACTIVITY_LABEL, defaultActivityName, fmtDistShort, fmtDuration, fmtKm, speedStat } from "@/lib/format";
import { useSettings } from "@/lib/settings";
import type { ActivityType } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function Page() {
  return (
    <Suspense fallback={<div className="h-dvh bg-[#e8e4dc]" />}>
      <Recorder />
    </Suspense>
  );
}

function Recorder() {
  const params = useSearchParams();
  const router = useRouter();
  const routeId = params.get("route");
  const resume = params.get("resume") === "1";
  const { data: route, loading } = useRoute(routeId);
  const [settings, update] = useSettings();
  const s = useSession(routeId ? route : undefined, { resume });
  const [type, setType] = useState<ActivityType>(settings.activityType);
  const [follow, setFollow] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [finishOpen, setFinishOpen] = useState(false);
  const [pending, setPending] = useState<{ routeId?: string; savedAt: number } | null>(null);
  const headingUp = settings.mapOrientation === "heading";

  // Activité interrompue à reprendre ?
  useEffect(() => {
    if (resume) return;
    getPendingSession().then((p) => p && setPending(p));
  }, [resume]);

  const heading = s.heading;

  // Hauteurs du bandeau et du panneau, pour cadrer la carte
  const topRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [insets, setInsets] = useState({ top: 80, bottom: 200 });
  useLayoutEffect(() => {
    const ro = new ResizeObserver(() =>
      setInsets({ top: (topRef.current?.offsetHeight ?? 0) + 16, bottom: (bottomRef.current?.offsetHeight ?? 0) + 8 })
    );
    if (topRef.current) ro.observe(topRef.current);
    if (bottomRef.current) ro.observe(bottomRef.current);
    return () => ro.disconnect();
  }, []);

  const active = s.status !== "ready";
  const st = s.stats;
  const sp = speedStat(active ? s.type : type, st.speed);
  const avg = speedStat(active ? s.type : type, st.avgSpeed);
  const g = s.guide;
  const distToStart = s.fix && s.track ? distance(s.fix, s.track.pts[0]) : null;
  const eta = g && st.avgSpeed > 0.5 ? g.remaining / st.avgSpeed : g ? (g.remaining / 1000 / 4.5 + g.remainingGain / 600) * 3600 : 0;
  const samples = useMemo(() => (s.track?.hasEle ? s.track.pts.map((p) => ({ d: p.d, ele: p.ele! })) : []), [s.track]);

  const start = () => {
    if (!s.fix && !s.sim.on) {
      toast.error("Position GPS introuvable", { description: s.gpsError ?? "Attends quelques secondes à découvert." });
      return;
    }
    update({ activityType: type });
    setFollow(true);
    s.start(type);
  };

  const onPan = useCallback(() => setFollow(false), []);

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#e8e4dc] select-none">
      <NavMap
        className="absolute inset-0"
        track={s.track}
        fix={s.fix}
        guide={g}
        heading={heading}
        recorded={active ? st.points : []}
        follow={follow}
        headingUp={headingUp && active}
        insets={insets}
        onUserPan={onPan}
      />

      {/* --- Haut : bandeau de guidage / barre d'état --- */}
      <div ref={topRef} className="absolute inset-x-0 top-0 z-20 mx-auto max-w-xl space-y-2 px-3 pt-[max(var(--safe-top),0.75rem)]">
        {active && g ? (
          <GuidanceBanner g={g} heading={headingUp ? heading : 0} />
        ) : (
          <div className="flex items-center gap-2">
            {!active && <BackButton fallback={routeId ? `/route/?id=${routeId}` : "/"} />}
            <div className="flex-1" />
            <GpsBadge accuracy={s.sim.on ? 5 : (s.fix?.accuracy ?? null)} error={s.sim.on ? null : s.gpsError} />
          </div>
        )}
        {active && (st.autoPaused || s.status === "paused") && (
          <div className="mx-auto w-fit rounded-full bg-neutral-900/90 px-4 py-1.5 text-sm font-semibold text-white shadow">
            {s.status === "paused" ? "En pause" : "Pause auto"}
          </div>
        )}
      </div>

      {/* --- Boutons flottants --- */}
      <div className="absolute right-3 z-20 flex flex-col gap-2" style={{ bottom: insets.bottom + 12 }}>
          <DropdownMenu>
            <DropdownMenuTrigger render={<FabButton aria-label="Fond de carte" />}>
              <Layers />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" side="left">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Fond de carte</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={settings.basemap} onValueChange={(v) => update({ basemap: v as string })}>
                  {BASEMAPS.map((b) => <DropdownMenuRadioItem key={b.id} value={b.id}>{b.name}</DropdownMenuRadioItem>)}
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Test sans bouger</DropdownMenuLabel>
                <div className="flex items-center justify-between gap-6 px-1.5 py-1 text-sm">
                  <span className="flex items-center gap-1.5"><FlaskConical className="size-4" /> Simulation</span>
                  <Switch checked={s.sim.on} disabled={!s.track} onCheckedChange={(on) => s.setSim({ ...s.sim, on })} />
                </div>
                {s.sim.on && (
                  <DropdownMenuRadioGroup value={String(s.sim.factor)} onValueChange={(v) => s.setSim({ on: true, factor: Number(v) })}>
                    {[1, 5, 20].map((f) => <DropdownMenuRadioItem key={f} value={String(f)}>Vitesse ×{f}</DropdownMenuRadioItem>)}
                  </DropdownMenuRadioGroup>
                )}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        <FabButton aria-label={s.voice ? "Couper le guidage vocal" : "Activer le guidage vocal"} onClick={() => { s.setVoice(!s.voice); update({ voice: !s.voice }); }}>
          {s.voice ? <Volume2 /> : <VolumeX className="text-muted-foreground" />}
        </FabButton>
        <FabButton
          aria-label="Orientation de la carte"
          onClick={() => { update({ mapOrientation: headingUp ? "north" : "heading" }); setFollow(true); }}
        >
          {headingUp ? <Navigation2 className="fill-current text-primary" /> : <Compass />}
        </FabButton>
        {!follow && (
          <FabButton aria-label="Recentrer" className="bg-primary text-primary-foreground hover:bg-primary/90" onClick={() => setFollow(true)}>
            <LocateFixed />
          </FabButton>
        )}
      </div>

      {/* --- Bas : statistiques et commandes --- */}
      <div ref={bottomRef} className="absolute inset-x-0 bottom-0 z-20">
        <div className="mx-auto max-w-xl rounded-t-3xl bg-background px-4 pt-2 pb-[max(env(safe-area-inset-bottom),1rem)] shadow-[0_-8px_30px_rgba(0,0,0,.18)]">
          {s.track && active && (
            <button className="mx-auto mb-1 flex w-full flex-col items-center" onClick={() => setExpanded((e) => !e)} aria-label="Plus de statistiques">
              <ChevronUp className={cn("size-5 text-muted-foreground transition-transform", expanded && "rotate-180")} />
            </button>
          )}

          {!active ? (
            <ReadyPanel
              routeName={route?.name}
              routeKm={route ? fmtKm(route.distance, 1) : null}
              routeGain={route ? Math.round(route.gain) : null}
              loading={!!routeId && loading}
              distToStart={distToStart}
              type={type}
              setType={setType}
              onStart={start}
            />
          ) : (
            <>
              {s.track && g && (
                <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary transition-[width] duration-700" style={{ width: `${Math.min(100, g.progress * 100)}%` }} />
                </div>
              )}
              <div className="grid grid-cols-3 gap-2 text-center">
                <Stat label="Temps" value={fmtDuration(st.movingTime)} size="lg" />
                <Stat label="Distance" value={fmtKm(st.distance)} unit="km" size="lg" />
                <Stat label={sp.label} value={sp.value} unit={sp.unit} size="lg" />
              </div>
              {(expanded || !s.track) && (
                <div className="mt-3 grid grid-cols-3 gap-2 border-t pt-3 text-center">
                  {g ? (
                    <>
                      <Stat label="Restant" value={fmtKm(g.remaining)} unit="km" size="sm" />
                      <Stat label="D+ restant" value={Math.round(g.remainingGain)} unit="m" size="sm" />
                      <Stat label="Arrivée dans" value={fmtDuration(eta, false)} size="sm" />
                    </>
                  ) : (
                    <>
                      <Stat label={`Moy. ${avg.label.toLowerCase()}`} value={avg.value} unit={avg.unit} size="sm" />
                      <Stat label="D+" value={Math.round(st.gain)} unit="m" size="sm" />
                      <Stat label="Écoulé" value={fmtDuration(st.elapsed, false)} size="sm" />
                    </>
                  )}
                </div>
              )}
              {expanded && g && (
                <>
                  <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                    <Stat label={`Moy. ${avg.label.toLowerCase()}`} value={avg.value} unit={avg.unit} size="sm" />
                    <Stat label="D+ fait" value={Math.round(st.gain)} unit="m" size="sm" />
                    <Stat label="Écoulé" value={fmtDuration(st.elapsed, false)} size="sm" />
                  </div>
                  <ElevationChart samples={samples} progress={g.along} compact height={64} className="mt-3" />
                </>
              )}

              <div className="mt-4 flex items-center justify-center gap-4">
                {s.status === "recording" ? (
                  <button
                    onClick={s.pause}
                    className="grid size-[72px] place-items-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30 active:scale-95"
                    aria-label="Pause"
                  >
                    <Pause className="size-8 fill-current" />
                  </button>
                ) : (
                  <>
                    <button onClick={s.resume} className="flex h-14 flex-1 items-center justify-center gap-2 rounded-full bg-primary text-lg font-semibold text-primary-foreground shadow-lg shadow-primary/30 active:scale-95">
                      <Play className="size-5 fill-current" /> Reprendre
                    </button>
                    <button onClick={() => setFinishOpen(true)} className="flex h-14 flex-1 items-center justify-center gap-2 rounded-full bg-foreground text-lg font-semibold text-background active:scale-95">
                      <Square className="size-4 fill-current" /> Terminer
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <FinishDialog
        open={finishOpen}
        onOpenChange={setFinishOpen}
        defaultName={defaultActivityName(s.type, st.startedAt)}
        summary={{ distance: st.distance, time: st.movingTime, gain: st.gain, type: s.type }}
        onSave={async (name) => {
          const a = await s.finish(name);
          if (a) {
            toast.success("Activité enregistrée");
            router.replace(`/activity/?id=${a.id}`);
          } else {
            toast.error("Activité trop courte, rien n'a été enregistré");
            router.replace("/");
          }
        }}
        onDiscard={async () => { await s.discard(); router.replace("/"); }}
      />

      <ConfirmDialog
        open={!!pending}
        onOpenChange={(o) => !o && setPending(null)}
        title="Reprendre l'activité en cours ?"
        description="Une activité a été interrompue avant d'être terminée. Tu peux la reprendre là où tu en étais."
        confirmLabel="Reprendre"
        onConfirm={() => {
          const p = pending!;
          router.replace(`/record/?${p.routeId ? `route=${p.routeId}&` : ""}resume=1`);
        }}
      />
      {pending && (
        <button
          className="fixed bottom-4 left-1/2 z-[60] -translate-x-1/2 text-sm text-white underline"
          onClick={async () => { await discardPendingSession(); setPending(null); toast("Activité interrompue supprimée"); }}
        >
          Supprimer l&apos;activité interrompue
        </button>
      )}
    </div>
  );
}

function ReadyPanel({
  routeName, routeKm, routeGain, loading, distToStart, type, setType, onStart,
}: {
  routeName?: string; routeKm: string | null; routeGain: number | null; loading: boolean;
  distToStart: number | null; type: ActivityType; setType: (t: ActivityType) => void; onStart: () => void;
}) {
  const nativeLocation = useNativeLocation();
  return (
    <div className="pt-2">
      {(routeName || loading) && (
        <div className="mb-3">
          <div className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Itinéraire</div>
          <div className="truncate text-lg font-bold">{routeName ?? "Chargement…"}</div>
          {routeKm && (
            <div className="text-sm text-muted-foreground tabular-nums">
              {routeKm} km · D+ {routeGain} m
              {distToStart != null && (
                <span className={cn("ml-2 font-medium", distToStart > 200 ? "text-amber-600" : "text-green-600")}>
                  · Départ {distToStart < 30 ? "ici" : `à ${fmtDistShort(distToStart)}`}
                </span>
              )}
            </div>
          )}
        </div>
      )}
      <div className="mb-4 grid grid-cols-3 gap-2">
        {(["run", "hike", "ride"] as ActivityType[]).map((t) => (
          <button
            key={t}
            onClick={() => setType(t)}
            className={cn(
              "flex flex-col items-center gap-1 rounded-2xl border-2 py-2.5 text-xs font-semibold transition-colors",
              type === t ? "border-primary bg-primary/5 text-primary" : "border-transparent bg-muted text-muted-foreground"
            )}
          >
            <ActivityIcon type={t} className="size-5" />
            {ACTIVITY_LABEL[t]}
          </button>
        ))}
      </div>
      <button
        onClick={onStart}
        className="mx-auto flex h-16 w-full items-center justify-center gap-2 rounded-full bg-primary text-lg font-bold text-primary-foreground shadow-lg shadow-primary/30 transition active:scale-[.98]"
      >
        <Play className="size-5 fill-current" /> {routeName ? "Démarrer la navigation" : "Démarrer l'enregistrement"}
      </button>
      <p className="mt-3 text-center text-xs text-muted-foreground">
        {nativeLocation
          ? "Tu peux verrouiller le téléphone : la position continue d'être enregistrée."
          : <>L&apos;écran reste allumé pendant l&apos;activité : ne verrouille pas le téléphone, sinon le GPS s&apos;arrête jusqu&apos;à ton retour dans l&apos;app.</>}
      </p>
    </div>
  );
}

function FinishDialog({
  open, onOpenChange, defaultName, summary, onSave, onDiscard,
}: {
  open: boolean; onOpenChange: (o: boolean) => void; defaultName: string;
  summary: { distance: number; time: number; gain: number; type: ActivityType };
  onSave: (name: string) => Promise<void>; onDiscard: () => void;
}) {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const sp = speedStat(summary.type, summary.time ? summary.distance / summary.time : 0);
  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Terminer l&apos;activité</DialogTitle>
            <DialogDescription>Donne-lui un nom et enregistre-la.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 rounded-2xl bg-muted/60 p-4">
            <Stat label="Distance" value={fmtKm(summary.distance)} unit="km" />
            <Stat label="Temps" value={fmtDuration(summary.time)} />
            <Stat label={sp.label} value={sp.value} unit={sp.unit} />
            <Stat label="Dénivelé +" value={Math.round(summary.gain)} unit="m" />
          </div>
          <Input placeholder={defaultName} value={name} onChange={(e) => setName(e.target.value)} className="h-11" />
          <DialogFooter className="sm:justify-between">
            <Button variant="destructive" onClick={() => setConfirmDiscard(true)}>Supprimer</Button>
            <Button
              size="lg"
              disabled={saving}
              onClick={async () => { setSaving(true); await onSave(name); setSaving(false); }}
            >
              Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={confirmDiscard}
        onOpenChange={setConfirmDiscard}
        title="Supprimer cette activité ?"
        description="L'enregistrement sera définitivement perdu."
        confirmLabel="Supprimer"
        destructive
        onConfirm={onDiscard}
      />
    </>
  );
}

function FabButton({ className, ...props }: React.ComponentProps<"button">) {
  return (
    <button
      {...props}
      className={cn(
        "grid size-12 place-items-center rounded-full bg-background text-foreground shadow-lg transition active:scale-95 [&_svg]:size-5",
        className
      )}
    />
  );
}

