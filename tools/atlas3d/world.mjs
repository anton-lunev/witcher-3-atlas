import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { readResource } from "../extract/cr2w.ts";

export function world(game, id, source, output) {
  const atlas = JSON.parse(readFileSync(resolve(source, "atlas.json"), "utf8"));
  const region = atlas.regions.find((r) => r.id === id);
  if (!region || !/^[-a-z0-9]+$/.test(id)) throw Error("Unknown atlas region " + id);
  const path = region.worlds.find((p) => p.endsWith(".w2w") && !p.includes("_winter/"));
  if (!path) throw Error("Missing world for " + id);
  const dir = path.slice(0, path.lastIndexOf("/") + 1);
  const w = readResource(game, path).chunks.find((c) => c.className === "CClipMap")?.properties;
  if (!w) throw Error("Missing clip map " + path);
  const {
    terrainCorner: { X: x, Y: y },
    terrainSize: size,
    lowestElevation: low,
    highestElevation: high,
    numTilesPerEdge: count,
    tileRes: res,
  } = w;
  if (!(size > 0 && low < high && res > 0 && count > 0 && Number.isFinite(x + y)))
    throw Error("Invalid clip map " + path);
  const folder = resolve(output, id) + sep;
  mkdirSync(folder, { recursive: true });
  return { id, path, folder, dir, w, x, y, size, low, high, count, res };
}

export function options(game) {
  const [
    ,
    ,
    ,
    id,
    source = existsSync("reference/atlas3d/source/atlas.json")
      ? "reference/atlas3d/source"
      : "reference/white-orchard/source",
    output = "reference/atlas3d",
  ] = process.argv;
  return world(game, id, source, output);
}
export async function settings(id) {
  if (!/^[-a-z0-9]+$/.test(id)) throw Error("Invalid atlas ID");
  const url = new URL("./regions/" + id + ".mjs", import.meta.url);
  if (!existsSync(url)) return {};
  return import(url.href);
}
