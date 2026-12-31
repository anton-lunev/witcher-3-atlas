import { readResource } from "../../../extract/cr2w.ts";
import { foliage } from "../../plants.mjs";

const side = 1024;
const elven = [1450, -1100, 1400];
// Habitat codes of the shared sprite sheet, rarest first where species meet in one cell.
const sward = [
  [/flowers_yellow|alcea/, 3],
  [/flowers_anemone|flowers_white|low_flowering|heather/, 7],
  [/leaves_brown|nettle|shrub_withered/, 6],
  [/low_thick|artemisia/, 2],
  [/common_low/, 1],
];

const hash = (i, j) => {
  let n = Math.imul(i, 374761393) + Math.imul(j, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};
const noise = (x, y) => {
  const i = Math.floor(x),
    j = Math.floor(y);
  const s = (t) => t * t * (3 - 2 * t);
  const a = s(x - i),
    b = s(y - j);
  return (
    (hash(i, j) * (1 - a) + hash(i + 1, j) * a) * (1 - b) +
    (hash(i, j + 1) * (1 - a) + hash(i + 1, j + 1) * a) * b
  );
};

// Only the elven country is green. The desert, the snow and the reed valley keep code zero.
export function groundCover({ game, region, materials, light, elevations }) {
  const out = new Uint8Array(side * side);
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) out[j * side + i] = light[(j >> 1) * 512 + (i >> 1)];
  const step = region.size / side;
  const votes = new Map();
  for (const [path, x, y] of foliage(game, readResource, region.dir)) {
    if (!path.includes("/grass_common/") && !path.includes("/flowers/")) continue;
    if (Math.hypot(x - elven[0], y - elven[1]) > elven[2]) continue;
    const kind = sward.findIndex(([name]) => name.test(path));
    if (kind < 0) continue;
    const at =
      Math.floor((x - region.x) / step) + side * (side - 1 - Math.floor((y - region.y) / step));
    if (!votes.has(at)) votes.set(at, new Uint32Array(sward.length));
    votes.get(at)[kind]++;
  }
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) {
      const x = region.x + (i + 0.5) * step,
        y = region.y + (side - j - 0.5) * step;
      if (Math.hypot(x - elven[0], y - elven[1]) > elven[2]) continue;
      const at = j * side + i;
      const p = (2047 - j * 2) * 2049 + 2 * i + 1;
      const rise = Math.hypot(
        elevations[p + 1] - elevations[p - 1],
        elevations[p + 2049] - elevations[p - 2049],
      );
      if (rise > step * 0.8) continue;
      const seen = votes.get(at);
      let type = 0;
      if (seen) {
        const total = seen.reduce((a, b) => a + b, 0);
        type = sward[seen.findIndex((n) => n > total * 0.18)][1];
      } else {
        // The game paints plain turf (1) and worn turf (3) on the slopes around the villa.
        const id = materials[at] & 31;
        if (id === 1) type = noise(x / 46, y / 46) > 0.68 ? 2 : 1;
        else if (id === 3) type = 6;
      }
      out[at] |= type << 4;
    }
  return out;
}

// Mute the reed valley, streak the snow and the dunes with wind, and leave a trace of the plants.
export function paint({ game, region, rgb, inventory }) {
  const wide = region.res * region.count;
  const size = 4096;
  const scale = region.size / size;
  for (let ty = 0; ty < region.count; ty++)
    for (let tx = 0; tx < region.count; tx++) {
      const words = Buffer.from(
        game.read(
          region.dir +
            "terrain_tiles/tile_" +
            ty +
            "_x_" +
            tx +
            "_res" +
            region.res +
            ".w2ter.2.buffer",
        ),
      );
      const from = (t) => Math.ceil((t * size) / region.count);
      for (let j = from(ty); j < from(ty + 1); j++)
        for (let i = from(tx); i < from(tx + 1); i++) {
          const u = Math.floor((i * wide) / size) % region.res,
            v = Math.floor((j * wide) / size) % region.res;
          const id = words.readUInt16LE(2 * (v * region.res + u)) & 31;
          const p = 3 * ((size - 1 - j) * size + i);
          const x = i * scale,
            y = j * scale;
          if (id === 12) {
            const moss = noise(x / 23, y / 23) * 0.6 + noise(x / 7, y / 7) * 0.4;
            const tone = rgb[p + 1] / 124;
            const olive = [112, 113, 90],
              clay = [102, 91, 78];
            for (let c = 0; c < 3; c++)
              rgb[p + c] = Math.min(
                255,
                Math.round(tone * (clay[c] + (olive[c] - clay[c]) * moss) * 0.94),
              );
          } else if (id === 17 || id === 18 || id === 22) {
            // The storm blows down the valley towards the lighthouse.
            const along = y * 0.94 - x * 0.34,
              across = x * 0.94 + y * 0.34;
            const warp = 5 * noise(x / 60, y / 60);
            const drift =
              0.6 * noise(across / 9 + warp, along / 70) +
              0.4 * noise(across / 4 + warp, along / 34);
            const ice = Math.max(0, noise(x / 85 + 7, y / 85) - 0.52) * 0.5;
            const k = 0.88 + 0.2 * drift;
            for (let c = 0; c < 3; c++)
              rgb[p + c] = Math.min(
                255,
                Math.round(rgb[p + c] * k * (1 - ice * [0.42, 0.2, 0.02][c])),
              );
          } else if (id === 9 || (id >= 13 && id <= 16)) {
            const warp = 3 * noise(x / 40, y / 40);
            const ripple = noise((x * 0.8 + y * 0.6) / 6 + warp, (y * 0.8 - x * 0.6) / 48);
            const k = 0.94 + 0.12 * ripple;
            // The stony scrub ground (14) turns green under the shared grass texture.
            const warm = id === 14 ? [1.05, 0.99, 0.93] : [1.02, 1, 0.97];
            for (let c = 0; c < 3; c++)
              rgb[p + c] = Math.min(255, Math.round(rgb[p + c] * k * warm[c]));
          }
        }
    }
  const tints = [
    [/^spiral_reeds/, [98, 68, 56], 0.45],
    [/^dry_b/, [112, 98, 78], 0.34],
  ];
  for (const { name, instances } of inventory) {
    const tint = tints.find(([kind]) => kind.test(name));
    if (!tint) continue;
    for (const [, x, y] of instances) {
      const i = Math.floor((x - region.x) / scale),
        j = size - 1 - Math.floor((y - region.y) / scale);
      for (let v = -1; v <= 1; v++)
        for (let u = -1; u <= 1; u++) {
          if (i + u < 0 || i + u >= size || j + v < 0 || j + v >= size) continue;
          const p = 3 * ((j + v) * size + i + u);
          const a = tint[2] / (1 + 1.5 * (u * u + v * v));
          for (let c = 0; c < 3; c++)
            rgb[p + c] = Math.round(rgb[p + c] * (1 - a) + tint[1][c] * a);
        }
    }
  }
}
