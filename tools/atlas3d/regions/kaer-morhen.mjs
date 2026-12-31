import { writeFileSync } from "node:fs";
import { readResource } from "../../extract/cr2w.ts";
export { caveShell } from "./entrances.mjs";
export { plants, groundCover, canopyFilter } from "./kaer-morhen/flora.mjs";
export { atmosphere } from "./kaer-morhen/air.mjs";
export { readPlant } from "../plants.mjs";

let game, world;
const tiles = new Map();
const boxes = new Map();

export function prepare(context) {
  ({ game, world } = context);
}
function ground(x, y) {
  const { dir, count, res, low, high } = world;
  const at = (v, min) =>
    Math.max(0, Math.min(count * res - 1, Math.floor(((v - min) / world.size) * count * res)));
  const i = at(x, world.x),
    j = at(y, world.y);
  const key = Math.floor(j / res) + "_x_" + Math.floor(i / res);
  if (!tiles.has(key))
    tiles.set(
      key,
      Buffer.from(game.read(dir + "terrain_tiles/tile_" + key + "_res" + res + ".w2ter.1.buffer")),
    );
  return (
    low + ((high - low) * tiles.get(key).readUInt16LE(2 * ((j % res) * res + (i % res)))) / 65535
  );
}
function span(path, m) {
  if (!boxes.has(path)) boxes.set(path, readResource(game, path).chunks[0].properties.boundingBox);
  const { Min, Max } = boxes.get(path);
  return [0, 1, 2].map((k) => {
    const ends = ["X", "Y", "Z"].map((axis, j) => [
      m[3 * j + k] * Min[axis],
      m[3 * j + k] * Max[axis],
    ]);
    return [Math.min, Math.max].map((pick) => ends.reduce((v, e) => v + pick(...e), m[9 + k]));
  });
}

// The lowest ground around it decides, so a piece in a cliff face stays.
const above = (top, xs, ys) =>
  top > 1 + Math.min(...xs.flatMap((x) => ys.map((y) => ground(x, y))));
const around = (v) => [v - 4, v, v + 4];
const steps = ([a, b]) => Array.from({ length: 9 }, (_, i) => a + ((b - a) * i) / 8);
function exposed(path, m) {
  const [x, y, [, top]] = span(path, m);
  if (above(top, around(m[9]), around(m[10]))) return true;
  // The castle walls share one pivot in the high courtyard, so look at the ground under the mesh.
  // Cave pieces run deep into the hillside. Their footprint would let buried ones through.
  return !/\/cave_[^/]*$/.test(path) && above(top, steps(x), steps(y));
}
const ROOMS = /\/castle_interior\/|\/castle\/furniture|\/lights_interior|\/tower_stairs\./;

// Overrides the shared placement filter: true keeps an object, false drops it.
export function placed({ path, name, m, file }) {
  // The cave set also forms open cliffs and ledges here. What the ground covers is never seen.
  if (name.startsWith("cave_") && name !== "cave_entrance_distance_block" && !/_proxy$/.test(name))
    return exposed(path, m);
  // Its name reads like a room volume. These are the barbican's outer windows.
  if (/^km_barbican_interior_windows/.test(name)) return true;
  // Furniture under the castle's roofs, and what lies in the caves and mines.
  if (ROOMS.test(file) && !path.includes("/architecture/")) return false;
  if (path.endsWith(".w2mesh") && !exposed(path, m)) return false;
  return undefined;
}

export const exclude = (path) =>
  // A black hull around Triss's tower room. It has no surface of its own.
  path.endsWith("_walls_blackbox.w2mesh") ||
  // A web drawn opaque is a black lump, and the game does not flag the holes in this water plant.
  /\/(?:cobweb_[^/]*|hornwort)\.w2mesh$/.test(path);

export const water = { grid: true };
const DRY = -100000;

// The lake, the river and the two upper pools are separate polygons at their own elevations.
export function refine({ game, region, elevations, rgb }) {
  // The shared brightness clips snow to flat white. This brings back its tone and slight blue.
  for (let i = 0; i < rgb.length; i += 3) {
    const snow = Math.min(1, Math.max(0, (Math.min(rgb[i], rgb[i + 1], rgb[i + 2]) - 170) / 40));
    if (snow) for (let k = 0; k < 3; k++) rgb[i + k] *= 1 - snow * [0.22, 0.19, 0.14][k];
  }
  const { dir, folder, x: x0, y: y0, size } = region;
  const pools = readResource(game, dir + "local_water_shapes.w2l")
    .chunks.filter((c) => c.className === "CWaterComponent")
    .map((c) => c.properties.worldPoints);
  if (!pools.length) throw Error("Missing water polygons");
  const inside = (points, x, y) => {
    let odd = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const a = points[i],
        b = points[j];
      if (a.Y > y !== b.Y > y && x < ((b.X - a.X) * (y - a.Y)) / (b.Y - a.Y) + a.X) odd = !odd;
    }
    return odd;
  };
  const surface = (points, x, y) => {
    let sum = 0,
      weight = 0;
    for (const p of points) {
      const w = 1 / (1 + (p.X - x) ** 2 + (p.Y - y) ** 2);
      sum += w * p.Z;
      weight += w;
    }
    return sum / weight;
  };
  const levels = new Float32Array(513 * 513).fill(DRY);
  for (let j = 0; j <= 512; j++)
    for (let i = 0; i <= 512; i++) {
      const x = x0 + (i * size) / 512,
        y = y0 + (j * size) / 512;
      for (const points of pools)
        if (inside(points, x, y))
          levels[j * 513 + i] = Math.max(levels[j * 513 + i], surface(points, x, y));
    }
  // One more point into the banks closes the cells along a shore. The ground hides it there.
  const known = levels.slice();
  for (let j = 1; j < 512; j++)
    for (let i = 1; i < 512; i++) {
      const at = j * 513 + i;
      if (known[at] !== DRY) continue;
      // At a dam the higher pool may stand above this bank. Still close the lower shore.
      const bank = elevations[(j * 2049 + i) * 4];
      for (const step of [-514, -513, -512, -1, 1, 512, 513, 514]) {
        const z = known[at + step];
        if (z < bank) levels[at] = Math.max(levels[at], z);
      }
    }
  writeFileSync(folder + "water.f32", levels);
}
