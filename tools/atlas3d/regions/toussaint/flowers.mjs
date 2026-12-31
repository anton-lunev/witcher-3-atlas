// Flower fields and dry grass as models. One patch of several plants stands for the authored clumps
// around it, because the region holds over 300,000 of them.
import { relief } from "../skellige/ground.mjs";
import { plantGroups, readPlant as readModel } from "../../plants.mjs";

const FIELD =
  /\/grass\/(?:grass_common\/(?:red_papaver|white_chamomilla|blue_geranium|yellow_sinapis|cereal_avena)|grass_dry\/dry_high)\.srt$/;
const CROP = /\/vineyard\/vineyard_[^/]*\.srt$|\/sunflower_cluster[^/]*\.srt$/;
const SPACING = 8;
const COPIES = 9;
const REACH = 290;

export function plants(game, readResource, world) {
  const taken = new Set();
  const groups = plantGroups(game, readResource, world, (path, x, y) => {
    if (CROP.test(path)) return true;
    if (!FIELD.test(path)) return false;
    const key = path + Math.floor(x / SPACING) + ":" + Math.floor(y / SPACING);
    if (taken.has(key)) return false;
    taken.add(key);
    return true;
  });
  const surface = ground(relief(game, world), world);
  for (const [path, items] of Object.entries(groups)) {
    if (!FIELD.test(path)) continue;
    groups[path] = items.filter(({ m }) => {
      const { z, east, north } = surface(m[9], m[10]);
      if (z < 0.1 || Math.abs(z - m[11]) > 0.6 || Math.hypot(east, north) > 0.7) return false;
      // Shear the patch along the slope. Its plants stay upright and its edges stay on the ground.
      m[2] = east * m[0] + north * m[1];
      m[5] = east * m[3] + north * m[4];
      m[11] = z - 0.03;
      return true;
    });
  }
  return groups;
}

/** The atlas's refined ground: the same diagonal and rounding, 3.9 m between corners. */
function ground(height, { x, y, size }) {
  const step = size / 2048;
  const known = new Map();
  const corner = (i, j) => {
    const key = i + 2049 * j;
    if (!known.has(key)) known.set(key, height(x + i * step, y + j * step));
    return known.get(key);
  };
  return (px, py) => {
    const u = (px - x) / step,
      v = (py - y) / step;
    const i = Math.floor(u),
      j = Math.floor(v),
      a = u - i,
      b = v - j;
    const from = corner(i, j),
      to = corner(i + 1, j + 1),
      side = a > b ? corner(i + 1, j) : corner(i, j + 1);
    const [east, north] = a > b ? [side - from, to - side] : [to - side, side - from];
    return { z: from + a * east + b * north, east: east / step, north: north / step };
  };
}

export function readPlant(game, path, instances, find) {
  const shape = readModel(game, path, instances, find);
  if (!FIELD.test(path)) return shape;
  const folder = path.split("/").at(-2);
  const texture = path.slice(0, path.lastIndexOf("/") + 1) + folder + ".dds";
  const points = [],
    indices = [];
  for (let k = 0; k < COPIES; k++) {
    const turn = k * 2.4,
      reach = REACH * Math.sqrt(k / COPIES),
      scale = 1.12 - 0.04 * k;
    const cos = scale * Math.cos(turn * 1.7),
      sin = scale * Math.sin(turn * 1.7);
    const from = points.length;
    for (const [x, y, z, u, v] of shape.points)
      points.push([
        Math.round(x * cos - y * sin + reach * Math.cos(turn)),
        Math.round(x * sin + y * cos + reach * Math.sin(turn)),
        Math.round(z * scale),
        u,
        v,
        texture,
        true,
      ]);
    for (const i of shape.indices) indices.push(from + i);
  }
  return { ...shape, tier: 2, points, indices };
}

const FLOWERS = /\/grass\/grass_common\/grass_common\.dds$/;
const STALKS = /\/grass_dry\/grass_dry\.dds$/;
export function material(path, pixels) {
  if (STALKS.test(path))
    // The seed heads are a pixel wide. Thicken them, or they vanish in the smaller sheet.
    for (let p = 0; p < pixels.length; p += 4) {
      for (const [c, gain] of [1.45, 1.3, 1].entries())
        pixels[p + c] = Math.min(255, pixels[p + c] * gain);
      pixels[p + 3] = Math.min(255, pixels[p + 3] * 2.4);
    }
  if (!FLOWERS.test(path)) return;
  // The petals of the poppies are almost black without the light the game shines through them.
  for (let p = 0; p < pixels.length; p += 4) {
    const [r, g, b] = pixels.subarray(p, p + 3);
    if (r < 40 || r < 1.6 * g || r < 1.6 * b) continue;
    pixels[p] = Math.min(235, r * 2.1);
    pixels[p + 1] = g * 1.7;
    pixels[p + 2] = b * 1.3;
  }
}
