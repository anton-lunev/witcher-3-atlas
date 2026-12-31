// Lakes above 0 m. The game's swimming volumes start at the surface of each, except for the palace
// lake, whose level comes from the boats floating on it.
import { writeFileSync } from "node:fs";
import { readResource } from "../../../extract/cr2w.ts";

const PALACE = { x: -600, y: -1650, level: 80.4 };
const FINE = 2049;
const COARSE = 513;
const DRY = -100000;

/** Lakes as [surface, outline]. One volume can join pools at several heights by thin necks. */
function volumes(game, dir) {
  const found = [];
  for (const { entry } of game.list(".w2l")) {
    if (!entry.path.startsWith(dir) || !/(?:local_water_volumes|moat|lake)\.w2l$/.test(entry.path))
      continue;
    for (const { className, properties } of readResource(game, entry.path).chunks) {
      if (className !== "CWaterComponent" || !properties.worldPoints?.length) continue;
      const points = properties.worldPoints;
      // The city boundary has several heights. Splitting it first floods the tourney grounds.
      const xs = points.map((p) => p.X);
      if (entry.path.endsWith("/moat.w2l") && Math.max(...xs) - Math.min(...xs) > 1000) continue;
      const heights = points.map((p) => p.Z).sort((a, b) => a - b);
      const pools = [];
      for (const [i, z] of heights.entries())
        if (i && z - heights[i - 1] < 1.5) pools.at(-1).push(z);
        else pools.push([z]);
      for (const pool of pools) {
        const level = pool[pool.length >> 1];
        const outline = points.filter((p) => p.Z >= pool[0] && p.Z <= pool.at(-1));
        const across = outline.map((p) => p.X).sort((a, b) => a - b);
        // The kilometre-wide outline at 118 m fences the city off. It is no lake.
        if (level > 1 && outline.length > 2 && across.at(-1) - across[0] < 600)
          found.push([level, outline]);
      }
    }
  }
  return found;
}

const inside = (outline, px, py) =>
  outline.reduce((odd, { X, Y }, i) => {
    const o = outline.at(i - 1);
    return Y > py !== o.Y > py && px < X + ((o.X - X) * (py - Y)) / (o.Y - Y) ? !odd : odd;
  }, false);

export function writeLakes(game, region, elevations) {
  const { dir, folder, x, y, size } = region;
  const spacing = size / (FINE - 1);
  const wet = new Float32Array(FINE * FINE).fill(DRY);
  const toCell = (v, from) => Math.max(1, Math.min(FINE - 2, Math.round((v - from) / spacing)));
  const report = [];
  function fill(cells, level, at) {
    const hectares = (cells.length * spacing ** 2) / 1e4;
    if (hectares < 0.05) return;
    report.push([...at.map(Math.round), +level.toFixed(1), +hectares.toFixed(2)]);
    for (const cell of cells) wet[cell] = Math.max(wet[cell], level);
  }
  for (const [level, outline] of volumes(game, dir)) {
    const [west, east] = [Math.min, Math.max].map((f) => toCell(f(...outline.map((p) => p.X)), x));
    const [south, north] = [Math.min, Math.max].map((f) =>
      toCell(f(...outline.map((p) => p.Y)), y),
    );
    const cells = [];
    for (let j = south; j <= north; j++)
      for (let i = west; i <= east; i++)
        if (elevations[j * FINE + i] < level && inside(outline, x + i * spacing, y + j * spacing))
          cells.push(j * FINE + i);
    fill(cells, level, [outline[0].X, outline[0].Y]);
  }
  const palace = new Set([toCell(PALACE.x, x) + FINE * toCell(PALACE.y, y)]);
  for (const at of palace)
    for (const next of [at - 1, at + 1, at - FINE, at + FINE])
      if (elevations[next] < PALACE.level) palace.add(next);
  fill([...palace], PALACE.level, [PALACE.x, PALACE.y]);
  const step = (FINE - 1) / (COARSE - 1);
  const near = (column, row, reach) => {
    let level = DRY;
    for (let j = Math.max(0, row * step - reach); j <= Math.min(FINE - 1, row * step + reach); j++)
      for (
        let i = Math.max(0, column * step - reach);
        i <= Math.min(FINE - 1, column * step + reach);
        i++
      )
        level = Math.max(level, wet[j * FINE + i]);
    return level;
  };
  // One cell past the shore keeps the level, so the ground cuts the edge. The next one is left dry,
  // which parts the lake from the sheet at 0 m.
  const grid = Float32Array.from({ length: COARSE * COARSE }, (_, at) => {
    const column = at % COARSE,
      row = Math.floor(at / COARSE);
    const level = near(column, row, step);
    if (level > DRY) return level;
    return near(column, row, 2 * step) > DRY ? DRY : 0;
  });
  // A narrow ridge can fall between samples. Tuck exposed rims under the bank where
  // the swimming volume ends, so a level sheet never projects out above the next field.
  for (let j = 1; j < COARSE - 1; j++)
    for (let i = 1; i < COARSE - 1; i++) {
      const at = i + COARSE * j;
      if (grid[at] <= 0) continue;
      if ([-1, 1, -COARSE, COARSE].some((offset) => grid[at + offset] === DRY)) {
        const bank = elevations[(i + j * FINE) * step];
        grid[at] = Math.min(grid[at], bank - 0.2);
      }
    }
  writeFileSync(folder + "water.f32", new Uint8Array(grid.buffer));
  console.log("lakes", JSON.stringify(report));
}
