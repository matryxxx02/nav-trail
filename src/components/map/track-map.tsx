"use client";

import { useEffect, useEffectEvent, useState } from "react";
import type { Map as MLMap } from "maplibre-gl";
import { MapView } from "./map-view";
import { fitTo, setLine, setPoints, setTurns } from "./layers";
import type { Turn } from "@/lib/gpx";

type P = { lat: number; lon: number };

/** Carte statique d'une trace (itinéraire ou activité) avec marqueur de survol. */
export function TrackMap({
  segments,
  turns,
  highlight,
  className,
  padding,
}: {
  segments: P[][];
  turns?: Turn[];
  highlight?: P | null;
  className?: string;
  padding?: number | { top: number; bottom: number; left: number; right: number };
}) {
  const [map, setMap] = useState<MLMap | null>(null);
  const fit = useEffectEvent((m: MLMap, pts: P[]) => fitTo(m, pts, padding ?? 48));

  useEffect(() => {
    if (!map) return;
    const coords = segments.map((s) => s.map((p) => [p.lon, p.lat] as [number, number]));
    setLine(map, "track", coords, { width: 5 });
    if (turns) setTurns(map, turns);
    const all = segments.flat();
    if (all.length) {
      const last = segments.at(-1)!.at(-1)!;
      setPoints(map, "ends", [
        { ...last, color: "#111" },
        { ...all[0], color: "#16a34a" },
      ]);
      fit(map, all);
    }
  }, [map, segments, turns]);

  useEffect(() => {
    if (!map) return;
    setPoints(map, "hover", highlight ? [{ ...highlight, color: "#1a73e8" }] : [], 7);
  }, [map, highlight]);

  return <MapView className={className} onReady={setMap} />;
}
