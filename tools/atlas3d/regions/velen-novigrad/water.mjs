import { readResource } from "../../../extract/cr2w.ts";

const SIDE = 513;

function inside(points, x, y) {
  let odd = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i],
      b = points[j];
    if (a.Y > y !== b.Y > y && x < ((b.X - a.X) * (y - a.Y)) / (b.Y - a.Y) + a.X) odd = !odd;
  }
  return odd;
}
function surface(points, x, y) {
  let sum = 0,
    weight = 0;
  for (const p of points) {
    const w = 1 / (1 + (p.X - x) ** 2 + (p.Y - y) ** 2);
    sum += w * p.Z;
    weight += w;
  }
  return sum / weight;
}

// The sea lies at 0. Authored polygons above it are ponds and streams, those below fill caves.
export function waterGrid(game, { dir, x: x0, y: y0, size }, elevations) {
  const pools = readResource(game, dir + "local_water_shader.w2l")
    .chunks.filter((c) => c.className === "CWaterComponent")
    .map((c) => c.properties.worldPoints)
    .filter((points) => points?.some((p) => p.Z > 0.25));
  const ground = (i, j) => elevations[(j * 2049 + i) * 4];
  const levels = new Float32Array(SIDE * SIDE);
  for (let j = 0; j < SIDE; j++)
    for (let i = 0; i < SIDE; i++) {
      const x = x0 + (i * size) / (SIDE - 1),
        y = y0 + (j * size) / (SIDE - 1);
      for (const points of pools)
        if (inside(points, x, y)) {
          const z = surface(points, x, y);
          if (z > levels[j * SIDE + i]) levels[j * SIDE + i] = z;
        }
    }
  // A bank next to a raised pool carries its level, so the cells along the shore stay flat.
  const known = levels.slice();
  let raised = 0;
  for (let j = 1; j < SIDE - 1; j++)
    for (let i = 1; i < SIDE - 1; i++) {
      const at = j * SIDE + i;
      if (known[at] > 0) {
        raised++;
        continue;
      }
      const z = Math.max(
        ...[-SIDE - 1, -SIDE, -SIDE + 1, -1, 1, SIDE - 1, SIDE, SIDE + 1].map((k) => known[at + k]),
      );
      if (z > 0 && ground(i, j) > z) levels[at] = z;
    }
  console.log("Raised water points", raised);
  return levels;
}
