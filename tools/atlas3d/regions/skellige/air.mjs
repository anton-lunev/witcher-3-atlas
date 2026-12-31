import { readResource } from "../../../extract/cr2w.ts";
import { atmosphere, effectPaths } from "../../habitats.mjs";
import { sector } from "../../placements.mjs";
import { relief } from "./ground.mjs";

// Standing emitters by reach in metres and strength. Quest scenes and interiors stay out.
const emitters = [
  [/\/p_mist_subuv(?:_larger)?\.w2p$/, 42, 255],
  [/\/p_mist_ragnar_hot_springs\.w2p$/, 48, 255],
  [/\/p_steam_line\.w2p$/, 38, 215],
  [/\/clouds_over_skellige_valley\.w2p$/, 130, 120],
  [/\/clouds_over_skellige_mountain\.w2p$/, 170, 165],
];
const staged = /\/(?:quests|living_world|[^/]*interiors?|caves|underground)\//;

function crossings(points, y) {
  const at = [];
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i],
      b = points[j];
    if (a.Y > y !== b.Y > y) at.push(a.X + ((b.X - a.X) * (y - a.Y)) / (b.Y - a.Y));
  }
  return at.sort((a, b) => a - b);
}

export function skelligeAir({ game, region }, snow) {
  const ground = relief(game, region);
  const paths = effectPaths(game);
  function paint({ planes, mark, side, step }) {
    const { chunks } = readResource(game, region.dir + "global_ambient_fx/area_fx.w2l");
    for (const c of chunks) {
      if (c.className !== "CTriggerAreaComponent") continue;
      const effect = chunks[c.parent].properties.effectName;
      if (effect !== "snow_dust" && effect !== "dust_outdoor") continue;
      for (let j = 0; j < side; j++) {
        const at = crossings(c.properties.worldPoints, region.y + (side - j - 0.5) * step);
        for (let k = 0; k + 1 < at.length; k += 2)
          for (
            let i = Math.max(0, Math.ceil((at[k] - region.x) / step - 0.5));
            i < side && region.x + (i + 0.5) * step < at[k + 1];
            i++
          ) {
            const p = j * side + i;
            if (effect === "dust_outdoor") planes[1][p] = 150;
            // The triggers span whole valleys. Only the snow in them has powder to lift.
            else planes[3][p] = Math.max(planes[3][p], Math.round(95 * snow[p]));
          }
      }
    }
    for (const { entry } of game.list(".w2l")) {
      if (!entry.path.startsWith(region.dir) || staged.test(entry.path)) continue;
      for (const c of readResource(game, entry.path).chunks) {
        if (c.className !== "CSectorData") continue;
        for (const { path, matrix: m } of sector(c, paths, 10)) {
          const kind = path && emitters.find(([name]) => name.test(path));
          if (kind && m[11] > ground(m[9], m[10]) - 6) mark(m[9], m[10], 3, kind[1], kind[2]);
        }
      }
    }
  }
  return atmosphere({ game, region }, { layers: [], paint });
}
