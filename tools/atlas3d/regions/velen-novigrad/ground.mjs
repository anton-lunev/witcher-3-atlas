import { readResource } from "../../../extract/cr2w.ts";
import { SIDE, bog, census } from "./ecology.mjs";

const PIXELS = 4096;
const GRASS = 1,
  MEADOW = 2,
  FLOWERS = 3,
  SOIL = 4,
  DRY = 5,
  WOOD = 6,
  HERBS = 7,
  MARSH = 8;

const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// A control word names a surface, the material showing through on slopes and the slope where it starts.
const STARTS = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.98];
export function slopes(game, { dir, count, res, size }, elevations, rgb) {
  const words = new Uint16Array(PIXELS ** 2);
  const extent = count * res;
  const from = Uint32Array.from({ length: PIXELS }, (_, i) => Math.floor((i * extent) / PIXELS));
  for (let ty = 0; ty < count; ty++)
    for (let tx = 0; tx < count; tx++) {
      const data = Buffer.from(
        game.read(dir + "terrain_tiles/tile_" + ty + "_x_" + tx + "_res" + res + ".w2ter.2.buffer"),
      );
      const end = (t) => Math.ceil(((t + 1) * PIXELS) / count);
      for (let j = Math.ceil((ty * PIXELS) / count); j < end(ty); j++)
        for (let i = Math.ceil((tx * PIXELS) / count); i < end(tx); i++)
          words[(PIXELS - 1 - j) * PIXELS + i] = data.readUInt16LE(
            2 * ((from[j] % res) * res + (from[i] % res)),
          );
    }
  const sums = Array.from({ length: 32 }, () => [0, 0, 0, 0]);
  for (let p = 0; p < words.length; p += 7) {
    const sum = sums[words[p] & 31];
    for (let c = 0; c < 3; c++) sum[c] += rgb[3 * p + c];
    sum[3]++;
  }
  const means = sums.map(([r, g, b, n]) => (n > 40 ? [r / n, g / n, b / n] : undefined));
  const grade = new Float32Array(2048 ** 2);
  const run = (2 * size) / 2048;
  for (let j = 0; j < 2048; j++)
    for (let i = 0; i < 2048; i++) {
      const p = (2047 - j) * 2049 + i;
      const west = elevations[p - (i ? 1 : 0)],
        south = elevations[p - (j < 2047 ? 2049 : 0)];
      grade[j * 2048 + i] =
        Math.hypot(elevations[p + 1] - west, elevations[p + 2049] - south) / run;
    }
  for (let j = 0; j < PIXELS; j++)
    for (let i = 0; i < PIXELS; i++) {
      const p = j * PIXELS + i,
        word = words[p];
      const top = means[word & 31],
        under = means[(word >> 5) & 31];
      if (!top || !under || top === under) continue;
      const start = STARTS[(word >> 10) & 7];
      const mix = 0.85 * smooth(start, start + 0.45, grade[(j >> 1) * 2048 + (i >> 1)]);
      if (mix < 0.01) continue;
      const light = rgb[3 * p + 1] / top[1];
      for (let c = 0; c < 3; c++)
        rgb[3 * p + c] = Math.min(
          255,
          Math.round(rgb[3 * p + c] * (1 - mix) + under[c] * light * mix),
        );
    }
}

// Yards and lanes keep short grass, so note where the walls stand.
let built;
export function paint({ region, inventory }) {
  built = new Uint8Array(SIDE ** 2);
  for (const { tier, instances, materials } of inventory) {
    if (tier === 2 || instances[0]?.[0] === "foliage") continue;
    if (!materials.some((path) => /roof|wall|plaster|brick|architecture/.test(path))) continue;
    for (const [, x, y] of instances) {
      const i = Math.floor(((x - region.x) / region.size) * SIDE),
        j = Math.floor(((y - region.y) / region.size) * SIDE);
      for (let v = Math.max(0, j - 1); v <= Math.min(SIDE - 1, j + 1); v++)
        for (let u = Math.max(0, i - 1); u <= Math.min(SIDE - 1, i + 1); u++)
          built[v * SIDE + u] = 1;
    }
  }
}

function allowed(game, region) {
  const mask = readResource(game, region.path.replace(/\.w2w$/, ".grassmask")).chunks[0];
  const side = mask.properties.maskRes,
    n = side / SIDE;
  if (!Number.isInteger(n) || mask.tail.length !== side ** 2 / 8)
    throw Error("Unexpected Velen grass mask");
  return (i, j) => {
    let set = 0;
    for (let v = 0; v < n; v++)
      for (let u = 0; u < n; u++) {
        const bit = (j * n + v) * side + i * n + u;
        set += (mask.tail[bit >> 3] >> (bit & 7)) & 1;
      }
    return set / n ** 2;
  };
}

// Authored plants name the habitat. Between them the game sows grass on two materials only.
export function groundCover({ game, region, materials, light, elevations, rgb, roads }) {
  const plants = census(game, region);
  const swamp = bog(game, region);
  const mask = allowed(game, region);
  const out = new Uint8Array(SIDE ** 2);
  const tints = { gold: 0, marsh: 0, green: 0, litter: 0 };
  for (const k in tints) tints[k] = new Float32Array(SIDE ** 2);
  const step = region.size / SIDE;
  for (let row = 0; row < SIDE; row++)
    for (let i = 0; i < SIDE; i++) {
      const at = row * SIDE + i,
        j = SIDE - 1 - row,
        cell = j * SIDE + i;
      out[at] = light[(row >> 1) * 512 + (i >> 1)];
      const p = (j * 2 + 1) * 2049 + 2 * i + 1;
      const z = elevations[p];
      const slope =
        Math.hypot(
          elevations[p + 1] - elevations[p - 1],
          elevations[p + 2049] - elevations[p - 2049],
        ) / step;
      const x = region.x + (i + 0.5) * step,
        y = region.y + (j + 0.5) * step;
      const id = materials[at] & 31;
      const n = (kind) => plants[kind][cell];
      const wet = swamp(x, y) && z < 1.6;
      if (z < -0.6 || slope > 0.75) continue;
      const patch =
        Math.sin(x * 0.021 + Math.sin(y * 0.017)) + Math.sin(y * 0.027 - x * 0.009 + 1.7);
      const sown = mask(i, j) >= 0.5;
      const town = built?.[cell];
      let type = 0;
      if (n("reeds") >= 2 || (wet && (n("reeds") || n("dry") > 1 || id === 1 || id === 3)))
        type = MARSH;
      else if (z < 0.05) continue;
      else if (n("crops")) type = SOIL;
      else if (n("dry") >= 6 && n("dry") > n("grass")) type = DRY;
      else if (n("wood") >= 3 && 3 * n("wood") >= n("grass")) type = WOOD;
      else if (n("flowers") >= 3) type = FLOWERS;
      else if (n("herbs") >= 3) type = HERBS;
      else if (n("grass") >= 3) type = n("grass") >= 25 ? MEADOW : GRASS;
      else if (sown && id === 1)
        type =
          n("trees") || patch < -0.75
            ? GRASS
            : patch > 1.35
              ? HERBS
              : patch > 0.7
                ? FLOWERS
                : MEADOW;
      else if (sown && id === 3) type = patch > 0.35 ? DRY : GRASS;
      else if (sown && id >= 11 && id <= 13) type = WOOD;
      if (town && (type === MEADOW || type === FLOWERS || type === HERBS)) type = GRASS;
      out[at] |= type << 4;
      if (type === MARSH) tints.marsh[at] = wet ? 0.62 : 0.34;
      else if (wet) tints.marsh[at] = 0.42;
      if (type === DRY) tints.gold[at] = 0.1 + 0.5 * Math.min(1, n("wheat") / 60);
      if (type === MEADOW || type === FLOWERS || type === HERBS) tints.green[at] = 0.2;
      if (type === WOOD) tints.litter[at] = 0.25;
    }
  const colours = [
    [tints.gold, [1.36, 1.14, 0.74]],
    [tints.marsh, [0.74, 0.68, 0.46]],
    [tints.green, [0.86, 1.13, 0.5]],
    [tints.litter, [1.04, 0.83, 0.52]],
  ];
  // Carry the plants into the ground colour for distances where the models and blades are gone.
  for (let v = 2; v < PIXELS - 2; v++) {
    const b = (v + 0.5) / 4 - 0.5,
      j = Math.floor(b),
      t = b - j;
    if (j < 0 || j >= SIDE - 1) continue;
    for (let u = 2; u < PIXELS - 2; u++) {
      if (roads[(v >> 1) * 2048 + (u >> 1)]) continue;
      const a = (u + 0.5) / 4 - 0.5,
        i = Math.floor(a),
        s = a - i;
      if (i < 0 || i >= SIDE - 1) continue;
      const at = j * SIDE + i,
        p = 3 * (v * PIXELS + u);
      for (const [grid, tint] of colours) {
        const w =
          (1 - t) * ((1 - s) * grid[at] + s * grid[at + 1]) +
          t * ((1 - s) * grid[at + SIDE] + s * grid[at + SIDE + 1]);
        if (w < 0.004) continue;
        const g = rgb[p + 1] * (1 + 0.07 * Math.sin(u * 0.41 + v * 0.23 + Math.sin(v * 0.31)));
        for (let c = 0; c < 3; c++)
          rgb[p + c] = Math.min(255, Math.round(rgb[p + c] * (1 - w) + g * tint[c] * w));
      }
    }
  }
  return out;
}
