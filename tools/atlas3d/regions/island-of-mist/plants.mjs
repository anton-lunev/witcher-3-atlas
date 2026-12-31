import { plantGroups } from "../../plants.mjs";
import { relief } from "../skellige/ground.mjs";

export const wet =
  /\/(?:marsh_dry_(?:tall|tall_bend|lying|med|brok|big)|marsh_clump|cattail_dry|water_furry_bend)\.srt$/;
const wood = /\/dry_(?:tree_(?:branch[^/]*|big_break|big_slope)|bush_cluster_(?:v|slim))\.srt$/;
// Distance between the clumps kept as models, in metres. The rest shows in the ground cover.
const thinned = [
  [/\/artemisia\.srt$/, 5],
  [/\/dry_high\.srt$/, 4.5],
  [/\/low_flowering\.srt$/, 4],
  [/\/rock_small_c\.srt$/, 6],
];
const whole = /\/(?:fern_dry|rock_big_set_[abc])\.srt$/;

// Placed as models of their own.
export function canopyFilter() {
  return (path) => !wood.test(path);
}

export function plants(game, readResource, world) {
  const taken = new Set();
  const groups = plantGroups(game, readResource, world, (path, x, y) => {
    if (wet.test(path) || wood.test(path) || whole.test(path)) return true;
    const gap = thinned.find(([name]) => name.test(path))?.[1];
    if (!gap) return false;
    const key = path + Math.floor(x / gap) + ":" + Math.floor(y / gap);
    if (taken.has(key)) return false;
    taken.add(key);
    return true;
  });
  const height = relief(game, world);
  for (const [path, items] of Object.entries(groups)) {
    const soaked = wet.test(path);
    groups[path] = items.filter(({ m }) => {
      const z = height(m[9], m[10]);
      // Reeds stand in the shallows. Other records far from the surface belong to the caves.
      if (soaked ? z < -0.9 || Math.abs(z - m[11]) > 1.2 : z < 0.04 || Math.abs(z - m[11]) > 0.8)
        return false;
      m[11] = Math.min(m[11], z) - 0.025;
      return true;
    });
    if (!groups[path].length) delete groups[path];
  }
  return groups;
}
