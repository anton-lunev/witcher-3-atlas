import { foliage, plantGroups, readPlant as readModel } from "../../plants.mjs";
import { readResource } from "../../../extract/cr2w.ts";
import { relief } from "../skellige/ground.mjs";
import { scan, triangles } from "./structures.mjs";

const hedge = /\/pinus_mugo_common\.srt$/;
const ivy = /\/creeper\/(hedera_[^/]+)\.srt$/;
const herb = /\/grass_common\/[^/]+\.srt$/;

// The courtyard is a parterre: low pines outline the wedges of heather and yellow flowers.
export function plants(game, _, world) {
  const height = relief(game, world);
  const taken = new Set();
  return plantGroups(game, readResource, world, (path, x, y) => {
    if (hedge.test(path) || ivy.test(path)) return true;
    if (!herb.test(path)) return false;
    // The wood in the southeast is planted several clumps deep. The beds keep every plant.
    if (x < 100) return true;
    const key = Math.floor(x / 0.7) + 10000 * Math.floor(y / 0.7);
    if (taken.has(key) || !Number.isFinite(height(x, y))) return false;
    taken.add(key);
    return true;
  });
}

// A few clumps were left metres under the palace when its hill was raised.
export function buried(game, _, world) {
  const height = relief(game, world);
  return (path) => (herb.test(path) ? ({ m }) => height(m[9], m[10]) - m[11] > 0.6 : undefined);
}

export function readPlant(game, path, instances, find) {
  const shape = readModel(game, path, instances, find);
  const leaf = hedge.test(path) ? "pinus" : ivy.exec(path)?.[1];
  if (!leaf) return shape;
  const surface = find("/" + leaf + ".dds");
  for (const point of shape.points) point[5] = surface;
  if (leaf === "pinus") spreadCards(shape.points);
  return { ...shape, tier: 1 };
}

// SpeedTree turns the needle cards to the camera, so their four corners share one point in the file.
// Lay each one on the outside of the bush, at the 1.6 m per texture width of the game's own cards.
function spreadCards(points) {
  for (let i = 0; i + 3 < points.length; i++) {
    const card = points.slice(i, i + 4);
    if (card.some((p) => [0, 1, 2].some((c) => p[c] !== card[0][c]))) continue;
    const middle = (c) => card.reduce((n, p) => n + p[c], 0) / 4;
    const [u, v] = [middle(3), middle(4)];
    const turn = Math.atan2(card[0][1], card[0][0]);
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    for (const p of card) {
      const across = (p[3] - u) * 0.156,
        up = (v - p[4]) * 0.156;
      p[0] = Math.round(p[0] - across * sin - 0.7 * up * cos);
      p[1] = Math.round(p[1] + across * cos - 0.7 * up * sin);
      p[2] = Math.round(p[2] + 0.7 * up);
    }
    i += 3;
  }
}

// Building materials are lit brighter than tree crowns. Bring the hedges back to the trees' green.
export function material(path, pixels) {
  if (!path.endsWith("/pinus.dds")) return;
  for (let i = 0; i < pixels.length; i += 4)
    for (let c = 0; c < 3; c++) pixels[i + c] = Math.round(pixels[i + c] * [0.9, 0.82, 0.78][c]);
}

export const canopyFilter = () => (path) => !hedge.test(path);

const CELL = 0.5;
const key = (i, j) => i + 100000 * j;

// This world has no grass mask. Sow its grass material as meadow, clear of every floor, wall and bare patch.
export function groundCover({ game, region, materials, light, elevations, rgb }) {
  const built = new Set();
  triangles(region.folder, (name, ...corners) => {
    for (const [x, y] of corners) built.add(key(Math.round(x / CELL), Math.round(y / CELL)));
    scan(corners, CELL, (i, j) => built.add(key(i, j)));
  });
  const side = 1024,
    step = region.size / side;
  const shaded = new Set();
  for (const [path, x, y] of foliage(game, readResource, region.dir)) {
    if (!path.includes("/trees/") || hedge.test(path)) continue;
    const i = Math.floor((x - region.x) / step),
      j = side - 1 - Math.floor((y - region.y) / step);
    shaded.add(j * side + i);
  }
  const out = new Uint8Array(side * side);
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) {
      const at = j * side + i;
      out[at] = light[(j >> 1) * 512 + (i >> 1)];
      if ((materials[at] & 31) !== 1) continue;
      const p = (2047 - j * 2) * 2049 + 2 * i + 1;
      if (
        Math.hypot(
          elevations[p + 1] - elevations[p - 1],
          elevations[p + 2049] - elevations[p - 2049],
        ) > 2
      )
        continue;
      const x = region.x + (i + 0.5) * step,
        y = region.y + (side - j - 0.5) * step;
      // The app scatters blades up to a third of a cell beyond the edge.
      const reach = Math.ceil((step * 0.85) / CELL),
        u = Math.round(x / CELL),
        v = Math.round(y / CELL);
      let clear = true;
      if (Math.abs(x) < 120 && Math.abs(y) < 120)
        for (let b = -reach; clear && b <= reach; b++)
          for (let a = -reach; clear && a <= reach; a++) clear = !built.has(key(u + a, v + b));
      if (!clear) continue;
      out[at] |= (shaded.has(at) ? 6 : 2) << 4;
    }
  // Break up the flat plain in broad drifts, which survive in the distant mipmaps.
  for (let j = 0; j < 4096; j++)
    for (let i = 0; i < 4096; i++) {
      const type = out[(j >> 2) * side + (i >> 2)] >> 4;
      if (!type) continue;
      const drift =
        Math.sin(i * 0.021 + 1.7 * Math.sin(j * 0.013)) +
        Math.sin(j * 0.027 - i * 0.009 + Math.sin(i * 0.017)) +
        0.5 * Math.sin(i * 0.083 + j * 0.061);
      const k = 1 + 0.035 * drift - (type === 6 ? 0.1 : 0);
      const p = 3 * (j * 4096 + i);
      rgb[p] = Math.min(255, Math.round(rgb[p] * (k + 0.02 * drift)));
      rgb[p + 1] = Math.min(255, Math.round(rgb[p + 1] * k));
      rgb[p + 2] = Math.min(255, Math.round(rgb[p + 2] * k));
    }
  return out;
}

// Keep the colour of the beds in the ground when their plants drop out.
export function paint({ region, rgb, inventory }) {
  const tints = {
    heather_bush: [116, 82, 104],
    flowers_yellow_medium: [142, 134, 52],
    pinus_mugo_common: [48, 66, 34],
  };
  const side = 4096;
  for (const { name, instances } of inventory) {
    const tint = tints[name];
    if (!tint) continue;
    for (const [, x, y] of instances) {
      const p =
        3 *
        ((side - 1 - Math.floor(((y - region.y) / region.size) * side)) * side +
          Math.floor(((x - region.x) / region.size) * side));
      for (let c = 0; c < 3; c++) rgb[p + c] = Math.round(rgb[p + c] * 0.6 + tint[c] * 0.4);
    }
  }
}

// The atlas samples the ground every 1.8 m, so single bumps in it would pierce the thin paving.
export function levelPaving({ region, elevations }) {
  const step = region.size / 2048;
  triangles(region.folder, (name, ...corners) => {
    if (name !== "garden_floor") return;
    scan(corners, 0.25, (i, j, z) => {
      const u = Math.floor((i * 0.25 - region.x) / step),
        v = Math.floor((j * 0.25 - region.y) / step);
      for (const p of [0, 1, 2049, 2050]) {
        const at = v * 2049 + u + p;
        if (elevations[at] > z - 0.04 && elevations[at] < z + 0.6) elevations[at] = z - 0.04;
      }
    });
  });
}
