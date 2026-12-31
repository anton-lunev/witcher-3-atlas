import { readResource } from "../../../extract/cr2w.ts";
import { occurs } from "../../habitats.mjs";
import { foliage } from "../../plants.mjs";
import { wet } from "./plants.mjs";

const SIDE = 1024;
// Paths, shingle, rock and the mud around the wrecks. The game places almost no grass on them.
const bare = new Set([0, 4, 12, 19, 20, 24, 25, 26, 27]);
// The terrain's brushes grow grass on material 1 and fallen straw on 8 and 28. Material 29 is seabed.
const TURF = 1;
const straw = new Set([8, 28]);
const SEABED = 29;

// A few empty cells speckle the open turf, so a point also counts when cells on both sides have the grass.
function grows(c, x, y) {
  const d = c.cellSize;
  return (
    occurs(c, x, y) ||
    (occurs(c, x - d, y) && occurs(c, x + d, y)) ||
    (occurs(c, x, y - d) && occurs(c, x, y + d))
  );
}

// Count the authored plants around each cell of the cover grid, which starts at the north.
function densities(game, region, kinds) {
  const grids = kinds.map(() => new Uint8Array(SIDE ** 2));
  for (const [path, x, y] of foliage(game, readResource, region.dir)) {
    const k = kinds.findIndex(({ name }) => name.test(path));
    if (k < 0) continue;
    const { reach } = kinds[k];
    const u = Math.floor(((x - region.x) * SIDE) / region.size),
      v = SIDE - 1 - Math.floor(((y - region.y) * SIDE) / region.size);
    for (let j = Math.max(0, v - reach); j <= Math.min(SIDE - 1, v + reach); j++)
      for (let i = Math.max(0, u - reach); i <= Math.min(SIDE - 1, u + reach); i++) {
        const at = j * SIDE + i;
        if ((i - u) ** 2 + (j - v) ** 2 <= reach ** 2 + 1 && grids[k][at] < 255) grids[k][at]++;
      }
  }
  return grids;
}

export function groundCover({ game, region, materials, light, elevations, rgb, roads }) {
  const cells = readResource(game, region.path).chunks.find(
    (c) => c.className === "CGrassOccurrenceMap",
  ).properties.cellMasks;
  const grass = cells.find((c) => c.srtFileName === "low_thick.srt");
  const stalks = cells.find((c) => c.srtFileName === "marsh_dry_lying.srt");
  if (!grass || !stalks) throw Error("Missing Isle of Mists grass species");
  const [reeds, dry, herbs, flowers, low] = densities(game, region, [
    { name: wet, reach: 2 },
    { name: /\/dry_(?:high|thin)\.srt$/, reach: 2 },
    { name: /\/artemisia\.srt$/, reach: 1 },
    { name: /\/low_flowering\.srt$/, reach: 3 },
    { name: /\/common_low\.srt$/, reach: 1 },
  ]);
  const out = new Uint8Array(SIDE ** 2);
  for (let j = 0; j < SIDE; j++)
    for (let i = 0; i < SIDE; i++) {
      const at = j * SIDE + i;
      out[at] = light[(j >> 1) * 512 + (i >> 1)];
      const p = (2047 - j * 2) * 2049 + 2 * i + 1;
      const z = elevations[p];
      if (
        z < 0.12 ||
        Math.hypot(
          elevations[p + 1] - elevations[p - 1],
          elevations[p + 2049] - elevations[p - 2049],
        ) > 1.35
      )
        continue;
      const id = materials[at] & 31;
      let type = 0;
      if (reeds[at] && z < 4) type = 8;
      else if (!bare.has(id) && id !== SEABED) {
        const x = region.x + ((i + 0.5) * region.size) / SIDE,
          y = region.y + ((SIDE - 0.5 - j) * region.size) / SIDE;
        if (dry[at] >= 5 || (straw.has(id) && occurs(stalks, x, y))) type = 5;
        else if (herbs[at] >= 3) type = 6;
        else if (id === TURF && grows(grass, x, y)) type = flowers[at] ? 3 : 2;
        else if (low[at] >= 2) type = 1;
      }
      out[at] |= type << 4;
    }
  tint(rgb, out, materials, roads);
  return out;
}

// Average colour of the sward per habitat, for the distances where the blades are not drawn.
const sward = {
  1: [98, 106, 58],
  2: [92, 108, 52],
  3: [96, 110, 54],
  5: [132, 118, 72],
  6: [82, 94, 54],
  8: [104, 98, 62],
};

function tint(rgb, cover, materials, roads) {
  for (let j = 0; j < 4096; j++)
    for (let i = 0; i < 4096; i++) {
      const at = (j >> 2) * SIDE + (i >> 2);
      const colour = sward[cover[at] >> 4];
      const seabed = !colour && (materials[at] & 31) === SEABED;
      if ((!colour && !seabed) || roads[(j >> 1) * 2048 + (i >> 1)]) continue;
      const p = 3 * (j * 4096 + i);
      const patch =
        Math.sin(i * 0.15 + j * 0.09 + Math.sin(j * 0.26)) +
        Math.sin(j * 0.23 - i * 0.05) +
        0.6 * Math.sin(i * 0.51 - j * 0.37);
      if (seabed) {
        // The weed on the raised seabed is far paler than the turf beside it. Keep its hue.
        for (let c = 0; c < 3; c++) rgb[p + c] = Math.round(rgb[p + c] * (0.7 + 0.03 * patch));
        continue;
      }
      const mix = 0.34 + 0.06 * patch;
      for (let c = 0; c < 3; c++)
        rgb[p + c] = Math.round(rgb[p + c] * (1 - mix) + colour[c] * (1 + 0.05 * patch) * mix);
    }
}
