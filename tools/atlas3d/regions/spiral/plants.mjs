import { plantGroups, readPlant as readModel } from "../../plants.mjs";
import { relief } from "../skellige/ground.mjs";

const reed = /\/vegetation\/spiral\/spiral_tall_/;
const scrub = /\/trees\/dry_forest\/dry_(?:branch|bush)_/;
const trunk = /\/trees\/deform\//;
const stone = /\/debris\/rocks\/rock_(?:small|big_set)_[a-d]\.srt$/;
const stand = "environment/vegetation/spiral/spiral.dds~stand";
const reeds = "environment/vegetation/spiral/spiral_tall_big.srt";

// The player's path through the reed valley, where the stands grow closest together.
const path = (m) => Math.hypot(m[9] + 660, m[10] + 2255) < 170;

// Every authored plant is a candidate. Each grid cell keeps the tallest one at its own position.
function thin(items, spacingAt, height) {
  const cells = new Map();
  for (const item of items) {
    const { m } = item;
    const spacing = spacingAt(m);
    const key = spacing + ":" + Math.floor(m[9] / spacing) + ":" + Math.floor(m[10] / spacing);
    const rank = height(item) * Math.hypot(m[0], m[1]);
    const best = cells.get(key);
    if (!best || best.rank < rank) cells.set(key, { rank, item, count: (best?.count ?? 0) + 1 });
    else best.count++;
  }
  return [...cells.values()];
}

export function plants(game, readResource, world) {
  // The cave under the mountain holds its own stones and weeds above 400 m.
  const groups = plantGroups(
    game,
    readResource,
    world,
    (path, x, y) =>
      reed.test(path) || scrub.test(path) || trunk.test(path) || (stone.test(path) && y > -3500),
  );
  const out = {};
  const add = (item) => (out[item.path] ??= []).push(item);

  const wild = Object.values(groups).flat();
  for (const { item, count } of thin(
    wild.filter((p) => reed.test(p.path)),
    (m) => (path(m) ? 2.6 : 4.2),
    () => 1,
  )) {
    // One baked stand replaces the plants of its cell, wider where they grew denser.
    const { m } = item;
    const turn = m[9] * 1.7 + m[10] * 2.3;
    const wide = 0.84 + 0.05 * Math.min(6, count),
      tall = 0.82 + 0.3 * Math.abs(Math.sin(turn * 5.1));
    const c = wide * Math.cos(turn),
      s = wide * Math.sin(turn);
    add({
      ...item,
      name: "spiral_reeds",
      path: reeds,
      m: [c, s, 0, -s, c, 0, 0, 0, tall, m[9], m[10], m[11]],
    });
  }
  const size = { cluster: 2.3, thick: 1.6, branch: 0.6 };
  for (const { item } of thin(
    wild.filter((p) => scrub.test(p.path)),
    () => 1.7,
    ({ name }) => Object.entries(size).find(([part]) => name.includes(part))?.[1] ?? 1,
  ))
    add(item);
  for (const item of wild) if (trunk.test(item.path) || stone.test(item.path)) add(item);

  // Stand every plant on the atlas's coarser ground, and drop those the coarse ground cannot hold.
  const height = relief(game, world);
  const step = world.size / 2048;
  const corner = (i, j) => height(world.x + i * step, world.y + j * step);
  for (const [path, items] of Object.entries(out)) {
    out[path] = items.filter(({ m }) => {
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
      if (Math.abs(z - m[11]) > (trunk.test(path) ? 3 : 1.3)) return false;
      m[11] = z - 0.04;
      return true;
    });
    if (!out[path].length) delete out[path];
  }
  return out;
}

export function readPlant(game, path, instances, find) {
  if (reed.test(path)) {
    const points = [],
      indices = [];
    // Four cards lean outwards, so a stand seen from above is not a star of crossed planes.
    for (let k = 0; k < 4; k++) {
      const angle = k * 1.72 + 0.2;
      const dx = Math.cos(angle),
        dy = Math.sin(angle);
      const i = points.length;
      for (const [w, z, u, v] of [
        [-88, -10, 6, 1018],
        [88, -10, 1018, 1018],
        [-104, 182 - 13 * k, 6, 4],
        [104, 182 - 13 * k, 1018, 4],
      ]) {
        const off = 26 + (z > 0 ? 40 : 0),
          slide = 26 * Math.sin(k * 2.6);
        points.push([
          Math.round((w + slide) * dx - off * dy),
          Math.round((w + slide) * dy + off * dx),
          z,
          u,
          v,
          stand,
          true,
        ]);
      }
      indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
    }
    return { name: "spiral_reeds", tier: 1, instances, points, indices, detail: 0, levels: 1 };
  }
  if (!trunk.test(path)) return readModel(game, path, instances, find);
  const shape = readModel(game, path, instances, () => find("/deform_bark.dds"));
  // The cutout faces are twigs from another texture. The bare trunks are what stands in the desert.
  const kept = [];
  for (let i = 0; i < shape.indices.length; i += 3) {
    const face = shape.indices.slice(i, i + 3);
    if (!face.some((v) => shape.points[v][6])) kept.push(...face);
  }
  const used = [...new Set(kept)];
  const at = new Map(used.map((v, i) => [v, i]));
  return {
    ...shape,
    tier: 3,
    points: used.map((v) => shape.points[v]),
    indices: kept.map((v) => at.get(v)),
  };
}

// Compose a stand of the red reeds from the single plants of spiral.dds, back to front.
export function material(path, pixels, side, height) {
  if (path.endsWith("/dry_branches.dds")) return thicken(pixels, side, height);
  if (path !== stand) return;
  if (side !== height) throw Error("Unexpected reed texture dimensions");
  const out = Buffer.alloc(pixels.length);
  const crops = [
    [0, 0.312, 0, 0.975, 1],
    [0.385, 0.64, 0, 0.975, 0.98],
    [0.64, 0.99, 0, 0.603, 0.62],
    [0.64, 0.99, 0.625, 0.975, 0.4],
  ];
  const total = 9;
  for (let n = 0; n < total; n++) {
    const [u0, u1, v0, v1, tall] = crops[n < 6 ? n % 2 : 2 + (n % 2)];
    const w = 0.34 + 0.06 * Math.sin(n * 2.1),
      h = tall * (0.84 + 0.15 * Math.sin(n * 3.7));
    const x0 = 0.02 + (0.96 - w) * ((n * 0.61803398875) % 1);
    for (let j = Math.floor((1 - h) * side); j < side; j++)
      for (let i = Math.floor(x0 * side); i < (x0 + w) * side; i++) {
        let u = (i / side - x0) / w;
        if (u < 0 || u >= 1) continue;
        if (n % 3 === 0) u = 1 - u;
        const v = 1 - (1 - j / side) / h;
        if (v < 0) continue;
        const p =
          4 *
          (Math.floor((v0 + v * (v1 - v0)) * side) * side +
            Math.floor((u0 + u * (u1 - u0)) * side));
        const a = Math.min(1, (pixels[p + 3] / 255) * 1.5);
        if (a < 0.02) continue;
        const q = 4 * (j * side + i),
          base = (out[q + 3] / 255) * (1 - a);
        const light = 0.34 + 0.28 * (n / total) + 0.36 * (1 - v);
        // The game lights this valley dimly. Under the atlas's sun the raw red glows.
        const grey = 0.3 * pixels[p] + 0.55 * pixels[p + 1] + 0.15 * pixels[p + 2];
        for (let c = 0; c < 3; c++)
          out[q + c] = Math.min(
            255,
            Math.round(
              ((pixels[p + c] * 0.5 + grey * [0.62, 0.46, 0.3][c]) * light * a +
                out[q + c] * base) /
                (a + base),
            ),
          );
        out[q + 3] = Math.round(255 * (a + base));
      }
  }
  pixels.set(out);
}

// Twigs a few texels wide vanish in the smaller sheet and on pale sand. Widen and darken them.
function thicken(pixels, width, height) {
  for (let pass = 0; pass < 4; pass++) {
    const from = Buffer.from(pixels);
    for (let j = 1; j < height - 1; j++)
      for (let i = 1; i < width - 1; i++) {
        const p = 4 * (j * width + i);
        let best = p;
        for (const n of [p - 4, p + 4, p - 4 * width, p + 4 * width])
          if (from[n + 3] > from[best + 3]) best = n;
        if (best !== p) for (let c = 0; c < 4; c++) pixels[p + c] = from[best + c];
      }
  }
  for (let p = 0; p < pixels.length; p++) if (p % 4 < 3) pixels[p] = Math.round(pixels[p] * 0.62);
}
