import sharp from "sharp";
import { readResource } from "../extract/cr2w.ts";
import { fnv1a64 } from "../extract/textures.ts";
import { sector } from "./placements.mjs";

export function effectPaths(game) {
  return new Map(
    game
      .list(".w2p")
      .map(({ entry: { path } }) => [fnv1a64(Buffer.from(path.replaceAll("/", "\\"))), path]),
  );
}

export function occurs(c, x, y) {
  if (!c) return false;
  const i = Math.floor(x / c.cellSize),
    j = Math.floor(y / c.cellSize);
  if (i < c.firstCol || i > c.lastCol || j < c.firstRow || j > c.lastRow) return false;
  const bit = i - c.firstCol + (j - c.firstRow) * (c.lastCol - c.firstCol + 1);
  return (c.bitmap.mem[bit >>> 5] & (1 << (bit & 31))) !== 0;
}

export function inside(points, x, y) {
  let odd = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i],
      b = points[j];
    if (a.Y > y !== b.Y > y && x < a.X + ((b.X - a.X) * (y - a.Y)) / (b.Y - a.Y)) odd = !odd;
  }
  return odd;
}

// These channels are independent masks, including the fourth. Blur each separately.
export async function atmosphere({ game, region }, options) {
  const side = 256,
    step = region.size / side;
  const planes = Array.from({ length: 4 }, () => Buffer.alloc(side * side));
  const paths = options.layers.length ? effectPaths(game) : undefined;
  const mark = (x, y, channel, radius, strength = 255) => {
    const u = (x - region.x) / step - 0.5,
      v = side - 0.5 - (y - region.y) / step,
      r = Math.max(1, radius / step);
    for (let j = Math.max(0, Math.floor(v - r)); j <= Math.min(side - 1, v + r); j++)
      for (let i = Math.max(0, Math.floor(u - r)); i <= Math.min(side - 1, u + r); i++) {
        const at = i + j * side;
        planes[channel][at] = Math.max(
          planes[channel][at],
          Math.round(strength * (1 - ((i - u) ** 2 + (j - v) ** 2) / (r * r))),
        );
      }
  };
  for (const file of options.layers) {
    const path = region.dir + file;
    if (!game.find(path)) continue;
    const { chunks } = readResource(game, path);
    for (const c of chunks) {
      if (c.className === "CSectorData") {
        for (const { path, matrix: m } of sector(c, paths, 10))
          if (path && /fog|mist/.test(path)) mark(m[9], m[10], 3, 95);
      }
      if (c.className !== "CTriggerAreaComponent") continue;
      const effect = chunks[c.parent]?.properties.effectName ?? "";
      const points = c.properties.worldPoints;
      const channel = /swamp_fog|fog_lowlands/.test(effect)
        ? 0
        : /dust_outdoor/.test(effect)
          ? 1
          : /snow_dust|mist|fog/.test(effect)
            ? 3
            : -1;
      if (!points || channel < 0) continue;
      for (let j = 0; j < side; j++)
        for (let i = 0; i < side; i++) {
          const x = region.x + (i + 0.5) * step,
            y = region.y + (side - j - 0.5) * step;
          if (inside(points, x, y)) planes[channel][j * side + i] = 255;
        }
    }
  }
  options.paint({ planes, mark, side, step });
  const grid = new Uint8Array(side * side * 4);
  for (const [k, bytes] of planes.entries()) {
    if (!bytes.some(Boolean)) continue;
    const data = await sharp(bytes, { raw: { width: side, height: side, channels: 1 } })
      .blur(0.8)
      .greyscale()
      .raw()
      .toBuffer();
    for (let p = 0; p < data.length; p++) grid[p * 4 + k] = data[p];
  }
  return grid;
}
