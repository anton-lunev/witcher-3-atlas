import { plantGroups } from "../../plants.mjs";
import { relief } from "../skellige/ground.mjs";
import { SIDE, bog, census, crops, deadBush, deadwood, reeds } from "./ecology.mjs";

const wheat = /\/dry_high\.srt$/;
const trunk = /\/dry_forest\/dry_tree_(?:med|big)[^/]*\.srt$/;
const boulder = /\/rock_big_set_[abc]\.srt$/;

const SLIM = "environment/vegetation/trees/dry_forest/dry_tree_med_slim.srt";

// The top of the bounding box in the SpeedTree header.
function top(game, path) {
  const data = Buffer.from(game.read(path));
  return data.readFloatLE(data.indexOf("SRT 07") + 40);
}

// The bog keeps every authored dead tree. Elsewhere one plant per grid square is enough,
// and the slimmest dead tree, scaled to the authored height, stands in for the heavy ones.
export function plants(game, readResource, world) {
  const swamp = bog(game, world);
  const height = relief(game, world);
  const fields = census(game, world).wheat;
  const taken = new Set();
  function first(kind, x, y, step) {
    const key = kind + ":" + Math.floor(x / step) + ":" + Math.floor(y / step);
    if (taken.has(key)) return false;
    taken.add(key);
    return true;
  }
  const cell = (x, y) =>
    Math.floor(((y - world.y) / world.size) * SIDE) * SIDE +
    Math.floor(((x - world.x) / world.size) * SIDE);
  const groups = plantGroups(game, readResource, world, (path, x, y, scale) => {
    // Some authored bushes were scaled down to nothing.
    if (!(scale > 0)) return false;
    if (deadwood.test(path) && swamp(x, y)) return true;
    if (crops.test(path)) return true;
    if (trunk.test(path)) return first("trunk", x, y, 20);
    if (deadBush.test(path)) return first("bush", x, y, 16);
    if (reeds.test(path)) return first("reed", x, y, swamp(x, y) ? 2.4 : 6);
    if (boulder.test(path)) return scale >= 0.8 && first("rock", x, y, 20);
    return wheat.test(path) && scale >= 1 && fields[cell(x, y)] >= 40 && first("dry", x, y, 3.2);
  });
  const slim = top(game, SLIM);
  for (const [path, items] of Object.entries(groups)) {
    if (!trunk.test(path) || path === SLIM) continue;
    const ratio = top(game, path) / slim;
    groups[path] = items.filter((item) => {
      const { m } = item;
      if (swamp(m[9], m[10])) return true;
      const scaled = m.map((v, k) => (k < 9 ? v * ratio : v));
      (groups[SLIM] ??= []).push({ ...item, name: "dry_tree_med_slim", path: SLIM, m: scaled });
      return false;
    });
  }
  // The refined ground splits each square along its diagonal, with coarser rounding at the corners.
  const step = world.size / 2048;
  function corner(i, j) {
    const unit = i % 4 || j % 4 ? 100 : 10;
    return Math.round(height(world.x + i * step, world.y + j * step) * unit) / unit;
  }
  function ground(x, y) {
    const u = (x - world.x) / step,
      v = (y - world.y) / step;
    const i = Math.floor(u),
      j = Math.floor(v),
      a = u - i,
      b = v - j;
    return (
      (1 - Math.max(a, b)) * corner(i, j) +
      Math.min(a, b) * corner(i + 1, j + 1) +
      Math.abs(a - b) * (a > b ? corner(i + 1, j) : corner(i, j + 1))
    );
  }
  for (const [path, items] of Object.entries(groups)) {
    const wet = reeds.test(path) || deadwood.test(path);
    groups[path] = items.filter(({ m }) => {
      const z = ground(m[9], m[10]);
      if (z < (wet ? -0.9 : 0.04) || Math.abs(z - m[11]) > (wet ? 1.6 : 0.9)) return false;
      m[11] = (wet ? Math.min(m[11], z + 0.3) : z) - 0.025;
      return true;
    });
    if (!groups[path].length) delete groups[path];
  }
  return groups;
}

// The canopy would draw dead trees as bare poles and dead bushes as green shrubs.
export function canopyFilter() {
  return (path) => !deadwood.test(path);
}
