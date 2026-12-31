import { levelPaving } from "./vizima/garden.mjs";
export {
  buried,
  canopyFilter,
  groundCover,
  material,
  paint,
  plants,
  readPlant,
} from "./vizima/garden.mjs";
export { atmosphere } from "./vizima/air.mjs";

// The ground outside the palace is flat at exactly 0 m, so a sea at that level would flood it. The
// authored water volumes float or lie underground. The fountain carries its own water.
export const water = false;

export const exclude = (path) =>
  // These panes and this hull only cast shadows. The visible glass has the same transforms.
  /\/wyzima_castle\/wyzima_castle_(?:window_[^/]*_)?shadow\.w2mesh$/.test(path) ||
  // The chains run on through the vaults and would stand on the roofs as spikes.
  /\/chain_long\.w2mesh$/.test(path) ||
  // A see-through web drawn opaque is a black lump.
  /\/cobweb_large\.w2mesh$/.test(path);

// Overrides the shared placement filter: true keeps an object, false drops it.
export function placed({ path, m }) {
  // The shared name filter takes these for room volumes. They are the throne room walls and tables.
  if (/\/(?:wyzima_castle_interior_shell|kaer_morhen_triss_interior_table)\.w2mesh$/.test(path))
    return true;
  // A carpet stretched to 8 times its size lies over the roof of Yennefer's rooms to block light.
  if (/\/carpet_a\.w2mesh$/.test(path) && Math.hypot(m[0], m[1], m[2]) > 4) return false;
  return undefined;
}

// 920 records in all, so they need no thinning. The courtyard hedges are drawn as models.
export const treeSpacing = 1;

// The world borrows Skellige's ground materials. Its snow would lie beside the study in summer.
export function refine({ region, elevations, rgb }) {
  levelPaving({ region, elevations });
  const grass = rgb.subarray(0, 3);
  for (let i = 0; i < rgb.length; i += 3)
    if (Math.min(rgb[i], rgb[i + 1], rgb[i + 2]) > 195) rgb.set(grass, i);
}
