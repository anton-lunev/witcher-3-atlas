import { readResource } from "../../../extract/cr2w.ts";

const SIDE = 513;
const DRY = -100000;

// The sea stands at 0 m. Lakes and rivers are authored polygons with an elevation per corner.
export function waterGrid(game, { dir, x, y, size }, elevations) {
  const step = size / (SIDE - 1);
  const height = (i, j) => elevations[j * 4 * 2049 + i * 4];
  const levels = new Float32Array(SIDE * SIDE).fill(DRY);
  // A shore cell needs all four corners wet, so the sea reaches one point past the waterline.
  for (let j = 0; j < SIDE; j++)
    for (let i = 0; i < SIDE; i++) {
      let lowest = Infinity;
      for (let v = Math.max(0, j - 1); v <= Math.min(SIDE - 1, j + 1); v++)
        for (let u = Math.max(0, i - 1); u <= Math.min(SIDE - 1, i + 1); u++)
          lowest = Math.min(lowest, height(u, v));
      if (lowest < 0) levels[j * SIDE + i] = 0;
    }
  const inland = new Float32Array(SIDE * SIDE).fill(DRY);
  for (const { entry } of game.list(".w2l")) {
    if (!entry.path.startsWith(dir)) continue;
    for (const c of readResource(game, entry.path).chunks) {
      const points = c.className === "CWaterComponent" ? c.properties.worldPoints : undefined;
      if (!points || points.length < 3 || Math.max(...points.map((p) => p.Z)) < 0.5) continue;
      const xs = points.map((p) => p.X),
        ys = points.map((p) => p.Y);
      const from = (n, o) => Math.max(0, Math.floor((n - o) / step) - 1);
      const to = (n, o) => Math.min(SIDE - 1, Math.ceil((n - o) / step) + 1);
      for (let j = from(Math.min(...ys), y); j <= to(Math.max(...ys), y); j++)
        for (let i = from(Math.min(...xs), x); i <= to(Math.max(...xs), x); i++) {
          const { distance, level } = nearest(points, x + i * step, y + j * step);
          // Under a hill the surface belongs to a cave.
          if (distance > step || height(i, j) > level + 12) continue;
          const at = j * SIDE + i;
          inland[at] = Math.max(inland[at], level);
        }
    }
  }
  for (let at = 0; at < levels.length; at++) if (inland[at] !== DRY) levels[at] = inland[at];
  return levels;
}

// Distance to the polygon, 0 inside, and its level weighted by the closeness of the edges.
function nearest(points, px, py) {
  let inside = false,
    distance = Infinity,
    sum = 0,
    weight = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i],
      b = points[j];
    if (a.Y > py !== b.Y > py && px < ((b.X - a.X) * (py - a.Y)) / (b.Y - a.Y) + a.X)
      inside = !inside;
    const dx = b.X - a.X,
      dy = b.Y - a.Y;
    const t = Math.max(
      0,
      Math.min(1, ((px - a.X) * dx + (py - a.Y) * dy) / (dx * dx + dy * dy || 1)),
    );
    const d = Math.hypot(px - a.X - t * dx, py - a.Y - t * dy);
    distance = Math.min(distance, d);
    const w = 1 / (d * d + 0.01);
    sum += w * (a.Z + t * (b.Z - a.Z));
    weight += w;
  }
  return { distance: inside ? 0 : distance, level: sum / weight };
}
