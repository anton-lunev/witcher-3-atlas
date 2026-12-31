import { writeFileSync } from "node:fs";
import { readResource } from "../../../extract/cr2w.ts";

const side = 2049;
const points = 513;
const dry = -1e5;

function inside(polygon, x, y) {
  let odd = false;
  for (let k = 0, q = polygon.length - 1; k < polygon.length; q = k++) {
    const a = polygon[k],
      b = polygon[q];
    if (a.Y > y !== b.Y > y && x < ((b.X - a.X) * (y - a.Y)) / (b.Y - a.Y) + a.X) odd = !odd;
  }
  return odd;
}

// The lake of the elven city lies above the sea-level river that its waterfalls feed.
export function waterGrid(game, region, h) {
  const { dir, folder, x, y, size, count, w } = region;
  const lakes = readResource(game, dir + "water_shapes.w2l")
    .chunks.filter((c) => c.className === "CWaterComponent")
    .map((c) => c.properties.worldPoints)
    // The other body fills the sealed cave under the mountain.
    .filter((polygon) => polygon[0].Z < 100);
  if (lakes.length !== 1) throw Error("Unexpected water shapes");
  const tile = (v) => Math.min(count - 1, Math.floor((v * count) / size));
  const bodies = [
    ...lakes.map((polygon) => ({
      level: polygon[0].Z,
      holds: (u, v) => inside(polygon, x + u, y + v),
    })),
    // The game turns the sea off in the tiles of the four places the player visits.
    { level: 0, holds: (u, v) => w.minWaterHeight[tile(v) * count + tile(u)] === 0 },
  ];
  const levels = new Float32Array(points * points).fill(dry);
  const step = size / (points - 1);
  for (const { level, holds } of bodies)
    for (let j = 0; j < points - 1; j++)
      for (let i = 0; i < points - 1; i++) {
        const corners = [0, 1, points, points + 1].map((d) => j * points + i + d);
        if (corners.some((c) => levels[c] !== dry && levels[c] !== level)) continue;
        let wet = false;
        for (let v = 0; v <= 4 && !wet; v++)
          for (let u = 0; u <= 4 && !wet; u++) wet = h[(j * 4 + v) * side + i * 4 + u] < level;
        if (!wet) continue;
        // A corner outside the body must be on land, or the surface would hang in the air.
        const held = corners.every((c) => {
          const a = c % points,
            b = Math.floor(c / points);
          return h[b * 4 * side + a * 4] >= level || holds(a * step, b * step);
        });
        if (held) for (const c of corners) levels[c] = level;
      }
  writeFileSync(folder + "water.f32", Buffer.from(levels.buffer));
}
