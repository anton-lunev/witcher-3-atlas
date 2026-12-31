import { readResource } from "../../../extract/cr2w.ts";
import { foliage } from "../../plants.mjs";

const SIDE = 1024;
// Each authored clump leaves its own colour in the ground, so a field stays visible from far away.
const KINDS = [
  { name: "poppy", test: /\/red_papaver\./, cover: 3, tint: [152, 84, 50], strength: 0.1 },
  { name: "daisy", test: /\/white_chamomilla\./, cover: 3, tint: [172, 174, 124], strength: 0.12 },
  { name: "mustard", test: /\/yellow_sinapis\./, cover: 2, tint: [180, 164, 62], strength: 0.22 },
  { name: "geranium", test: /\/blue_geranium\./, cover: 7, tint: [108, 102, 142], strength: 0.13 },
  { name: "oats", test: /\/cereal_avena\./, cover: 5, tint: [162, 145, 88], strength: 0.2 },
  { name: "dry", test: /\/grass_dry\//, cover: 5, tint: [156, 136, 88], strength: 0.2 },
  { name: "reeds", test: /\/grass_marsh\//, cover: 8, tint: [122, 116, 70], strength: 0.14 },
  { name: "fern", test: /\/grass_common\/(?:fern|heather)/, cover: 6 },
  { name: "vine", test: /\/vineyard\/|\/sunflower_/ },
  { name: "tree", test: /\/trees\/(?!.*(?:low|bush|creep|hedge|rhodo|rose|vine|branch|stump))/ },
];

/** Authored plants counted per ground cell, from the north-west. */
function census(game, region) {
  const counts = Object.fromEntries(KINDS.map((k) => [k.name, new Uint16Array(SIDE ** 2)]));
  const marks = [];
  const kinds = new Map();
  for (const [path, x, y, z] of foliage(game, readResource, region.dir)) {
    if (!kinds.has(path))
      kinds.set(
        path,
        KINDS.find((k) => k.test.test(path)),
      );
    const kind = kinds.get(path);
    const u = (x - region.x) / region.size,
      v = 1 - (y - region.y) / region.size;
    if (!kind || !(u >= 0 && v > 0 && u < 1 && v < 1)) continue;
    counts[kind.name][Math.floor(v * SIDE) * SIDE + Math.floor(u * SIDE)]++;
    if (kind.tint) marks.push([kind, u, v, z]);
  }
  return { counts, marks };
}

// Slices of bob.texarray, by the number the terrain stores.
const LAWN = new Set([1, 2, 14, 15, 17, 29]);
const SPARSE = new Set([5, 7, 9]);
const PAVED = new Set([21, 22, 23, 24]);

function habitat(id, at, counts) {
  if (id === 0 || id === 30 || PAVED.has(id)) return 0;
  if (counts.vine[at]) return 1;
  if (counts.reeds[at] > 1) return 8;
  let best;
  for (const kind of KINDS)
    if (kind.cover && counts[kind.name][at] > (best ? counts[best.name][at] : 1)) best = kind;
  if (best) return best.cover;
  if (id === 6 || id === 16) return counts.tree[at] ? 6 : 5;
  if (SPARSE.has(id)) return 1;
  if (!LAWN.has(id)) return 0;
  if (counts.tree[at]) return 6;
  return id === 14 ? 7 : id === 15 ? 3 : 2;
}

export function groundCover({ game, region, materials, light, elevations, rgb, roads }) {
  const { counts, marks } = census(game, region);
  const out = new Uint8Array(SIDE ** 2);
  for (let j = 0; j < SIDE; j++)
    for (let i = 0; i < SIDE; i++) {
      const at = j * SIDE + i;
      out[at] = light[(j >> 1) * 512 + (i >> 1)];
      const p = (2047 - j * 2) * 2049 + 2 * i + 1;
      const rise = Math.hypot(
        elevations[p + 1] - elevations[p - 1],
        elevations[p + 2049] - elevations[p - 2049],
      );
      // The samples lie 7.8 m apart. Steeper ground shows the rock of the second material.
      if (elevations[p] < 0.12 || rise > 5.4) continue;
      out[at] |= habitat(materials[at] & 31, at, counts) << 4;
    }
  sward(out, rgb, roads);
  flowers(marks, rgb, roads);
  return out;
}

// How far each habitat pulls the ground towards its sward. The blades take their hue from it, and
// brown soil under dry grass would turn them pink.
const WARMTH = [0, 0.14, 0.26, 0.24, 0.2, 0.68, 0.14, 0.24, 0.3];
const GREEN = [0.98, 1.12, 0.5];
const STRAW = [1.1, 1.06, 0.36];
function sward(cover, rgb, roads) {
  for (let j = 0; j < 4096; j++)
    for (let i = 0; i < 4096; i++) {
      const type = cover[(j >> 2) * SIDE + (i >> 2)] >> 4;
      if (!type || roads[(j >> 1) * 2048 + (i >> 1)]) continue;
      const p = 3 * (j * 4096 + i);
      const patch =
        Math.sin(i * 0.15 + j * 0.09 + Math.sin(j * 0.26)) +
        Math.sin(j * 0.23 - i * 0.05) +
        0.6 * Math.sin(i * 0.51 - j * 0.37);
      const mix = WARMTH[type],
        hue = type === 5 || type === 8 ? STRAW : GREEN;
      const v = rgb[p + 1] * (1 + 0.06 * patch) * mix;
      for (let c = 0; c < 3; c++)
        rgb[p + c] = Math.min(255, Math.round(rgb[p + c] * (1 - mix) + v * hue[c]));
    }
}

function flowers(marks, rgb, roads) {
  for (const [{ tint, strength }, u, v, z] of marks) {
    // A third of the clumps leave a dab. Colouring all of them turns a meadow into a flat sheet.
    if (z < 0.1 || (u * 7919e3 + v * 6271e3) % 3 >= 1) continue;
    const i = Math.floor(u * 4096),
      j = Math.floor(v * 4096);
    if (roads[(j >> 1) * 2048 + (i >> 1)]) continue;
    for (const [a, b, weight] of [
      [0, 0, 1],
      [1, 0, 0.25],
      [-1, 0, 0.25],
      [0, 1, 0.25],
      [0, -1, 0.25],
    ]) {
      if (i + a < 0 || j + b < 0 || i + a > 4095 || j + b > 4095) continue;
      const p = 3 * ((j + b) * 4096 + i + a);
      const mix = strength * weight;
      for (let c = 0; c < 3; c++) rgb[p + c] = Math.round(rgb[p + c] * (1 - mix) + tint[c] * mix);
    }
  }
}
