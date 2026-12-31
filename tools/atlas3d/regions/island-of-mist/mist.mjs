import { readResource } from "../../../extract/cr2w.ts";
import { wet } from "./plants.mjs";

const SIDE = 256;
const ROUND = 90;
const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function hash(i, j) {
  const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return v - Math.floor(v);
}
function noise(x, y) {
  const i = Math.floor(x),
    j = Math.floor(y),
    u = smooth(0, 1, x - i),
    v = smooth(0, 1, y - j);
  const row = (k) => hash(i, k) * (1 - u) + hash(i + 1, k) * u;
  return row(j) * (1 - v) + row(j + 1) * v;
}
// Each octave turns, or the banks line up with the noise lattice.
const drift = (x, y) =>
  0.55 * noise((x + 0.6 * y) / 105, (y - 0.6 * x) / 80) +
  0.3 * noise((x - 0.4 * y) / 44, (y + 0.4 * x) / 35) +
  0.15 * noise((x + 1.3 * y) / 31, (y - 1.3 * x) / 27);

// Roughly the metres from the rim of a convex area, positive inside, with its corners rounded off.
function depth(points, x, y) {
  let area = 0,
    sum = 0;
  const edges = points.map((a, i) => [a, points[(i + 1) % points.length]]);
  for (const [a, b] of edges) area += a.X * b.Y - b.X * a.Y;
  for (const [a, b] of edges) {
    const dx = b.X - a.X,
      dy = b.Y - a.Y;
    const d = ((dx * (y - a.Y) - dy * (x - a.X)) / Math.hypot(dx, dy)) * Math.sign(area);
    sum += Math.exp(-d / ROUND);
  }
  return -ROUND * Math.log(sum);
}

// The foglings and the wisp bring their own fog, so their places hold the thicker banks.
function sources(game, region) {
  const layers = [
    ["quests/monsters/q402_foglings.w2l", 48],
    ["quests/monsters/q402_water_hags.w2l", 42],
    ["quests/q402_ciri/static_wisp/q402_static_wisp.w2l", 34],
    ["quests/q402_ciri/wisp/q402_wisp.w2l", 60],
  ];
  return layers.flatMap(([file, radius]) =>
    readResource(game, region.dir + file)
      .chunks.map((c) => c.properties.transform?.position)
      .filter(Boolean)
      .map(({ x, y }) => ({ x, y, radius })),
  );
}

export function atmosphere({ game, region, inventory }) {
  const zones = readResource(game, region.dir + "environment/env_global_skellige.w2l")
    .chunks.filter((c) => c.className === "CAreaEnvironmentComponent")
    .map((c) => c.properties.worldPoints);
  const banks = sources(game, region);
  if (!zones.length || !banks.length) throw Error("Missing Isle of Mists fog areas");
  const data = Buffer.alloc(SIDE * SIDE * 4);
  const step = region.size / SIDE;
  for (let j = 0; j < SIDE; j++)
    for (let i = 0; i < SIDE; i++) {
      const x = region.x + (i + 0.5) * step,
        y = region.y + (SIDE - j - 0.5) * step;
      const at = (j * SIDE + i) * 4;
      const swirl = drift(x, y);
      // Fray the rim of the game's square fog area.
      const inside = Math.max(...zones.map((z) => depth(z, x, y)));
      const veil = smooth(-110, 90, inside + 170 * (swirl - 0.5));
      data[at] = Math.round(255 * veil * (0.72 + 0.28 * smooth(0.3, 0.62, swirl)));
      const bank = Math.max(
        ...banks.map((b) => 1 - smooth(0.25, 1, Math.hypot(x - b.x, y - b.y) / b.radius)),
      );
      data[at + 3] = Math.round(
        255 * Math.max(bank * (0.55 + 0.45 * swirl), 0.95 * veil * smooth(0.4, 0.64, swirl)),
      );
    }
  // Reeds mark the wet ground between the wrecks. The open sea keeps its own water.
  for (const { name, instances } of inventory)
    if (wet.test("/" + name + ".srt"))
      for (const [, x, y] of instances) {
        const u = (x - region.x) / step - 0.5,
          v = SIDE - 0.5 - (y - region.y) / step;
        for (let j = Math.ceil(v - 2); j <= v + 2; j++)
          for (let i = Math.ceil(u - 2); i <= u + 2; i++) {
            const at = (j * SIDE + i) * 4 + 2;
            const wetness = 1 - ((i - u) ** 2 + (j - v) ** 2) / 4;
            data[at] = Math.max(data[at], Math.round(255 * Math.max(0, wetness)));
          }
      }
  return data;
}
