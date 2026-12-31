import { sector } from "../../placements.mjs";
import { effectPaths, inside } from "../../habitats.mjs";
import sharp from "sharp";
import { readResource } from "../../../extract/cr2w.ts";

export function areas(game, region) {
  const { chunks } = readResource(game, region.dir + "global_ambient_fx/area_fx.w2l");
  const zones = chunks
    .filter((c) => c.className === "CTriggerAreaComponent")
    .map((c) => ({
      effect: chunks[c.parent].properties.effectName,
      points: c.properties.worldPoints,
    }));
  const low = zones.find((z) => z.effect === "fog_lowlands").points;
  const dust = zones.filter((z) => z.effect === "fog_dust_outdoor");
  return {
    low: (x, y) => inside(low, x, y),
    dust: (x, y) => dust.some((z) => inside(z.points, x, y)),
  };
}

export const dead = /\/(?:dry_tree_[^/]+|dry_bush_med|dry_bush_cluster_slim)\.srt$/;
export const groundPlants =
  /\/(?:rock_small_a|artemisia|weed_dry_high|marsh_dry_tall(?:_bend)?|marsh_dry_lying|marsh_dry_med|marsh_tall|cattail_fresh)\.srt$/;

export function canopyFilter(game, region) {
  const { low } = areas(game, region);
  return (path, x, y) => !dead.test(path) || !low(x, y);
}

// Sample the player triggers in world space so one view can span several areas.
export async function atmosphere({ game, region, inventory }) {
  const { low, dust } = areas(game, region);
  const fx = readResource(game, region.dir + "global_ambient_fx/area_fx.w2l").chunks.find(
    (c) => c.className === "CSectorData",
  );
  const paths = effectPaths(game);
  const sources = sector(fx, paths, 10).filter(({ path }) =>
    path?.endsWith("/p_fog_rolling_large_area.w2p"),
  );
  const side = 256;
  const data = Buffer.alloc(side * side * 4);
  const step = region.size / side;
  const mark = (x, y, k, r) => {
    const u = (x - region.x) / step - 0.5,
      v = side - 0.5 - (y - region.y) / step;
    for (let j = Math.max(0, Math.floor(v - r)); j <= Math.min(side - 1, v + r); j++)
      for (let i = Math.max(0, Math.floor(u - r)); i <= Math.min(side - 1, u + r); i++) {
        const at = 4 * (i + j * side) + k;
        data[at] = Math.max(
          data[at],
          Math.round(255 * (1 - ((i - u) ** 2 + (j - v) ** 2) / (r * r))),
        );
      }
  };
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) {
      const x = region.x + (i + 0.5) * step,
        y = region.y + (side - j - 0.5) * step;
      const p = (j * side + i) * 4;
      data[p] = low(x, y) ? 255 : 0;
      data[p + 1] = dust(x, y) ? 255 : 0;
    }
  // Reeds and deadwood trace wet ground more closely than the much larger fog volume.
  for (const { name, instances } of inventory)
    if (/^(marsh_|dry_tree_|cattail_)/.test(name))
      for (const [, x, y, z] of instances) if (z < 1.4) mark(x, y, 2, 3);
  for (const { matrix: m } of sources) mark(m[9], m[10], 3, 6);
  for (const layer of ["intro_battle/waterfall.w2l", "mq0003_well_area/waterfall.w2l"]) {
    for (const chunk of readResource(game, region.dir + layer).chunks) {
      if (chunk.className !== "CSectorData") continue;
      for (const { path, matrix: m } of sector(chunk, paths, 10)) {
        if (path?.endsWith("/p_mist_subuv_larger.w2p")) mark(m[9], m[10], 3, 3);
        if (path?.endsWith("/p_mist_subuv.w2p")) mark(m[9], m[10], 3, 2);
      }
    }
  }
  const rgb = await sharp(data, { raw: { width: side, height: side, channels: 4 } })
    .removeAlpha()
    .raw()
    .toBuffer();
  const colour = await sharp(rgb, { raw: { width: side, height: side, channels: 3 } })
    .blur(1.2)
    .raw()
    .toBuffer();
  for (let p = 0; p < side * side; p++)
    for (let c = 0; c < 3; c++) data[p * 4 + c] = colour[p * 3 + c];
  return data;
}
