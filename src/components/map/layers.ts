import type { GeoJSONSource, LngLatBoundsLike, Map as MLMap } from "maplibre-gl";
import { boundsOf } from "@/lib/geo";
import type { Turn } from "@/lib/gpx";

/** Couleur de la trace : magenta, ressort sur la forêt et les fonds IGN ; le vert est réservé à l'interface. */
export const TRACK = "#e6007e";
export const BLUE = "#1a73e8";

type Coords = [number, number][];

const line = (coords: Coords): GeoJSON.Feature<GeoJSON.LineString> => ({
  type: "Feature",
  properties: {},
  geometry: { type: "LineString", coordinates: coords },
});

/** Ajoute ou met à jour une ligne (avec liseré blanc pour la lisibilité). */
export function setLine(
  map: MLMap,
  id: string,
  coords: Coords | Coords[],
  opts: { color?: string; width?: number; casing?: boolean; dash?: number[]; opacity?: number } = {}
) {
  const multi = Array.isArray(coords[0]?.[0]);
  const data: GeoJSON.FeatureCollection = {
    type: "FeatureCollection",
    features: (multi ? (coords as Coords[]) : [coords as Coords]).filter((c) => c.length > 1).map(line),
  };
  const src = map.getSource(id) as GeoJSONSource | undefined;
  if (src) return src.setData(data);
  map.addSource(id, { type: "geojson", data });
  const w = opts.width ?? 5;
  if (opts.casing !== false)
    map.addLayer({
      id: `${id}-casing`,
      type: "line",
      source: id,
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#fff", "line-width": w + 3, "line-opacity": opts.opacity ?? 1 },
    });
  map.addLayer({
    id,
    type: "line",
    source: id,
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": opts.color ?? TRACK,
      "line-width": w,
      "line-opacity": opts.opacity ?? 1,
      ...(opts.dash ? { "line-dasharray": opts.dash } : {}),
    },
  });
}

export function setPoints(
  map: MLMap,
  id: string,
  points: { lon: number; lat: number; color?: string; label?: string }[],
  radius = 7
) {
  const data: GeoJSON.FeatureCollection = {
    type: "FeatureCollection",
    features: points.map((p) => ({
      type: "Feature",
      properties: { color: p.color ?? TRACK, label: p.label ?? "" },
      geometry: { type: "Point", coordinates: [p.lon, p.lat] },
    })),
  };
  const src = map.getSource(id) as GeoJSONSource | undefined;
  if (src) return src.setData(data);
  map.addSource(id, { type: "geojson", data });
  map.addLayer({
    id,
    type: "circle",
    source: id,
    paint: {
      "circle-radius": radius,
      "circle-color": ["get", "color"],
      "circle-stroke-color": "#fff",
      "circle-stroke-width": 2.5,
    },
  });
}

export function turnPoints(turns: Turn[]) {
  return turns
    .filter((t) => t.maneuver !== "arrive")
    .map((t) => ({ lat: t.lat, lon: t.lon, color: "#fff" }));
}

export function setTurns(map: MLMap, turns: Turn[]) {
  setPoints(map, "turns", turnPoints(turns), 4);
  map.setPaintProperty("turns", "circle-stroke-color", TRACK);
  map.setPaintProperty("turns", "circle-stroke-width", 2);
  map.setLayerZoomRange("turns", 13, 24);
}

export function fitTo(map: MLMap, pts: { lat: number; lon: number }[], padding: number | { top: number; bottom: number; left: number; right: number } = 40, animate = false) {
  if (!pts.length) return;
  map.fitBounds(boundsOf(pts) as LngLatBoundsLike, { padding, animate, maxZoom: 16 });
}
