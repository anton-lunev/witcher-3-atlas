import { existsSync, readFileSync } from "node:fs";
import { occurs } from "../../habitats.mjs";
import { readResource } from "../../../extract/cr2w.ts";

const SIDE = 1024;
const TURF = 1,
  MEADOW = 2,
  BLOOM = 3,
  DRY = 5,
  HEATH = 6,
  HERBS = 7;
// Terrain materials with a grass brush in the clip map, and the two snow sheets.
const GRASS = 1,
  ROCKY = 5,
  PARCHED = 8;
const snowy = (id) => id === 13 || id === 14;

// A cover cell is 7 m wide, wider than a lane, so 16 samples vote on it. Rows start at the north.
function survey(game, { dir, path, count, res }) {
  const mask = readResource(game, path.replace(/\.w2w$/, ".grassmask")).chunks[0];
  const n = mask.properties.maskRes;
  if (n !== SIDE * 4 || mask.tail.length * 8 !== n * n) throw Error("Unexpected grass mask");
  const step = (count * res) / n;
  const cells = SIDE / count;
  const grass = new Uint8Array(SIDE ** 2),
    snow = new Uint8Array(SIDE ** 2);
  for (let ty = 0; ty < count; ty++)
    for (let tx = 0; tx < count; tx++) {
      const file = dir + "terrain_tiles/tile_" + ty + "_x_" + tx + "_res" + res + ".w2ter.2.buffer";
      const data = Buffer.from(game.read(file));
      for (let j = 0; j < cells; j++)
        for (let i = 0; i < cells; i++) {
          const votes = { [GRASS]: 0, [ROCKY]: 0, [PARCHED]: 0 };
          const at = (SIDE - 1 - ty * cells - j) * SIDE + tx * cells + i;
          for (let k = 0; k < 16; k++) {
            const u = i * 4 + (k & 3),
              v = j * 4 + (k >> 2);
            const id =
              data.readUInt16LE(
                2 * (Math.floor((v + 0.5) * step) * res + Math.floor((u + 0.5) * step)),
              ) & 31;
            if (snowy(id)) snow[at]++;
            const bit = (ty * cells * 4 + v) * n + tx * cells * 4 + u;
            if (id in votes && mask.tail[bit >> 3] & (1 << (bit & 7))) votes[id]++;
          }
          if (votes[GRASS] + votes[ROCKY] + votes[PARCHED] < 9) continue;
          grass[at] = [GRASS, ROCKY, PARCHED].reduce((a, b) => (votes[b] > votes[a] ? b : a));
        }
    }
  return { grass, snow };
}

// The mask runs through settlements. Keep the trodden ground beside houses clear.
function yards({ folder, x, y, size }) {
  const taken = new Uint8Array(SIDE ** 2);
  if (!existsSync(folder + "inventory.json")) return taken;
  const step = size / SIDE,
    reach = 5.5;
  for (const { name, tier, instances } of JSON.parse(
    readFileSync(folder + "inventory.json", "utf8"),
  )) {
    if (tier !== 0 || !/roof|house|hut|_inn|barn|shed|tent|room|floor|platform/.test(name))
      continue;
    for (const [, px, py] of instances)
      for (const dx of [-reach, 0, reach])
        for (const dy of [-reach, 0, reach]) {
          const i = Math.floor((px + dx - x) / step),
            j = SIDE - 1 - Math.floor((py + dy - y) / step);
          if (i >= 0 && j >= 0 && i < SIDE && j < SIDE) taken[j * SIDE + i] = 1;
        }
  }
  return taken;
}

// Salt wind keeps the shore short, meadows fill the valleys, heath and dry grass climb to the snow.
function habitat({ id, here, z, patch }) {
  if (id === PARCHED) return here("dry_high") || here("skelig") ? DRY : 0;
  if (id === ROCKY) {
    if (here("shrub_blue_low") && z > 5) return patch > 0.75 && z < 85 ? HERBS : HEATH;
    return here("common_low_cluster") ? TURF : 0;
  }
  if (!["low_thick", "common_low_cluster", "grass4"].some(here)) return 0;
  if (z < 5 + 2 * patch) return TURF;
  if (z > 78 + 9 * patch) return patch > 0.2 ? DRY : TURF;
  if (patch > 0.95 && here("weed_red_high") && here("crownbeard")) return BLOOM;
  return here("grass4") && patch > -0.7 ? MEADOW : TURF;
}

export function skelligeCover({ game, region, light, elevations, rgb }) {
  const cells = readResource(game, region.path).chunks.find(
    (c) => c.className === "CGrassOccurrenceMap",
  ).properties.cellMasks;
  const species = new Map(cells.map((c) => [c.srtFileName.replace(".srt", ""), c]));
  const { grass, snow } = survey(game, region);
  const taken = yards(region);
  const step = region.size / SIDE;
  const out = new Uint8Array(SIDE ** 2);
  const sward = new Float32Array(SIDE ** 2),
    straw = new Float32Array(SIDE ** 2);
  for (let j = 0; j < SIDE; j++)
    for (let i = 0; i < SIDE; i++) {
      const at = j * SIDE + i;
      out[at] = light[(j >> 1) * 512 + (i >> 1)];
      if (!grass[at] || snow[at] > 1 || taken[at]) continue;
      const p = (2047 - j * 2) * 2049 + 2 * i + 1;
      const z = elevations[p];
      const slope =
        Math.hypot(
          elevations[p + 1] - elevations[p - 1],
          elevations[p + 2049] - elevations[p - 2049],
        ) / step;
      if (z < 0.9 || slope > 0.75) continue;
      const x = region.x + (i + 0.5) * step,
        y = region.y + (SIDE - 0.5 - j) * step;
      const patch =
        Math.sin(x * 0.031 + 1.7 * Math.sin(y * 0.019)) + 0.6 * Math.sin(y * 0.047 - x * 0.013);
      const type = habitat({
        id: grass[at],
        here: (name) => occurs(species.get(name), x, y),
        z,
        patch,
      });
      out[at] |= type << 4;
      sward[at] = [0, 0.08, 0.15, 0.15, 0, 0, 0.05, 0.09][type];
      if (type === DRY) straw[at] = 1;
    }
  tint(rgb, sward, straw, snow);
  return { cover: out, snow };
}

// Interpolate a cover grid at a ground pixel, or the 7 m cells show as squares.
function blend(field, i, j) {
  const u = (i - 1.5) / 4,
    v = (j - 1.5) / 4;
  const a = Math.floor(u),
    b = Math.floor(v),
    s = u - a,
    t = v - b,
    k = b * SIDE + a;
  return (
    (1 - t) * ((1 - s) * field[k] + s * field[k + 1]) +
    t * ((1 - s) * field[k + SIDE] + s * field[k + SIDE + 1])
  );
}

// Carry the sward into the distant ground. Blades take their hue from it, so grey turns dry grass pink.
// Bright olive beside snow reads as lime, also in the mipmaps, so frost greys the turf at the edge.
function tint(rgb, sward, straw, snow) {
  const frost = new Float32Array(SIDE ** 2);
  for (let j = 1; j < SIDE - 1; j++)
    for (let i = 1; i < SIDE - 1; i++) {
      if (!snow[j * SIDE + i]) continue;
      for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) frost[(j + v) * SIDE + i + u] = 1;
    }
  for (let j = 2; j < 4094; j++)
    for (let i = 2; i < 4094; i++) {
      const green = blend(sward, i, j),
        dry = blend(straw, i, j),
        cold = blend(frost, i, j);
      if (!green && !dry && !cold) continue;
      const p = 3 * (j * 4096 + i);
      let [r, g, b] = [rgb[p], rgb[p + 1], rgb[p + 2]];
      if (Math.min(r, g, b) < 185) {
        r = r * (1 - green) + g * 0.86 * green;
        b = (b * (1 - green) + g * 0.52 * green) * (1 - 0.2 * dry);
        g *= 1 + 0.1 * green;
      }
      const melt = cold * Math.min(1, Math.max(0.55, (Math.min(r, b) - 85) / 30));
      r += (g - r) * melt;
      b += (g - b) * melt;
      rgb[p] = Math.round(r);
      rgb[p + 1] = Math.min(255, Math.round(g));
      rgb[p + 2] = Math.round(b);
    }
}
