"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Map as MLMap, MapMouseEvent } from "maplibre-gl";
import { toast } from "sonner";
import { Check, Loader2, LocateFixed, Save, Shuffle, Sparkles, TriangleAlert } from "lucide-react";
import { ActivityIcon, Stat } from "@/components/cards";
import { MapView } from "@/components/map/map-view";
import { fitTo, setLine, setPoints } from "@/components/map/layers";
import { BackButton } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { saveRoute, uid } from "@/lib/db";
import { ACTIVITY_LABEL, estimateDuration, fmtDuration, fmtKm } from "@/lib/format";
import type { LatLon } from "@/lib/geo";
import { routeFromGPX } from "@/lib/gpx";
import { generateLoop, generateThroughSegments, type Generated } from "@/lib/routegen";
import { useSettings } from "@/lib/settings";
import { climbLabel, exploreSegments, setStravaToken, useStravaToken, type StravaSegment } from "@/lib/strava";
import type { ActivityType } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Orange Strava pour les segments ; la trace générée garde le magenta. */
const SEGMENT = "#fc4c02";
const START = "#16a34a";

const RANGE: Record<ActivityType, { min: number; max: number; step: number; def: number }> = {
  run: { min: 3, max: 42, step: 1, def: 10 },
  hike: { min: 3, max: 30, step: 1, def: 10 },
  ride: { min: 10, max: 150, step: 5, def: 40 },
};

const toLngLat = (pts: LatLon[]) => pts.map((p) => [p.lon, p.lat] as [number, number]);

export default function GeneratePage() {
  const router = useRouter();
  const [settings] = useSettings();
  const [map, setMap] = useState<MLMap | null>(null);
  const [start, setStart] = useState<LatLon | null>(null);
  // sport et distance : ceux des réglages tant que l'utilisateur n'a rien choisi
  const [pickedType, setPickedType] = useState<ActivityType | null>(null);
  const type = pickedType ?? settings.activityType;
  const [pickedKm, setKm] = useState<number | null>(null);
  const km = pickedKm ?? RANGE[type].def;
  const [variant, setVariant] = useState(0);
  const [result, setResult] = useState<Generated | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const token = useStravaToken();
  const [segments, setSegments] = useState<StravaSegment[] | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [searching, setSearching] = useState(false);
  const abort = useRef<AbortController | null>(null);

  // Couches dans l'ordre d'affichage, puis un toucher sur la carte place le départ
  useEffect(() => {
    if (!map) return;
    setLine(map, "segs", [], { color: SEGMENT, width: 3, opacity: 0.6 });
    setLine(map, "segs-on", [], { color: SEGMENT, width: 6 });
    setLine(map, "gen", [], { width: 5 });
    setPoints(map, "via", [], 4);
    setPoints(map, "start", []);
    const onClick = (e: MapMouseEvent) => setStart({ lat: e.lngLat.lat, lon: e.lngLat.lng });
    map.on("click", onClick);
    map.getCanvas().style.cursor = "crosshair";
    return () => void map.off("click", onClick);
  }, [map]);

  useEffect(() => {
    if (!map) return;
    setPoints(map, "start", start ? [{ ...start, color: START }] : []);
  }, [map, start]);

  useEffect(() => {
    if (!map) return;
    setLine(map, "gen", result ? result.points.map((p) => [p[1], p[0]] as [number, number]) : [], { width: 5 });
    setPoints(map, "via", result ? result.via.map((p) => ({ ...p, color: "#fff" })) : [], 4);
  }, [map, result]);

  useEffect(() => {
    if (!map) return;
    const list = segments ?? [];
    setLine(map, "segs", list.filter((s) => !selected.includes(s.id)).map((s) => toLngLat(s.points)), { color: SEGMENT });
    setLine(map, "segs-on", list.filter((s) => selected.includes(s.id)).map((s) => toLngLat(s.points)), { color: SEGMENT });
  }, [map, segments, selected]);

  const pickType = (t: ActivityType) => {
    setPickedType(t);
    setKm(null);
  };

  const locate = () => {
    if (!navigator.geolocation) return toast.error("Géolocalisation indisponible");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const here = { lat: p.coords.latitude, lon: p.coords.longitude };
        setStart(here);
        map?.flyTo({ center: [here.lon, here.lat], zoom: 13 });
      },
      () => toast.error("Position introuvable : touche la carte pour placer le départ"),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const chosen = (segments ?? []).filter((s) => selected.includes(s.id));

  const generate = async (v = variant) => {
    if (!start) return;
    abort.current?.abort();
    const ctl = (abort.current = new AbortController());
    setBusy(true);
    setError(null);
    try {
      const g = chosen.length
        ? await generateThroughSegments(start, chosen, type, ctl.signal)
        : await generateLoop(start, km * 1000, type, v, ctl.signal);
      setResult(g);
      if (map) fitTo(map, g.points.map(([lat, lon]) => ({ lat, lon })), 40, true);
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError((e as Error).message);
    } finally {
      if (abort.current === ctl) setBusy(false);
    }
  };

  const another = () => {
    setVariant(variant + 1);
    generate(variant + 1);
  };

  const findSegments = async () => {
    if (!start || !token) return;
    setSearching(true);
    setError(null);
    try {
      const list = await exploreSegments(token, start, Math.max(1500, (km * 1000) / 4), type);
      setSegments(list);
      setSelected([]);
      if (!list.length) toast("Aucun segment populaire autour du départ");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSearching(false);
    }
  };

  const save = async () => {
    if (!result) return;
    const name = chosen.length
      ? `Boucle par ${chosen.map((s) => s.name).join(", ")}`.slice(0, 80)
      : `Boucle ${fmtKm(result.distance, 1)} km`;
    const waypoints = chosen.map((s) => ({ ...s.start, name: `Segment : ${s.name}` }));
    const r = await saveRoute({ id: uid(), createdAt: Date.now(), ...routeFromGPX({ name, points: result.points, waypoints }) });
    toast.success(`« ${r.name} » enregistré`);
    router.push(`/route/?id=${r.id}`);
  };

  const range = RANGE[type];

  return (
    <div className="md:grid md:h-dvh md:grid-cols-[minmax(0,1fr)_420px] lg:grid-cols-[minmax(0,1fr)_460px]">
      <div className="relative h-[45dvh] md:order-2 md:h-full">
        <MapView className="absolute inset-0" onReady={setMap} />
        <BackButton fallback="/routes/" className="absolute top-[max(env(safe-area-inset-top),0.75rem)] left-3 z-10 md:hidden" />
        {!start && (
          <div className="pointer-events-none absolute inset-x-0 bottom-10 z-10 flex justify-center">
            <span className="rounded-full bg-background/90 px-4 py-2 text-sm font-medium shadow-md backdrop-blur">
              Touche la carte pour placer le départ
            </span>
          </div>
        )}
      </div>

      <div className="space-y-5 px-4 py-5 md:overflow-y-auto md:py-8">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Générer un itinéraire</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Une boucle depuis ton départ, par les sentiers et petites routes, à la distance voulue.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1 text-sm">
            <div className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Départ</div>
            <div className="truncate tabular-nums">
              {start ? `${start.lat.toFixed(5)}, ${start.lon.toFixed(5)}` : "Pas encore choisi"}
            </div>
          </div>
          <Button variant="outline" onClick={locate}><LocateFixed /> Ma position</Button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {(["run", "hike", "ride"] as ActivityType[]).map((t) => (
            <button
              key={t}
              onClick={() => pickType(t)}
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

        <div className={cn(chosen.length > 0 && "opacity-50")}>
          <div className="mb-3 flex items-baseline justify-between">
            <span className="text-sm font-medium">Distance</span>
            <span className="text-lg font-bold tabular-nums">{km} km</span>
          </div>
          <Slider
            value={[km]}
            min={range.min}
            max={range.max}
            step={range.step}
            disabled={chosen.length > 0}
            onValueChange={(v) => setKm(Array.isArray(v) ? v[0] : v)}
          />
          {chosen.length > 0 && (
            <p className="mt-2 text-xs text-muted-foreground">Avec des segments, la distance dépend des segments choisis.</p>
          )}
        </div>

        <div className="flex gap-2">
          <Button size="lg" className="flex-1" disabled={!start || busy} onClick={() => generate()}>
            {busy ? <Loader2 className="animate-spin" /> : <Sparkles />} Générer
          </Button>
          {result && !chosen.length && (
            <Button size="lg" variant="outline" disabled={busy} onClick={another}>
              <Shuffle /> Autre
            </Button>
          )}
        </div>

        {error && (
          <div className="flex gap-2 rounded-xl bg-destructive/10 p-3 text-sm text-destructive">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" /> {error}
          </div>
        )}

        {result && (
          <div className="space-y-3 rounded-2xl bg-muted/60 p-4">
            <div className="grid grid-cols-3 gap-3">
              <Stat label="Distance" value={fmtKm(result.distance, 1)} unit="km" />
              <Stat label="Dénivelé +" value={Math.round(result.gain)} unit="m" />
              <Stat label="Durée est." value={fmtDuration(estimateDuration(result.distance, result.gain), false)} />
            </div>
            <Button className="w-full" onClick={save}><Save /> Enregistrer l&apos;itinéraire</Button>
          </div>
        )}

        <section className="space-y-3 rounded-2xl border p-4">
          <div>
            <h2 className="font-semibold">Passer par des segments Strava</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Colle ton jeton d&apos;accès, affiché sur{" "}
              <a className="font-medium text-primary underline" href="https://www.strava.com/settings/api" target="_blank" rel="noreferrer">
                strava.com/settings/api
              </a>{" "}
              (« Your Access Token », valable 6 h). Il reste sur cet appareil.
            </p>
          </div>
          <div className="flex gap-2">
            <Input
              type="password"
              placeholder="Jeton d'accès Strava"
              value={token}
              onChange={(e) => setStravaToken(e.target.value)}
              autoComplete="off"
            />
            <Button variant="outline" disabled={!start || !token || searching} onClick={findSegments}>
              {searching && <Loader2 className="animate-spin" />} Chercher
            </Button>
          </div>
          {segments && segments.length > 0 && (
            <ul className="divide-y">
              {segments.map((s) => {
                const on = selected.includes(s.id);
                const cat = climbLabel(s.climbCategory);
                return (
                  <li key={s.id}>
                    <button
                      className="flex w-full items-center gap-3 py-2.5 text-left"
                      onClick={() => { setSelected(on ? selected.filter((id) => id !== s.id) : [...selected, s.id]); setResult(null); }}
                    >
                      <span className={cn("grid size-5 shrink-0 place-items-center rounded-md border-2", on ? "border-[#fc4c02] bg-[#fc4c02] text-white" : "border-muted-foreground/40")}>
                        {on && <Check className="size-3.5" strokeWidth={3} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{s.name}</span>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {fmtKm(s.distance, 1)} km · {s.avgGrade.toFixed(1).replace(".", ",")} %{cat ? ` · ${cat}` : ""}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {segments && (
            <p className="text-[11px] text-muted-foreground">Segments fournis par Strava.</p>
          )}
        </section>
      </div>
    </div>
  );
}
