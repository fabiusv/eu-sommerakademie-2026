// One-off build tool: bakes a land/ocean silhouette mask from Natural Earth data
// (via world-atlas + topojson-client + d3-geo) into a static equirectangular PNG.
// Runtime code never imports d3-geo/topojson/world-atlas — it just loads the resulting
// texture — so the browser bundle stays free of this script's dependencies.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { feature } from "topojson-client";
import { geoEquirectangular, geoPath } from "d3-geo";
import sharp from "sharp";
import land50m from "world-atlas/land-50m.json" with { type: "json" };

const WIDTH = 4096;
const HEIGHT = 2048;

const landGeo = feature(land50m, land50m.objects.land);

// scale = width / 2π is the standard equirectangular fit: it maps the full
// -180..180 / -90..90 lon/lat range onto exactly WIDTH x HEIGHT, matching the
// default UV layout of three.js's SphereGeometry.
const projection = geoEquirectangular()
  .scale(WIDTH / (2 * Math.PI))
  .translate([WIDTH / 2, HEIGHT / 2])
  .precision(0.1);

const d = geoPath(projection)(landGeo);

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}"><path d="${d}" fill="#ffffff" fill-rule="evenodd"/></svg>`;

const outDir = path.join(process.cwd(), "public/world");
mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, "land-mask.png");

const png = await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
const meta = await sharp(png).metadata();
if (meta.width !== WIDTH || meta.height !== HEIGHT) {
  throw new Error(`Rasterized at ${meta.width}x${meta.height}, expected ${WIDTH}x${HEIGHT}`);
}
writeFileSync(outFile, png);

console.log(`wrote ${outFile} (${meta.width}x${meta.height}, ${(png.length / 1024).toFixed(0)}kb)`);
