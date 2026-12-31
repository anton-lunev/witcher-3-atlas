import { writeFileSync } from "node:fs";
import { skelligeAir } from "./skellige/air.mjs";
import { skelligeCover } from "./skellige/cover.mjs";
import { bounds, relief } from "./skellige/ground.mjs";
import { waterGrid } from "./skellige/water.mjs";

export { caveShell } from "./entrances.mjs";

// Leave room for the exposed cliff and cave sets without the furniture and cellars.
export const geometryMiB = 48;
export const water = { grid: true };

const landmark =
  /\/kaer_trolde\/castle\/|udalryk|lighthouse|hindarsfjall_main|ice_giant_ship|lugos/;
export const priority = (path) => (landmark.test(path) ? 2e7 : 0);

export const exclude = (path) =>
  // Furniture sets baked per house, visible only from inside.
  /\/decoration_sets\/houses\/.*_ns_/.test(path) ||
  // Shadow casters without a surface of their own.
  /shadow_?mesh|_shadow\.w2mesh$|\/box_black\.w2mesh$/.test(path) ||
  // Clutter below the size this view resolves.
  /\/(?:candles|coal|books|food|mushrooms|lootable_herbs|dishes|decals)\//.test(path);

let ground, box;
export function prepare({ game, region }) {
  ground = relief(game, region);
  box = bounds(game);
}

// Metres by which an object's bounds rise above the terrain and the seabed's visible depth.
function rise({ path, m }) {
  const b = box(path);
  if (!b) return Infinity;
  let best = -Infinity;
  for (const u of [0, 0.5, 1])
    for (const v of [0, 0.5, 1])
      for (const w of [0, 1]) {
        const p = [
          b.Min.X + (b.Max.X - b.Min.X) * u,
          b.Min.Y + (b.Max.Y - b.Min.Y) * v,
          b.Min.Z + (b.Max.Z - b.Min.Z) * w,
        ];
        const [x, y, z] = [0, 1, 2].map(
          (k) => m[9 + k] + p[0] * m[k] + p[1] * m[3 + k] + p[2] * m[6 + k],
        );
        best = Math.max(best, Math.min(z - ground(x, y), z + 6));
      }
  return best;
}

const indoors = /(?:^|[/_-])(?:int|interiors?|inside)(?:[/_.-]|$)/;
const shell = /roof|(?:^|_)door(?!_deco)|collapsed|^broken_|^kaertro_inn_/;
export const drop = (o) => (indoors.test(o.file) && !shell.test(o.name)) || rise(o) < -1;

// The cliffs reuse the cave rock set, which the shared name filter takes for caves.
export const keep = (o) =>
  /\/terrain_surroundings\/.*\/(?:cave_(?:wall|ceiling|terrain|ground|top)_|rock_little_round_bigest)[^/]*\.w2mesh$/.test(
    o.path,
  ) &&
  !/water|_lights/.test(o.name) &&
  rise(o) > 1;

export function refine({ game, region, elevations }) {
  const levels = waterGrid(game, region, elevations);
  writeFileSync(region.folder + "water.f32", Buffer.from(levels.buffer));
}

// Share of snow per atmosphere cell, from the terrain read by groundCover, which runs first.
let drifts;
export function groundCover(source) {
  const { cover, snow } = skelligeCover(source);
  drifts = new Float32Array(256 ** 2);
  for (let p = 0; p < snow.length; p++)
    drifts[(p >> 12) * 256 + ((p & 1023) >> 2)] += snow[p] / 256;
  return cover;
}
export const atmosphere = (source) => skelligeAir(source, drifts);

// The unbound links share the padlock's iron texture.
export const surface = (path) =>
  path.endsWith("/hjalmar_cage_padlock_chain.w2mesh")
    ? "environment/textures_tileable/metal/raw_iron_metal_plate.xbm"
    : undefined;
