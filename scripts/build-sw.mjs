// Génère out/sw.js : le service worker reçoit la liste exacte des fichiers
// exportés pour pré-cacher toute l'app (fonctionnement 100 % hors ligne).
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, relative, sep } from "node:path";

const OUT = "out";
// Les .mjs MapLibre de _next/static/media sont émis par Turbopack mais jamais
// chargés : le worker est servi depuis /vendor (voir copy-maplibre-worker.mjs).
const SKIP = [/\.map$/, /^sw\.js$/, /^demo\.gpx$/, /^404/, /^_next\/static\/media\/maplibre-gl.*\.mjs$/];

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const files = walk(OUT)
  .map((p) => relative(OUT, p).split(sep).join("/"))
  .filter((f) => !SKIP.some((r) => r.test(f)));

const hash = createHash("sha256");
for (const f of files) hash.update(f).update(readFileSync(join(OUT, f)));
const version = hash.digest("hex").slice(0, 10);

// index.html -> URL "propre" ("/routes/index.html" -> "/routes/")
const urls = files.map((f) => "/" + f.replace(/(^|\/)index\.html$/, "$1"));
urls.push("/demo.gpx");

const tpl = readFileSync("scripts/sw.template.js", "utf8");
writeFileSync(
  join(OUT, "sw.js"),
  tpl.replace("__VERSION__", version).replace("__PRECACHE__", JSON.stringify(urls))
);
console.log(`✓ sw.js généré (${urls.length} fichiers, version ${version})`);
