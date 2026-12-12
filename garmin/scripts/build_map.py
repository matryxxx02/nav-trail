#!/usr/bin/env python3
"""Carte vectorielle embarquée pour les montres Garmin sans cartes (Forerunner 255…).

Récupère dans OpenStreetMap (API Overpass) les sentiers, routes, cours d'eau, lacs,
forêts et remontées mécaniques autour d'un itinéraire, les simplifie et les écrit
dans le même repère plan que `Track.mc` (mètres depuis le premier point).

    python3 scripts/build_map.py resources/data/demo.json resources/data/demo_map.json [cache.json]

Le 3e argument garde la réponse d'Overpass pour régénérer sans retélécharger.

La Forerunner 255 coupe tout appel de plus de 120 000 instructions (chien de garde) :
la montre ne doit donc pas parcourir les points au chargement, et elle dessine la carte
en plusieurs étapes. D'où, pour chaque niveau de détail (« fine » pour 150 et 300 m, « coarse » pour
700 m) :

    f : [type, n, x1, y1, …, xn, yn, type, n, …] en mètres entiers, triés par type
        (ordre de dessin), lignes coupées en morceaux de 24 points au plus ;
    s : début de chaque élément dans f ;
    g : [taille de case, x0, y0, colonnes, lignes] d'une grille de 125 m ;
    c : pour chaque case, les éléments qui la touchent.

Le script vérifie aussi, le long de l'itinéraire, le nombre de points à dessiner par
image dans le pire cas : au-delà de BUDGET, la carte reste juste mais met plus de temps
à se redessiner.

Données © les contributeurs OpenStreetMap, licence ODbL.
"""
import json
import math
import os
import sys
import urllib.parse
import urllib.request

EARTH = 6371000.0
MARGIN = 700  # m autour de l'itinéraire
MAX_POLY = 60  # dc.fillPolygon est limité à 64 points
MAX_LINE = 24  # points par morceau de ligne : la grille trie plus finement
CELL = 125  # m
BUDGET = 1800  # points par image : 3 étapes de dessin de 50 ms (MAP_CHUNK dans MapData.mc)
SCREEN = 260  # px (Forerunner 255)
RADII = {"fine": [150, 300], "coarse": [700]}
SERVERS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]

# types, dans l'ordre de dessin (doit correspondre à MapData.mc)
FOREST, WATER, STREAM, RIVER, ROAD_MAJOR, ROAD_MINOR, TRACK, PATH, LIFT = range(9)
POLYGONS = {FOREST, WATER}


def classify(tags):
    h = tags.get("highway")
    if h in ("motorway", "trunk", "primary", "secondary", "motorway_link", "trunk_link", "primary_link", "secondary_link"):
        return ROAD_MAJOR
    if h in ("tertiary", "unclassified", "residential", "living_street", "service", "tertiary_link", "road"):
        return ROAD_MINOR
    if h == "track":
        return TRACK
    if h in ("path", "footway", "bridleway", "steps", "cycleway", "pedestrian", "via_ferrata"):
        return PATH
    w = tags.get("waterway")
    if w in ("river", "canal"):
        return RIVER
    if w in ("stream", "brook", "ditch", "drain"):
        return STREAM
    if tags.get("natural") == "water" or tags.get("landuse") == "reservoir":
        return WATER
    if tags.get("natural") == "wood" or tags.get("landuse") == "forest":
        return FOREST
    if tags.get("aerialway") in ("cable_car", "gondola", "chair_lift", "mixed_lift", "drag_lift", "t-bar", "platter"):
        return LIFT
    return None


def simplify(pts, tol):
    """Douglas-Peucker."""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = pts[a]
        bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        l2 = dx * dx + dy * dy
        best, idx = -1.0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            if l2 == 0:
                d = math.hypot(px - ax, py - ay)
            else:
                d = abs(dy * px - dx * py + bx * ay - by * ax) / math.sqrt(l2)
            if d > best:
                best, idx = d, i
        if best > tol:
            keep[idx] = True
            stack += [(a, idx), (idx, b)]
    return [p for p, k in zip(pts, keep) if k]


def clip_polygon(pts, x0, y0, x1, y1):
    """Sutherland-Hodgman sur le rectangle."""
    def clip(poly, inside, cut):
        out = []
        for i, cur in enumerate(poly):
            prev = poly[i - 1]
            if inside(cur):
                if not inside(prev):
                    out.append(cut(prev, cur))
                out.append(cur)
            elif inside(prev):
                out.append(cut(prev, cur))
        return out

    def at_x(x):
        return lambda p, q: (x, p[1] + (q[1] - p[1]) * (x - p[0]) / (q[0] - p[0]))

    def at_y(y):
        return lambda p, q: (p[0] + (q[0] - p[0]) * (y - p[1]) / (q[1] - p[1]), y)

    poly = pts
    for inside, cut in (
        (lambda p: p[0] >= x0, at_x(x0)),
        (lambda p: p[0] <= x1, at_x(x1)),
        (lambda p: p[1] >= y0, at_y(y0)),
        (lambda p: p[1] <= y1, at_y(y1)),
    ):
        if not poly:
            break
        poly = clip(poly, inside, cut)
    return poly


def clip_line(pts, x0, y0, x1, y1):
    """Garde les morceaux dont un point est dans le rectangle (un point de plus de chaque côté)."""
    inside = [x0 <= x <= x1 and y0 <= y <= y1 for x, y in pts]
    parts, cur = [], []
    for i, p in enumerate(pts):
        near = inside[i] or (i > 0 and inside[i - 1]) or (i + 1 < len(pts) and inside[i + 1])
        if near:
            cur.append(p)
        elif cur:
            parts.append(cur)
            cur = []
    if cur:
        parts.append(cur)
    return [p for p in parts if len(p) >= 2]


def main(route_path, out_path, cache=None):
    route = json.load(open(route_path))
    pts = route["pts"]
    lat0, lon0 = pts[0] / 1e6, pts[1] / 1e6
    ky = EARTH * math.pi / 180
    kx = ky * math.cos(lat0 * math.pi / 180)
    lats = [pts[i] / 1e6 for i in range(0, len(pts), 3)]
    lons = [pts[i + 1] / 1e6 for i in range(0, len(pts), 3)]
    xs = [(lo - lon0) * kx for lo in lons]
    ys = [(la - lat0) * ky for la in lats]
    x0, x1 = min(xs) - MARGIN, max(xs) + MARGIN
    y0, y1 = min(ys) - MARGIN, max(ys) + MARGIN
    s, n = lat0 + y0 / ky, lat0 + y1 / ky
    w, e = lon0 + x0 / kx, lon0 + x1 / kx

    bbox = f"{s:.6f},{w:.6f},{n:.6f},{e:.6f}"
    query = f"""[out:json][timeout:60];
(
  way["highway"]({bbox});
  way["waterway"]({bbox});
  way["natural"~"^(water|wood)$"]({bbox});
  way["landuse"~"^(forest|reservoir)$"]({bbox});
  way["aerialway"]({bbox});
);
out geom;"""
    data = None
    if cache and os.path.exists(cache):
        data = json.load(open(cache))
    for url in SERVERS if data is None else []:
        req = urllib.request.Request(
            url,
            data=urllib.parse.urlencode({"data": query}).encode(),
            headers={"User-Agent": "trail-nav-map-builder"},
        )
        try:
            data = json.load(urllib.request.urlopen(req, timeout=120))
            if cache:
                json.dump(data, open(cache, "w"))
            break
        except Exception as err:  # serveur saturé : on essaie le suivant
            print(f"{url} : {err}", file=sys.stderr)
    if data is None:
        sys.exit("Aucun serveur Overpass disponible, réessaie plus tard.")

    ways = []
    for el in data.get("elements", []):
        tags = el.get("tags", {})
        kind = classify(tags)
        geom = el.get("geometry")
        if kind is None or not geom:
            continue
        line = [((g["lon"] - lon0) * kx, (g["lat"] - lat0) * ky) for g in geom]
        ways.append((kind, tags, line))

    route = list(zip(xs, ys))
    out = {}
    for lod, line_tol, poly_tol in (("fine", 3.0, 4.0), ("coarse", 7.0, 12.0)):
        feats = build_lod(ways, lod, line_tol, poly_tol, (x0, y0, x1, y1))
        out[lod] = pack(feats, (x0, y0, x1, y1))
        report(lod, feats, out[lod], route)
    json.dump(out, open(out_path, "w"), separators=(",", ":"))
    print(f"→ {out_path} ({os.path.getsize(out_path) // 1024} Ko)")


def build_lod(ways, lod, line_tol, poly_tol, box):
    x0, y0, x1, y1 = box
    feats = []
    for kind, tags, line in ways:
        # vue large : sans allées, parkings, trottoirs ni pistes cyclables, illisibles
        # à cette échelle (les sentiers restent)
        if lod == "coarse" and tags.get("highway") in ("service", "footway", "pedestrian", "cycleway", "steps"):
            continue
        if kind in POLYGONS:
            if line[0] != line[-1]:
                continue  # multipolygones non gérés : on ignore les morceaux ouverts
            poly = clip_polygon(line[:-1], x0, y0, x1, y1)
            tol = poly_tol
            simple = simplify(poly + poly[:1], tol)[:-1]
            while len(simple) > MAX_POLY:
                tol *= 1.6
                simple = simplify(poly + poly[:1], tol)[:-1]
            if len(simple) >= 3:
                feats.append((kind, simple))
        else:
            for part in clip_line(line, x0, y0, x1, y1):
                simple = simplify(part, line_tol)
                if len(simple) < 2:
                    continue
                # morceaux de MAX_LINE points qui se rejoignent
                for a in range(0, len(simple) - 1, MAX_LINE - 1):
                    feats.append((kind, simple[a:a + MAX_LINE]))
    feats.sort(key=lambda f: f[0])
    return feats


def pack(feats, box):
    x0, y0, x1, y1 = box
    cols = int((x1 - x0) // CELL) + 1
    rows = int((y1 - y0) // CELL) + 1
    cells = [[] for _ in range(cols * rows)]
    flat, starts = [], []
    for e, (kind, p) in enumerate(feats):
        starts.append(len(flat))
        flat += [kind, len(p)]
        for x, y in p:
            flat += [round(x), round(y)]
        ax0 = int((min(x for x, _ in p) - x0) // CELL)
        ax1 = int((max(x for x, _ in p) - x0) // CELL)
        ay0 = int((min(y for _, y in p) - y0) // CELL)
        ay1 = int((max(y for _, y in p) - y0) // CELL)
        for cy in range(max(0, ay0), min(rows - 1, ay1) + 1):
            for cx in range(max(0, ax0), min(cols - 1, ax1) + 1):
                cells[cy * cols + cx].append(e)
    return {"f": flat, "s": starts, "g": [CELL, round(x0), round(y0), cols, rows], "c": cells}


def visible(pack_, px, py, reach):
    """Éléments que la montre dessine dans le carré de demi-côté `reach` centré sur
    (px, py) : même calcul que MapData.mc."""
    cell, gx0, gy0, cols, rows = pack_["g"]
    cx0, cx1 = max(0, int((px - reach - gx0) // cell)), min(cols - 1, int((px + reach - gx0) // cell))
    cy0, cy1 = max(0, int((py - reach - gy0) // cell)), min(rows - 1, int((py + reach - gy0) // cell))
    ids = set()
    for cy in range(cy0, cy1 + 1):
        for cx in range(cx0, cx1 + 1):
            ids.update(pack_["c"][cy * cols + cx])
    return ids


def report(lod, feats, pack_, route):
    pts = sum(len(p) for _, p in feats)
    worst = 0
    for r in RADII[lod]:
        # l'écran (rond, rayon SCREEN/2) est centré 18 % de l'écran devant la position
        k = SCREEN / 2 / r
        reach = SCREEN / 2 / k * 1.05
        ahead = SCREEN * 0.18 / k
        for i, (px, py) in enumerate(route):
            qx, qy = route[min(i + 1, len(route) - 1)]
            h = math.atan2(qx - px, qy - py) if (qx, qy) != (px, py) else 0
            cx, cy = px + math.sin(h) * ahead, py + math.cos(h) * ahead
            n = sum(len(feats[e][1]) for e in visible(pack_, cx, cy, reach))
            worst = max(worst, n)
    flag = "OK" if worst <= BUDGET else f"TROP (budget {BUDGET})"
    print(f"{lod} : {len(feats)} éléments, {pts} points ; pire image {worst} points → {flag}")


if __name__ == "__main__":
    main(*sys.argv[1:4])
