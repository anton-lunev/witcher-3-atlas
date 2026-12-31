import sharp from "sharp";
import { effectPaths, inside } from "../../habitats.mjs";
import { readResource } from "../../../extract/cr2w.ts";
import { sector } from "../../placements.mjs";
import { relief } from "../skellige/ground.mjs";

const LAKE = 42.7;
const layers = [
  "global_ambient_fx/fx_clouds_fog.w2l",
  "global_ambient_fx/river_waterfalls.w2l",
  "kaer_morhen_valley/castle_small/castle.w2l",
  "kaer_morhen_valley/exploration_path/frightener_cave/fx.w2l",
  "kaer_morhen_valley/morhen_eye/fx.w2l",
  "kaer_morhen_valley/watermill/fx.w2l",
];
// Reach in metres and strength of each emitter. One texel of the grid is 31 m.
const emitters = {
  clouds_up_the_mountain_4: [115, 1],
  clouds_over_mountain_peak: [260, 0.55],
  clouds_over_mountain_peak_huge: [420, 0.55],
  clouds_terrain_glitch_cover: [100, 0.6],
  fog_mist_medium_area: [60, 0.9],
  p_mist_subuv_larger: [58, 1],
  p_mist_subuv: [46, 0.85],
};

// The shader's lowland fog and wet ground end below 23 m, and this lake lies at 42.7 m. Its fog
// therefore goes in the mist channel, thinned by height here. The first and third stay empty.
export async function atmosphere({ game, region }) {
  const { chunks } = readResource(game, region.dir + "global_ambient_fx/area_fx.w2l");
  const zones = chunks
    .filter((c) => c.className === "CTriggerAreaComponent")
    .map((c) => ({
      effect: chunks[c.parent].properties.effectName,
      points: c.properties.worldPoints,
    }));
  const zone = (effect, x, y) => zones.some((z) => z.effect === effect && inside(z.points, x, y));
  const height = relief(game, region);
  const side = 256,
    step = region.size / side;
  const dust = Buffer.alloc(side * side),
    mist = Buffer.alloc(side * side);
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) {
      const x = region.x + (i + 0.5) * step,
        y = region.y + (side - j - 0.5) * step;
      const p = j * side + i;
      if (zone("dust_outdoor", x, y)) dust[p] = 255;
      if (zone("fog_lowlands", x, y))
        mist[p] = Math.round(230 * Math.min(1, Math.max(0, 1 - (height(x, y) - LAKE - 6) / 45)));
    }
  const soften = (data) =>
    sharp(data, { raw: { width: side, height: side, channels: 1 } })
      .blur(1.2)
      .extractChannel(0)
      .raw()
      .toBuffer();
  const [warm, cloud] = await Promise.all([dust, mist].map(soften));

  const paths = effectPaths(game);
  let found = 0;
  for (const layer of layers)
    for (const c of readResource(game, region.dir + layer).chunks) {
      if (c.className !== "CSectorData") continue;
      for (const { path, matrix: m } of sector(c, paths, 10)) {
        const emitter = emitters[path?.split("/").at(-1).slice(0, -4)];
        if (!emitter) continue;
        found++;
        const [reach, strength] = emitter;
        const r = reach / step;
        const u = (m[9] - region.x) / step - 0.5,
          v = side - 0.5 - (m[10] - region.y) / step;
        for (let j = Math.max(0, Math.ceil(v - r)); j <= Math.min(side - 1, v + r); j++)
          for (let i = Math.max(0, Math.ceil(u - r)); i <= Math.min(side - 1, u + r); i++) {
            const a = strength * (1 - ((i - u) ** 2 + (j - v) ** 2) / (r * r)) ** 1.5;
            const p = j * side + i;
            cloud[p] = Math.max(cloud[p], Math.round(255 * a));
          }
      }
    }
  if (!found) throw Error("Missing Kaer Morhen fog emitters");
  const data = Buffer.alloc(side * side * 4);
  for (let p = 0; p < side * side; p++) {
    data[4 * p + 1] = warm[p];
    data[4 * p + 3] = cloud[p];
  }
  return data;
}
