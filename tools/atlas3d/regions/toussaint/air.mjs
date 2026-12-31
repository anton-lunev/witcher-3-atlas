// The game's own weather: camera triggers for dust and lowland fog, and the spray and mist emitters.
import sharp from "sharp";
import { effectPaths, inside } from "../../habitats.mjs";
import { readResource } from "../../../extract/cr2w.ts";
import { sector } from "../../placements.mjs";
import { foliage } from "../../plants.mjs";

const SIDE = 256;
const TRIGGERS = ["fx/dust_particles/camera", "fx/meadows/camera", "fx/meadows/gossamer"];
const MIST =
  /\/(?:p_mist(?:_subuv)?|waterfall_mist_large|fog_over_water_small|q702_fog|p_waterfall_splash(?:_larger)?|bob_river_waterfall_splash)\.w2p$/;
const INSIDE = /cave|dungeon|interior|cellar|underwater|theatre|main\/solid/;

function zones(game, dir) {
  return TRIGGERS.flatMap((name) => {
    const { chunks } = readResource(game, dir + name + ".w2l");
    return chunks
      .filter((c) => c.className === "CTriggerAreaComponent")
      .map((c) => ({
        effect: chunks[c.parent].properties.effectName,
        points: c.properties.worldPoints,
      }));
  });
}

function emitters(game, dir) {
  const paths = effectPaths(game);
  const found = [];
  for (const { entry } of game.list(".w2l")) {
    const file = entry.path;
    if (!file.startsWith(dir) || file.includes("/quests/") || INSIDE.test(file)) continue;
    for (const c of readResource(game, file).chunks)
      if (c.className === "CSectorData")
        for (const { path, matrix } of sector(c, paths, 10))
          if (path && MIST.test(path)) found.push([matrix[9], matrix[10], path]);
  }
  return found;
}

export async function atmosphere({ game, region }) {
  const step = region.size / SIDE;
  const layers = Array.from({ length: 4 }, () => new Float32Array(SIDE ** 2));
  const [fog, dust, wet, mist] = layers;
  const areas = zones(game, region.dir);
  const column = (x) => (x - region.x) / step - 0.5,
    row = (y) => SIDE - 0.5 - (y - region.y) / step;
  for (let at = 0; at < SIDE ** 2; at++) {
    const x = region.x + ((at % SIDE) + 0.5) * step,
      y = region.y + (SIDE - Math.floor(at / SIDE) - 0.5) * step;
    for (const { effect, points } of areas) {
      if (!inside(points, x, y)) continue;
      if (effect.startsWith("fog")) fog[at] = 255;
      else dust[at] = Math.max(dust[at], effect.startsWith("bob_dust") ? 215 : 255);
    }
  }
  const mark = (layer, x, y, radius, strength, add) => {
    const u = column(x),
      v = row(y);
    for (let j = Math.ceil(v - radius); j <= v + radius; j++)
      for (let i = Math.ceil(u - radius); i <= u + radius; i++) {
        if (i < 0 || j < 0 || i >= SIDE || j >= SIDE) continue;
        const near = strength * (1 - ((i - u) ** 2 + (j - v) ** 2) / radius ** 2);
        if (near <= 0) continue;
        const at = j * SIDE + i;
        layer[at] = add ? Math.min(255, layer[at] + near) : Math.max(layer[at], near);
      }
  };
  // Drowned trees and the reeds inside the fog trace the mires. Reeds also line the clear rivers.
  const misty = areas.filter(({ effect }) => effect.startsWith("fog"));
  for (const [path, x, y, z] of foliage(game, readResource, region.dir)) {
    if (z > 5.5) continue;
    if (/\/dry_tree_(?!branch)/.test(path)) mark(wet, x, y, 1.6, 42, true);
    else if (path.includes("/grass_marsh/") && misty.some(({ points }) => inside(points, x, y)))
      mark(wet, x, y, 1.4, 6, true);
  }
  for (const [x, y] of emitters(game, region.dir)) mark(mist, x, y, 2.2, 215, false);
  const data = Buffer.alloc(SIDE ** 2 * 4);
  for (const [k, layer] of layers.entries()) {
    const soft = await sharp(Buffer.from(Uint8Array.from(layer)), {
      raw: { width: SIDE, height: SIDE, channels: 1 },
    })
      .blur(k === 3 ? 0.5 : 1.1)
      .extractChannel(0)
      .raw()
      .toBuffer();
    for (let at = 0; at < SIDE ** 2; at++) data[4 * at + k] = soft[at];
  }
  return data;
}
