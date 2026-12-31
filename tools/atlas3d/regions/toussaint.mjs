import { writeLakes } from "./toussaint/lakes.mjs";

// The great lake stands at 0 m and smaller ones up to 164 m. The rivers come in as their own meshes.
export const water = { grid: true };
export const refine = ({ game, region, elevations }) => writeLakes(game, region, elevations);

// Reserve 104 KiB for reused cavern walls, stairs and the stone catacomb entrances.
export const geometryMiB = 51 + 104 / 1024;
export const caveShell =
  /^bob_(?:catacombs_entrance_01|cave_(?:(?:rock_)?wall_\w+|ceiling_\w+|ground_plane|terrain_(?:stairs_[abc]|small_hillock_[ab]|tunnel|circle)))$/;

const RIVER =
  /\/fx\/environment\/water\/|\/(?:druids_water|dawnestate_fountain_reflective_waterplane|bob_large_puddle)\.w2mesh$/;
export const keep = ({ path }) => RIVER.test(path);

// Rooms furnished as one mesh, and hand-sized goods that no aerial view resolves.
const INDOORS =
  /\/(?:rich_generic_int_set|poor_generic_interior_sets|palace_interiors)\/|\/architecture\/[^.]*\/interiors?\/|\/(?:food|plates|books|sketches|paper|paintings|clothing|shoes|armor|corpses|curtains|carpets|jars|alchemy|jewell?ery|weapons|hunter)\//;
// Hulls drawn into shadow maps only, collision shapes, and level design stand-ins.
const HELPER =
  /_shadow(?:mesh|s)?\.w2mesh$|_long_?shadow\.|_coll\.w2mesh$|\/background_b\.w2mesh$|_distance_block\.w2mesh$|spidereweb|cobweb/;
export const exclude = (path) =>
  INDOORS.test(path) || HELPER.test(path) || path.includes("/grey_box_blockout/");

const LANDMARK =
  /\/architecture\/(?:palace|custom_buildings|castle_[^/]+|cockatrice_inn|tournament|elven_ruins|bob_ruins_set|harbour|walls|vineyards|broken_bridge)\//;
const TOWN =
  /\/architecture\/(?:houses|streets_elements|wooden_parts|fantasy_wunderland|monastery|crypt)\//;
const OUTDOOR =
  /\/(?:flags_banners|signboards|traders|street_trader|market_stand[^/]*|rag_wawing|merchant_ship|ships|boats?|harbour_props|statues?|[^/]*_statue[s]?|gravestones|mesh_hedera[^/]*|mesh_foliage|creeper|bounty_board|winery|farmer|vehicles|fountains?)\//;
const INNER =
  /inner_walls|interior|_int[_./]|int_deco|basement|cellar|catacomb|crypt|vault|cave|loot/;
export const priority = (path, items) => {
  if (caveShell.test(items[0].name)) return 1e7;
  const inside = items.filter(({ file }) => INNER.test(file)).length / items.length;
  if (/bridge|roof|road_sign|windmill|signboard|house_.*wall/.test(path)) return 3e7;
  if (inside > 0.95 || /_int_|interior/.test(path)) return -2e7;
  if (RIVER.test(path) || path.endsWith(".srt")) return 4e7;
  if (LANDMARK.test(path)) return 3e7;
  if (TOWN.test(path)) return 2e7;
  if (OUTDOOR.test(path)) return 1.5e7;
  if (/\/furniture\/|candle|\/toys\/|\/misc\//.test(path)) return -1e7;
  return /\/terrain_surroundings\/|\/rock_cliff/.test(path) ? 1e7 : 0;
};

export { materials, parse, flats, slice } from "./toussaint/materials.mjs";
export { buried } from "./toussaint/visible.mjs";
export { material, plants, readPlant } from "./toussaint/flowers.mjs";
export { groundCover } from "./toussaint/ground.mjs";
export { atmosphere } from "./toussaint/air.mjs";
export { markRivers } from "./toussaint/rivers.mjs";
