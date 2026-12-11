// MapLibre finds its web worker next to its own module file. Bundlers move that
// file, so we serve the worker from /public and point MapLibre at it with setWorkerUrl.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const pkgDir = dirname(require.resolve("maplibre-gl/package.json"));
mkdirSync("public", { recursive: true });
copyFileSync(join(pkgDir, "dist", "maplibre-gl-worker.mjs"), join("public", "maplibre-gl-worker.mjs"));
console.log("Copied maplibre-gl-worker.mjs to public/");
