import { readFileSync } from "node:fs";
import { occurs } from "../../habitats.mjs";
import { readResource } from "../../../extract/cr2w.ts";
import { foliage, plantGroups } from "../../plants.mjs";
import { relief } from "../skellige/ground.mjs";

const LAKE = 42.7;
// The highest hand-placed grass in the valley grows at 329 m.
const TREE_LINE = 335;

const wet = /\/(?:cattail(?:_fresh|_dry)?|water_[^/]+|marsh_[^/]+)\.srt$/;
const deadwood = /\/dry_tree_[^/]+\.srt$/;
const rock = /\/debris\/rocks\//;
// Metres between kept clumps. Stands in the game hold several overlapping copies.
const spacing = [
  [/\/rock_big_set_[abc]\.srt$/, 4],
  [/\/rock_small_a\.srt$/, 9],
  [/\/(?:cattail(?:_fresh)?|water_furry(?:_bend)?|marsh_(?!dry_low)[^/]+)\.srt$/, 2.6],
  [/\/(?:water_dry_dead|marsh_dry_low)\.srt$/, 4],
  [/\/(?:fern|fern_low|fern_dry|heather_bush|nettle_dark|shrub_[^/]+)\.srt$/, 4],
  [/\/(?:artemisia|dry_high|flowers_white_high)\.srt$/, 4.5],
];

export function plants(game, _, world) {
  const height = relief(game, world);
  const taken = spacing.map(() => new Set());
  const groups = plantGroups(game, readResource, world, (path, x, y) => {
    if (deadwood.test(path)) return true;
    const kind = spacing.findIndex(([pattern]) => pattern.test(path));
    if (kind < 0) return false;
    const step = spacing[kind][1];
    const key = Math.floor((x - world.x) / step) + 8192 * Math.floor((y - world.y) / step);
    if (taken[kind].has(key)) return false;
    taken[kind].add(key);
    return true;
  });
  // The drawn ground is coarser than the game's. Stand each plant on the triangle under it.
  const step = world.size / 2048;
  const corner = (i, j) => {
    const unit = i % 4 || j % 4 ? 100 : 10;
    return Math.round(height(world.x + i * step, world.y + j * step) * unit) / unit;
  };
  for (const [path, items] of Object.entries(groups)) {
    const kept = items.filter(({ m }) => {
      // Skips what stands on walls, ledges and cave floors.
      if (Math.abs(height(m[9], m[10]) - m[11]) > 0.6) return false;
      if (m[11] < LAKE - (wet.test(path) || deadwood.test(path) ? 1.2 : 0)) return false;
      const x = (m[9] - world.x) / step,
        y = (m[10] - world.y) / step;
      const i = Math.floor(x),
        j = Math.floor(y),
        a = x - i,
        b = y - j;
      const z =
        (1 - Math.max(a, b)) * corner(i, j) +
        Math.min(a, b) * corner(i + 1, j + 1) +
        Math.abs(a - b) * (a > b ? corner(i + 1, j) : corner(i, j + 1));
      if (Math.abs(z - m[11]) > 2.5) return false;
      if (!deadwood.test(path) && !rock.test(path)) {
        const turn = (Math.round((Math.atan2(m[1], m[0]) * 16) / Math.PI) * Math.PI) / 16;
        const s = Math.max(0.25, Math.round(m[8] * 8) / 8);
        m[0] = m[4] = s * Math.cos(turn);
        m[1] = s * Math.sin(turn);
        m[3] = -m[1];
        m[8] = s;
      }
      m[11] = z - 0.03;
      return true;
    });
    if (kept.length) groups[path] = kept;
    else delete groups[path];
  }
  return groups;
}

export const canopyFilter = () => (path) => !deadwood.test(path);

const FLOWERS = 3,
  DRY = 5,
  WOODLAND = 6,
  SHRUBS = 7,
  MARSH = 8;
const habitats = [
  [/\/(?:common_[^/]+|low_thick|flowers_yellow_medium)\.srt$/, 1],
  [/\/(?:flowers_white_[^/]+|flowers_anemone|low_flowering)\.srt$/, FLOWERS],
  [/\/(?:dry_high|dry_thin|leaves_brown|shrub_withered_low)\.srt$/, DRY],
  [/\/(?:fern[^/]*|nettle_[^/]+|shrub_forest_low|low_thick_b[^/]*)\.srt$/, WOODLAND],
  [/\/(?:heather_bush|shrub_blue_low|artemisia)\.srt$/, SHRUBS],
  [wet, MARSH],
];

// Which of the generated species the game records around a point.
function generated(game, region) {
  const { cellMasks } = readResource(game, region.path).chunks.find(
    (c) => c.className === "CGrassOccurrenceMap",
  ).properties;
  const cells = new Map(cellMasks.map((c) => [c.srtFileName, c]));
  const grows = (name, x, y) => occurs(cells.get(name), x, y);
  const brushes = region.w.grassBrushes.map((ref) =>
    ref?.import
      ? readResource(game, ref.import).imports.map(({ path }) => path.split("/").at(-1))
      : [],
  );
  return (material, x, y) => {
    const found = (brushes[material - 1] ?? []).filter((name) => grows(name, x, y));
    if (!found.length) return 0;
    if (found.includes("dry_high.srt") || found.includes("dry_thin.srt")) return DRY;
    if (found.includes("blue_geranium.srt")) return SHRUBS;
    if (found.includes("weed_red_high.srt")) return FLOWERS;
    return found.includes("grass4.srt") ? 2 : 1;
  };
}

// The hand-placed plants decide what grows. Elsewhere the terrain material's brush does.
export function groundCover({ game, region, materials, light, elevations, rgb, roads }) {
  const brush = generated(game, region);
  const side = 1024,
    cell = region.size / side;
  const at = (x, y) => {
    const i = Math.floor((x - region.x) / cell),
      j = side - 1 - Math.floor((y - region.y) / cell);
    return i < 0 || j < 0 || i >= side || j >= side ? -1 : j * side + i;
  };
  const counts = new Uint16Array(side * side * 9);
  const trees = new Uint8Array(side * side);
  for (const [path, x, y] of foliage(game, readResource, region.dir)) {
    const p = at(x, y);
    if (p < 0) continue;
    if (path.includes("/trees/")) trees[p] = 1;
    const type = habitats.find(([pattern]) => pattern.test(path))?.[1];
    if (type) counts[p * 9 + type]++;
  }
  // Under and beside walls only plants that were placed there grow.
  const built = new Uint8Array(side * side);
  for (const { materials, instances } of JSON.parse(
    readFileSync(region.folder + "inventory.json", "utf8"),
  )) {
    if (!materials.some((path) => path.includes("/architecture/"))) continue;
    for (const [, x, y] of instances)
      for (const dx of [-cell, 0, cell])
        for (const dy of [-cell, 0, cell]) {
          const p = at(x + dx, y + dy);
          if (p >= 0) built[p] = 1;
        }
  }

  const out = new Uint8Array(side * side);
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) {
      const p = j * side + i;
      out[p] = light[(j >> 1) * 512 + (i >> 1)];
      if (!i || !j || i === side - 1 || j === side - 1) continue;
      const q = (2047 - j * 2) * 2049 + 2 * i + 1;
      const slope =
        Math.hypot(
          elevations[q + 1] - elevations[q - 1],
          elevations[q + 2049] - elevations[q - 2049],
        ) / cell;
      let r = 0,
        b = 0;
      for (const v of [1, 2])
        for (const u of [1, 2]) {
          const s = 3 * ((j * 4 + v) * 4096 + i * 4 + u);
          r += rgb[s] / 4;
          b += rgb[s + 2] / 4;
        }
      // Snow is the only ground here that is as blue as it is red.
      if (slope > 0.75 || b > r * 0.97) continue;
      let type = 0,
        total = 0,
        most = 0;
      for (let k = 1; k < 9; k++) {
        const n = counts[p * 9 + k];
        total += n;
        if (n > most) {
          most = n;
          type = k;
        }
      }
      if (total < 2) {
        type = 0;
        const z = elevations[q];
        if (built[p] || slope > 0.6 || z < LAKE || z > TREE_LINE) continue;
        type = brush(
          materials[p] & 31,
          region.x + (i + 0.5) * cell,
          region.y + (side - j - 0.5) * cell,
        );
        if (type > 1 && trees[p]) type = WOODLAND;
      }
      out[p] |= type << 4;
    }

  // Carry the sward into the distant colour, so it stays when the blades drop out.
  const tints = {
    1: [0.93, 1.1, 0.62, 0.14],
    2: [0.9, 1.14, 0.52, 0.24],
    [FLOWERS]: [1, 1.13, 0.68, 0.24],
    [DRY]: [0.89, 1.01, 0.48, 0.38],
    [WOODLAND]: [0.8, 0.98, 0.5, 0.26],
    [SHRUBS]: [0.98, 1.02, 0.74, 0.24],
    [MARSH]: [0.92, 1, 0.5, 0.36],
  };
  for (let j = 1; j < 4095; j++)
    for (let i = 1; i < 4095; i++) {
      const q = (j >> 2) * side + (i >> 2);
      const type = out[q] >> 4;
      if (!type || roads[(j >> 1) * 2048 + (i >> 1)]) continue;
      const p = 3 * (j * 4096 + i);
      const patch =
        Math.sin(i * 0.31 + j * 0.17 + Math.sin(j * 0.43)) +
        Math.sin(j * 0.47 - i * 0.11) +
        0.6 * Math.sin(i * 0.83 - j * 0.59);
      const tint = tints[type];
      // Blades take the colour of the ground, and grey-brown soil would turn dry grass pink.
      const bare =
        type === DRY || type === MARSH
          ? Math.min(0.5, 4 * Math.max(0, rgb[p] / Math.max(1, rgb[p + 1]) - 0.97))
          : 0;
      const a = Math.min(0.9, tint[3] * (1 + 0.22 * patch) + bare) * (built[q] ? 0.5 : 1);
      const v = rgb[p + 1] * (1 + 0.05 * patch);
      for (let c = 0; c < 3; c++)
        rgb[p + c] = Math.min(255, Math.round(rgb[p + c] * (1 - a) + v * tint[c] * a));
    }
  return out;
}
