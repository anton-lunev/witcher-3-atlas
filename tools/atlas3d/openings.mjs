import { writeFileSync } from "node:fs";
import { portals } from "./portals.mjs";

export function writeOpenings(game, region, source, mask) {
  const cuts = portals(game, region, source);
  const grid = 2048 * 12;
  const scale = grid / region.size;
  const samples = new Map();
  for (const { cells, bottom, step } of cuts) {
    // Leave a dark backing below the lip wherever the exported passage ends.
    const z = Math.round((bottom - 2.5) * 10);
    const half = scale * step * 0.5;
    for (const [x, y] of cells) {
      const u = (x - region.x) * scale;
      const v = (y - region.y) * scale;
      for (let j = Math.ceil(v - half); j < v + half; j++)
        for (let i = Math.ceil(u - half); i < u + half; i++) samples.set(j * grid + i, z);
    }
  }
  const data = new Int16Array(samples.size * 3);
  let at = 0;
  for (const key of [...samples.keys()].sort((a, b) => a - b)) {
    const x = key % grid;
    const y = Math.floor(key / grid);
    data.set([x, y, samples.get(key)], at);
    at += 3;
    for (const row of [Math.floor((y - 1) / 48), Math.floor(y / 48)])
      for (const col of [Math.floor((x - 1) / 48), Math.floor(x / 48)])
        if (row >= 0 && row < 512 && col >= 0 && col < 512) mask[row * 512 + col] = 1;
  }
  writeFileSync(region.folder + "openings.i16", Buffer.from(data.buffer));
  console.log(region.id, cuts.length, "openings", samples.size, "samples");
}
