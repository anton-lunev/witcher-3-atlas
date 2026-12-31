export { caveShell } from "./entrances.mjs";
export { groundCover } from "./white-orchard/grass.mjs";
import { areas, dead, groundPlants } from "./white-orchard/marsh.mjs";
export const keep = ({ file, name }) => file === "swamps/roots.w2l" && name === "cave_roots_long_a";
export { canopyFilter, atmosphere } from "./white-orchard/marsh.mjs";
import { relief } from "./skellige/ground.mjs";
import { plantGroups, readPlant as readModel } from "../plants.mjs";

// Bake several layers of the original seed heads into one cutout for the whole field.
export function readPlant(game, path, instances, find) {
  const shape = readModel(game, path, instances, find);
  if (shape.name !== "dry_high") return shape;
  const texture = shape.points[0][5] + "~stalks";
  const points = [],
    indices = [];
  for (let k = 0; k < 14; k++) {
    const angle = k * 2.4;
    const radius = 42 * Math.sqrt(k / 14);
    const x = radius * Math.cos(angle),
      y = radius * Math.sin(angle);
    const h = 78 + ((k * 17) % 21) - k * 1.5;
    const i = points.length;
    const dx = Math.cos(k * 1.8),
      dy = Math.sin(k * 1.8);
    for (const [w, z, u, v] of [
      [-13, -8, 4, 1019],
      [13, -8, 1019, 1019],
      [-28, h - 6, 4, 2],
      [28, h, 1019, 2],
    ]) {
      const lean = z > 0 ? 1.28 : 1;
      points.push([
        Math.round(x * lean + w * dx),
        Math.round(y * lean + w * dy),
        Math.round(z),
        u,
        v,
        texture,
        true,
      ]);
    }
    indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
  }
  return { ...shape, points, indices };
}

export function material(path, pixels, side, height) {
  if (!path.endsWith("~stalks")) return;
  if (side !== height || side % 4 !== 0) throw Error("Unexpected grass atlas dimensions");
  // Dry seed heads occupy the first column of the second row of grass_common.dds.
  const out = Buffer.alloc(pixels.length);
  const patch = side / 4;
  for (let n = 0; n < 4; n++) {
    const x0 = ((n * 0.61803398875) % 1) * 0.58 - 0.29;
    const h = 0.96 - 0.19 * (n / 4) + 0.04 * Math.sin(5 * n);
    const lean = 0.09 * Math.sin(3.7 * n);
    for (let j = 0; j < side; j++) {
      const y = (1 - j / side) / h;
      if (y > 1) continue;
      const centre = (x0 * (0.82 + 0.24 * y) + 0.5 + lean * y) * side;
      for (
        let i = Math.max(0, Math.floor(centre - 0.26 * side));
        i < Math.min(side, centre + 0.26 * side);
        i++
      ) {
        const x = (i - centre) / (0.52 * side) + 0.5;
        const u = Math.floor((n % 2 ? x : 1 - x) * patch);
        if (u < 0 || u >= patch) continue;
        const p = 4 * ((patch + Math.floor((1 - y) * patch)) * side + u);
        const a = (pixels[p + 3] / 255) * Math.min(1, Math.min(i, side - 1 - i) / (side * 0.18));
        if (!a) continue;
        const q = 4 * (j * side + i),
          base = (out[q + 3] / 255) * (1 - a);
        const light = (0.52 + 0.5 * y) * (0.93 + 0.14 * Math.sin(n * 2.4));
        for (let c = 0; c < 3; c++)
          out[q + c] = Math.min(
            255,
            Math.round(
              (pixels[p + c] * light * [1.17, 1.07, 0.85][c] * a + out[q + c] * base) / (a + base),
            ),
          );
        out[q + 3] = Math.round(255 * (a + base));
      }
    }
  }
  for (let i = 3; i < out.length; i += 4) out[i] = Math.min(255, Math.round(out[i] * 1.28));
  pixels.set(out);
}

// White Orchard paints the beds and the lighter strips between furrows with two control words.
function fields(game, { count, res, dir }, visit) {
  for (let ty = 0; ty < count; ty++)
    for (let tx = 0; tx < count; tx++) {
      const data = Buffer.from(
        game.read(dir + "terrain_tiles/tile_" + ty + "_x_" + tx + "_res" + res + ".w2ter.2.buffer"),
      );
      for (let p = 0; p < res * res; p++) {
        const id = data.readUInt16LE(p * 2);
        if (id === 0x222c || id === 0x258b)
          visit(tx * res + (p % res), ty * res + Math.floor(p / res), id === 0x258b);
      }
    }
}

const herb =
  /\/(?:dry_high|dry_thin|weed_dry_high|flowers_yellow_medium|flowers_white_high|flowers_white_little|flowers_anemone|artemisia|common_low_cluster|low_thick_b_cluster|rock_big_set_a)\.srt$/;
const crop = /\/(?:potato[^/]*|sunflower_cluster[^/]*|cereal_avena)\.srt$/;
export function plants(game, readResource, world) {
  const { low } = areas(game, world);
  const near = new Set();
  const borders = new Set();
  const cells = (world.res * world.count) / 32;
  fields(game, world, (i, j) => {
    const key = Math.floor(i / 32) + Math.floor(j / 32) * cells;
    near.add(key);
    const cell = Math.floor(i / 4) + 1024 * Math.floor(j / 4);
    for (const offset of [0, -1, 1, -1024, 1024]) borders.add(cell + offset);
  });
  const edges = new Set();
  for (const key of near)
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) edges.add(key + i + j * cells);
  const occupied = new Set();
  const height = relief(game, world);
  const stems = new Set();
  const verge = new Set();
  const groups = plantGroups(game, readResource, world, (path, x, y, scale) => {
    if ((dead.test(path) || groundPlants.test(path)) && low(x, y)) return true;
    if (crop.test(path)) return true;
    const extra = /\/(grass4|green_med|nettle_dark)\.srt$/.test(path);
    if (!herb.test(path) && !extra) return false;
    const u = (x - world.x) / world.size,
      v = (y - world.y) / world.size;
    // Tall grass crosses the edge of the cultivated plots. Keep it on its own finer grid.
    if (path.endsWith("/dry_high.srt") && scale >= 1.3) {
      const key = Math.floor(u * 2816) + Math.floor(v * 2816) * 2816;
      if (stems.has(key)) return false;
      stems.add(key);
      return true;
    }
    if (borders.has(Math.floor(u * 1024) + 1024 * Math.floor(v * 1024))) {
      const cell = Math.floor(u * 3072) + 3072 * Math.floor(v * 3072);
      if (verge.has(cell)) return false;
      verge.add(cell);
      return true;
    }
    if (extra) return false;
    if (!edges.has(Math.floor(u * cells) + Math.floor(v * cells) * cells)) return false;
    // Thin dense clumps before packing transforms. Keep each surviving clump’s authored location.
    const key = Math.floor(u * 1536) + Math.floor(v * 1536) * 1536;
    if (occupied.has(key)) return false;
    occupied.add(key);
    return true;
  });
  // Reuse the margin meshes and atlas for related plants, including oats whose original UVs are empty.
  const aliases = {
    grass4: "common_low_cluster",
    green_med: "low_thick_b_cluster",
    nettle_dark: "artemisia",
    cereal_avena: "dry_high",
  };
  for (const [source, items] of Object.entries(groups)) {
    const name = aliases[items[0].name];
    if (!name) continue;
    const path = "environment/vegetation/grass/grass_common/" + name + ".srt";
    for (const item of items) (groups[path] ??= []).push({ ...item, name, path });
    delete groups[source];
  }
  // Use the same diagonal and rounded corners as the atlas's refined ground.
  const step = world.size / 2048;
  function corner(i, j) {
    const unit = i % 4 || j % 4 ? 100 : 10;
    return Math.round(height(world.x + i * step, world.y + j * step) * unit) / unit;
  }
  for (const [path, items] of Object.entries(groups)) {
    groups[path] = items.filter(({ m }) => {
      const x = (Math.round(m[9] * 100) / 100 - world.x) / step,
        y = (Math.round(m[10] * 100) / 100 - world.y) / step;
      const i = Math.floor(x),
        j = Math.floor(y),
        a = x - i,
        b = y - j;
      const z =
        (1 - Math.max(a, b)) * corner(i, j) +
        Math.min(a, b) * corner(i + 1, j + 1) +
        Math.abs(a - b) * (a > b ? corner(i + 1, j) : corner(i, j + 1));
      const wet = (dead.test(path) || groundPlants.test(path)) && low(m[9], m[10]);
      if (wet ? Math.abs(z - m[11]) > 1.2 : z < 0.04 || Math.abs(z - m[11]) > 0.45) return false;
      if (!crop.test(path) && !dead.test(path)) {
        const turn = (Math.round((Math.atan2(m[1], m[0]) * 16) / Math.PI) * Math.PI) / 16;
        const s = Math.round(m[8] * 8) / 8;
        m[0] = m[4] = s * Math.cos(turn);
        m[1] = s * Math.sin(turn);
        m[3] = -m[1];
        m[8] = s;
      }
      m[11] = (wet ? Math.min(m[11], z) : z) - 0.025;
      return true;
    });
    if (!groups[path].length) delete groups[path];
  }
  return groups;
}

export function paint({ game, region, rgb, inventory }) {
  const side = region.res * region.count;
  if (side !== 4096) throw Error("Unexpected field resolution");
  // Infer the direction of tilling once per connected bed. A material sample is not a plant.
  const plots = new Map();
  fields(game, region, (x, y, strip) => plots.set((side - 1 - y) * side + x, strip));
  const seen = new Set();
  for (const first of plots.keys()) {
    if (seen.has(first)) continue;
    const cells = [first];
    seen.add(first);
    let east = 0,
      north = 0;
    for (const p of cells) {
      if (plots.get(p)) {
        if (plots.get(p + 1)) east++;
        if (plots.get(p + side)) north++;
      }
      for (const n of [p + 1, p - 1, p + side, p - side]) {
        if (plots.has(n) && !seen.has(n)) {
          cells.push(n);
          seen.add(n);
        }
      }
    }
    if (cells.length < 80) continue;
    const furrows = Math.max(east, north) > 2 * Math.min(east, north) + 12;
    for (const p of cells) {
      const i = p % side,
        j = Math.floor(p / side);
      const along = east > north ? i : j,
        across = east > north ? j : i;
      const ridge =
        across +
        0.38 * Math.sin(along * 0.12 + first) +
        0.16 * Math.sin(along * 0.23 + across * 0.07);
      const variation = 0.07 * Math.sin(i * 0.25 + j * 0.09) + 0.04 * Math.sin(i * 0.37 - j * 0.61);
      const till = furrows ? 0.16 * Math.sin(ridge * (1.88 + 0.18 * Math.cos(first)) + first) : 0;
      const light = rgb[3 * p + 1] / (plots.get(p) ? 114 : 102);
      const soil = [107, 89, 64];
      const edge = [1, -1, side, -side].filter((n) => !plots.has(p + n)).length;
      const mix = Math.max(0, 1 - 0.32 * edge);
      for (let c = 0; c < 3; c++)
        rgb[3 * p + c] = Math.round(
          rgb[3 * p + c] * (1 - mix) + mix * soil[c] * light * (1 + till + variation),
        );
    }
  }
  // Leave a footprint in the terrain mipmaps when the small models drop out.
  for (const { name, instances } of inventory) {
    if (instances[0]?.[0] !== "foliage") continue;
    if (/^dry_(tree|bush)|^marsh_|^cattail|^rock_small_a/.test(name)) continue;
    const tint = /dry|cereal/.test(name)
      ? [174, 139, 78]
      : name.startsWith("rock")
        ? [110, 101, 86]
        : [89, 108, 46];
    for (const [, x, y] of instances) {
      const width = name === "dry_high" ? 2 : 1;
      const i = Math.floor(((x - region.x) / region.size) * side);
      const j = side - 1 - Math.floor(((y - region.y) / region.size) * side);
      for (let v = -width; v <= width; v++)
        for (let u = -width; u <= width; u++) {
          const p = ((j + v) * side + i + u) * 3;
          if (i + u < 0 || i + u >= side || j + v < 0 || j + v >= side) continue;
          const a = (width === 2 ? 0.7 : 0.55) / (1 + u * u + v * v);
          for (let c = 0; c < 3; c++) rgb[p + c] = Math.round(rgb[p + c] * (1 - a) + tint[c] * a);
        }
    }
  }
}
