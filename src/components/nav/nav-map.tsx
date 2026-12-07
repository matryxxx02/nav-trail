"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { Map as MLMap, Marker } from "maplibre-gl";
import { MapView } from "@/components/map/map-view";
import { BLUE, fitTo, setLine, setPoints, setTurns } from "@/components/map/layers";
import type { Track } from "@/lib/gpx";
import type { Fix, GuideState } from "@/lib/nav";
import type { RecPoint } from "@/lib/types";

type Props = {
  track: Track | null;
  fix: Fix | null;
  guide: GuideState | null;
  heading: number | null;
  recorded: RecPoint[][];
  follow: boolean;
  headingUp: boolean;
  /** espace occupé par le bandeau et le panneau, pour placer l'utilisateur au bon endroit */
  insets: { top: number; bottom: number };
  onUserPan: () => void;
  className?: string;
};

export function NavMap({ track, fix, guide, heading, recorded, follow, headingUp, insets, onUserPan, className }: Props) {
  const [map, setMap] = useState<MLMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const arrow = useRef<HTMLDivElement | null>(null);
  const onPan = useEffectEvent(() => onUserPan());
  const fitted = useRef(false);

  // Itinéraire + virages
  useEffect(() => {
    if (!map || !track) return;
    setLine(map, "route", track.pts.map((p) => [p.lon, p.lat]), { width: 7 });
    setLine(map, "done", [], { color: "#8e8e93", width: 7, casing: false });
    setTurns(map, track.turns);
    const last = track.pts[track.pts.length - 1];
    setPoints(map, "ends", [{ ...last, color: "#111" }, { ...track.pts[0], color: "#16a34a" }]);
    if (!fitted.current) {
      fitTo(map, track.pts, { top: insets.top + 20, bottom: insets.bottom + 20, left: 30, right: 30 });
      fitted.current = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, track]);

  // Désactive le suivi dès que l'utilisateur manipule la carte
  useEffect(() => {
    if (!map) return;
    const h = (e: { originalEvent?: Event }) => e.originalEvent && onPan();
    map.on("dragstart", h);
    map.on("rotatestart", h);
    map.on("zoomstart", h as never);
    return () => {
      map.off("dragstart", h);
      map.off("rotatestart", h);
      map.off("zoomstart", h as never);
    };
  }, [map]);

  // Trace enregistrée + portion faite + ligne de retour
  useEffect(() => {
    if (!map) return;
    setLine(map, "recorded", recorded.map((s) => s.map((p) => [p[1], p[0]] as [number, number])), { color: BLUE, width: 4, casing: false, opacity: 0.85 });
    if (track && guide) {
      const done = track.pts.filter((p) => p.d <= guide.along).map((p) => [p.lon, p.lat] as [number, number]);
      setLine(map, "done", done);
      setLine(
        map,
        "rejoin",
        guide.offRoute && fix ? [[fix.lon, fix.lat], [guide.nearest.lon, guide.nearest.lat]] : [],
        { color: "#dc2626", width: 3, casing: false, dash: [1.5, 1.5] }
      );
    }
  }, [map, recorded, track, guide, fix]);

  // Marqueur de position + caméra
  useEffect(() => {
    if (!map || !fix) return;
    let cancelled = false;
    (async () => {
      if (!marker.current) {
        const ml = await import("maplibre-gl");
        if (cancelled) return;
        const el = document.createElement("div");
        el.className = "nav-me";
        el.innerHTML = `<div class="nav-me-cone"></div><div class="nav-me-dot"></div>`;
        arrow.current = el.querySelector(".nav-me-cone");
        marker.current = new ml.Marker({ element: el, rotationAlignment: "map", pitchAlignment: "map" }).setLngLat([fix.lon, fix.lat]).addTo(map);
      }
      marker.current.setLngLat([fix.lon, fix.lat]);
      if (arrow.current) {
        arrow.current.style.opacity = heading == null ? "0" : "1";
        marker.current.setRotation(heading ?? 0);
      }
      if (follow) {
        map.easeTo({
          center: [fix.lon, fix.lat],
          zoom: Math.max(map.getZoom() < 14 ? 17 : map.getZoom(), 15),
          bearing: headingUp && heading != null ? heading : headingUp ? map.getBearing() : 0,
          pitch: headingUp ? 45 : 0,
          padding: { top: insets.top, bottom: insets.bottom + (headingUp ? 120 : 0), left: 0, right: 0 },
          duration: 900,
          easing: (t) => t,
        });
      }
    })();
    return () => { cancelled = true; };
  }, [map, fix, heading, follow, headingUp, insets.top, insets.bottom]);

  useEffect(() => () => { marker.current?.remove(); }, []);

  return <MapView className={className} onReady={setMap} />;
}
