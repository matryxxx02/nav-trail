// MapLibre v6 charge son worker à côté de son module : une fois bundlé ce chemin
// n'existe plus, on sert donc le worker depuis /public.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve("maplibre-gl/package.json"));
mkdirSync("public/vendor", { recursive: true });
copyFileSync(join(dist, "dist/maplibre-gl-worker.mjs"), "public/vendor/maplibre-gl-worker.mjs");
console.log("✓ maplibre worker copié dans public/vendor");
