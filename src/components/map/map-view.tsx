"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { Map as MLMap } from "maplibre-gl";
import { basemapStyle, getBasemap } from "@/lib/basemaps";
import { useSettings } from "@/lib/settings";
import { cn } from "@/lib/utils";

type Props = {
  className?: string;
  /** fond de carte forcé ; sinon celui des réglages */
  basemap?: string;
  interactive?: boolean;
  initial?: { center: [number, number]; zoom: number };
  onReady?: (map: MLMap) => void;
  attributionCompact?: boolean;
};

export function MapView({ className, basemap, interactive = true, initial, onReady, attributionCompact = true }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const [settings] = useSettings();
  const bm = basemap ?? settings.basemap;
  const bmRef = useRef(bm);
  const ready = useEffectEvent((m: MLMap) => onReady?.(m));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let disposed = false;
    let map: MLMap | null = null;
    import("maplibre-gl")
      .then((ml) => {
        if (disposed || !el.current) return;
        ml.setWorkerUrl("/vendor/maplibre-gl-worker.mjs");
        map = new ml.Map({
          container: el.current,
          style: basemapStyle(bmRef.current),
          center: initial?.center ?? [6.87, 45.92],
          zoom: initial?.zoom ?? 9,
          interactive,
          attributionControl: { compact: attributionCompact },
          fadeDuration: 0,
          maxPitch: 60,
          dragRotate: interactive,
          touchPitch: false,
        });
        mapRef.current = map;
        map.once("load", () => !disposed && map && ready(map));
      })
      .catch(() => setFailed(true));
    return () => {
      disposed = true;
      map?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Changement de fond de carte sans perdre les couches ajoutées
  useEffect(() => {
    bmRef.current = bm;
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    const b = getBasemap(bm);
    const before = map.getStyle().layers.find((l) => l.id !== "bg" && l.id !== "base")?.id;
    if (map.getLayer("base")) map.removeLayer("base");
    if (map.getSource("base")) map.removeSource("base");
    map.addSource("base", { type: "raster", tiles: b.tiles, tileSize: 256, maxzoom: b.maxzoom, attribution: b.attribution });
    map.addLayer({ id: "base", type: "raster", source: "base" }, before);
  }, [bm]);

  return (
    <div className={cn("relative overflow-hidden bg-[#e8e4dc]", className)}>
      {/* style inline : le CSS MapLibre (hors @layer) impose position: relative */}
      <div ref={el} style={{ position: "absolute", inset: 0 }} />
      {failed && (
        <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-muted-foreground">
          Impossible d&apos;afficher la carte (WebGL indisponible).
        </div>
      )}
    </div>
  );
}
