import { writeFileSync } from "node:fs";
import { readResource } from "../../extract/cr2w.ts";
import { fnv1a64 } from "../../extract/textures.ts";
import { sector } from "../placements.mjs";
import { BALD_MOUNTAIN_OAK } from "../plants.mjs";
import { relief } from "./skellige/ground.mjs";
import { slopes } from "./velen-novigrad/ground.mjs";
import { waterGrid } from "./velen-novigrad/water.mjs";
export { readPlant, material } from "./white-orchard.mjs";
export { atmosphere } from "./velen-novigrad/air.mjs";
export { groundCover, paint } from "./velen-novigrad/ground.mjs";
export { canopyFilter, plants } from "./velen-novigrad/plants.mjs";

export const landmarkTree = (path) => path === BALD_MOUNTAIN_OAK;
export const fullDetail = (name) => name.startsWith("lessun_root_");

// Placement rules for Velen and Novigrad.
let game, world, heights;
let mouths;
const boxes = new Map();
const N = 1024;

export function prepare(context) {
  ({ game, world } = context);
  mouths = ["game/hub_pins/novigrad.w2em", "dlc/ep1/data/game/hub_pins/novigrad.w2em"]
    .filter((file) => game.find(file))
    .flatMap((file) => readResource(game, file).chunks[0].properties.mappinsInfo)
    .filter((pin) => pin.entityType === "Entrance")
    .map(({ entityPosition: { X, Y } }) => [X, Y]);
  // The Lynx and Griffin treasure hunts have their own entrance layers but no discovery pins.
  mouths.push([422, 2253], [1281, -306]);
  heights = new Float32Array((N + 1) ** 2);
  const { dir, count, res, low, high } = world;
  const extent = count * res;
  const index = (n) => Math.min(extent - 1, Math.floor((n * extent) / N));
  const tiles = new Map();
  for (let j = 0; j <= N; j++)
    for (let i = 0; i <= N; i++) {
      const x = index(i),
        y = index(j);
      const key = Math.floor(y / res) + "_x_" + Math.floor(x / res);
      if (!tiles.has(key))
        tiles.set(
          key,
          Buffer.from(
            game.read(dir + "terrain_tiles/tile_" + key + "_res" + res + ".w2ter.1.buffer"),
          ),
        );
      const v = tiles.get(key).readUInt16LE(2 * ((y % res) * res + (x % res)));
      heights[j * (N + 1) + i] = low + ((high - low) * v) / 65535;
    }
}

const mouthShell =
  /^cave_(?:ceiling_[acd]|niche_a|wall_(?:big(?:_no_floor)?|block_a|column_a|long(?:_no_floor)?|small(?:_b)?)|ground_(?:grass_rocks|mossygrass_green|(?:small_)?mud_pebbles|mount_gravel))$/;

// This den lives outside the base world's layer tree. Reuse its existing rock and wall models.
export function addPlacements(groups) {
  const file = "dlc/ep1/levels/novigrad/locations/poi/monster_den_endregia/cave.w2l";
  if (!game.find(file)) return;
  const paths = new Map();
  for (const [path, items] of Object.entries(groups)) {
    const { name } = items[0];
    if (mouthShell.test(name) || /^rock_cliff_[a-h]$/.test(name))
      paths.set(fnv1a64(Buffer.from(path.replaceAll("/", "\\"))), path);
  }
  for (const chunk of readResource(game, file).chunks) {
    if (chunk.className !== "CSectorData") continue;
    for (const { path, matrix: m } of sector(chunk, paths, 1)) {
      if (path && nearMouth(m)) groups[path].push({ file, name: groups[path][0].name, path, m });
    }
  }
}

const nearMouth = (m) => mouths.some(([x, y]) => (m[9] - x) ** 2 + (m[10] - y) ** 2 <= 18 ** 2);

const mountain = "nml_surface/q111_imlerith/";
const arena = mountain + "corrupted_tree_arena/arena_deco.w2l";
const shrine = new Set([
  mountain + "physics.w2l",
  mountain + "pagan_shrine/blockout.w2l",
  mountain + "bg_orgy/fx_outside.w2l",
]);
const offering = ({ file, name, m }) =>
  shrine.has(file) && m[11] > 70 && /^(?:candle_|wax_pile$|stick_medium$)/.test(name);

export const keepSmallPart = offering;

export function keep({ name, file, m }) {
  // The summit uses cave root meshes outdoors. The same meshes also line tunnels below it.
  if (file === arena && name.startsWith("cave_roots_")) return true;
  if (offering({ name, file, m })) return true;
  if (file.endsWith("/lynx_dungeon_entrance.w2l")) return !name.includes("proxy");
  if (file.endsWith("/griffon_dungeon_entrance.w2l") && name.startsWith("rock_cliff_")) return true;
  if (!mouthShell.test(name)) return false;
  return nearMouth(m);
}

// These brick slices are identical to standalone textures already on the sheet.
const brick = {
  "red_brick.texarray#1": "red_brick",
  "red_brick.texarray#2": "poor_red_brick",
  "red_brick.texarray#3": "destroyed_red_brick",
  "dark_messy_brick.texarray#0": "dark_messy_brick",
  "dark_messy_brick.texarray#1": "dark_messy_brick_broken",
};

export function slice(surface, green, slices) {
  if (surface.endsWith("/cave_cailing.texarray")) return surface + "#0";
  const key = surface + "#" + Math.min(slices() - 1, Math.round(green / 16));
  const shared = brick[key.slice(key.lastIndexOf("/") + 1)];
  return shared ? "environment/textures_tileable/brick/" + shared + ".xbm" : key;
}

// The lowest ground around a placement, so an object in a slope or a cliff face stays.
function groundBelow(x, y) {
  const u = Math.round(((x - world.x) / world.size) * N),
    v = Math.round(((y - world.y) / world.size) * N);
  let z = Infinity;
  for (let j = Math.max(0, v - 1); j <= Math.min(N, v + 1); j++)
    for (let i = Math.max(0, u - 1); i <= Math.min(N, u + 1); i++)
      z = Math.min(z, heights[j * (N + 1) + i]);
  return z;
}
function top(path, m) {
  if (!boxes.has(path)) {
    const box = path.endsWith(".w2mesh")
      ? readResource(game, path).chunks[0].properties.boundingBox
      : undefined;
    boxes.set(path, box);
  }
  const box = boxes.get(path);
  if (!box) return m[11] + 3;
  const reach = (k, axis) => Math.max(m[k] * box.Min[axis], m[k] * box.Max[axis]);
  return m[11] + reach(2, "X") + reach(5, "Y") + reach(8, "Z");
}

const INDOORS =
  /interr?ior|(?:^|[/_])int(?:[/_.]|$)|[/_](?:basement|cellar|sewers?|dungeon|secret_room)/;
const SHELL = /wall|window|door|roof|exterior|_ext|tower|gate|stair/;
const ROOM_SET =
  /\/decoration_sets\/houses\/|\/(?:books|candles|alchemy_assets|spiderweb|pillow|carpets)\//;

export function omit(path, { file, name, m }) {
  if (keep({ file, name, m })) return;
  if (ROOM_SET.test(path)) return "room furnishing";
  if (/_(?:int|inter|ns)(?:_|$)|interior|_room(?:_|\d|$)/.test(name)) return "interior mesh";
  if (/^communities\//.test(file)) return "character prop";
  if (INDOORS.test(file) && !(path.includes("/architecture/") && SHELL.test(name)))
    return "interior layer";
  if (top(path, m) < groundBelow(m[9], m[10]) - 1) return "under the ground";
}

const LANDMARK =
  /\/(?:temple_of_internal_fire|temple_island_bridge|baron_castle|novigrad_city_walls|lighthouse|oxenfurt|white_bridge|popiel_tower|witch_houses|bathhouse|theatre|bridge_gate|novigrad_street_assets|main_square|windmill)\//;

const UNDERGROUND = /\/(?:sewers|cellar|basement|crypt|kaer_morhen_interior)\//;

// Landmarks, then the bodies of buildings and ships, so no storey goes missing.
// Loose detail follows, ranked by the surface it shows per KiB it costs.
// Reserve room for passages, the full oak and the ritual site without evicting city detail.
export const geometryMiB = 66 + (280 + 615 + 159) / 1024;
export function priority(path, items) {
  if (
    /^(?:cave_roots_|witches_ear_string_|drakkar_chest$|old_chest_muddy_container$|pile_of_nml_clothes$|barrel_broken_d$|stick_medium$|candle_|wax_pile$)/.test(
      items[0].name,
    ) &&
    items.some(({ file }) => file.startsWith(mountain))
  )
    return 2e7;
  if (mouthShell.test(items[0].name)) return 2e7;
  if (LANDMARK.test(path)) return 2e7;
  if (!path.endsWith(".w2mesh")) return 1.5e7;
  const { boundingBox: box, cookedData } = readResource(game, path).chunks[0].properties;
  const sides = ["X", "Y", "Z"].map((k) => box.Max[k] - box.Min[k]).sort((a, b) => b - a);
  const built = /\/(?:architecture|ships)\//.test(path);
  if (built && !UNDERGROUND.test(path)) {
    if (sides[0] >= 2.5) return 1.5e7;
    // Open frames would leave holes in the walls.
    if (/window|door|shutter|gate/.test(path)) return 1.2e7;
    return 1.1e7;
  }
  if (/board_adv|bee_?hive|gravestone|elven_grave/.test(path)) return 1.1e7;
  const chunks = Buffer.from(cookedData?.renderChunks ?? []);
  let bytes = 48 * items.length;
  for (let i = 1; i + 37 <= chunks.length; i += 37)
    if (chunks[i + 35] & 1 && chunks[i + 36] === chunks[36 + 1])
      bytes += 12 * chunks.readUInt16LE(i + 27) + 2 * chunks.readUInt32LE(i + 29);
  const density = (items.length * sides[0] * sides[1]) / (bytes / 1024);
  if (UNDERGROUND.test(path)) return -1e8;
  return 4e5 * Math.max(0, Math.log2(density) + 8);
}

export const water = { grid: true };
export function refine({ game, region, elevations, rgb, inventory }) {
  const height = relief(game, region);
  const oak = inventory.find(({ name }) => name === "querqus_deform_bald")?.instances[0];
  for (const { name, instances } of inventory) {
    if (!/^(old_chest|stick_medium|pile_of_nml_clothes|place_of_power_centerstone)$/.test(name))
      continue;
    for (const [file, x, y] of instances) {
      if (name === "place_of_power_centerstone") {
        if (!oak || Math.hypot(x - oak[1], y - oak[2]) > 100) continue;
      } else if (file !== "gameplay/loot/unique/q111.w2l" && file !== mountain + "physics.w2l")
        continue;
      // Fit the renderer's triangle to the native ground at the prop, keeping its transform intact.
      const u = ((x - region.x) / region.size) * 2048;
      const v = ((y - region.y) / region.size) * 2048;
      const start = Math.floor(v) * 2049 + Math.floor(u);
      const a = u % 1,
        b = v % 1;
      const corners = [start, start + (a >= b ? 1 : 2049), start + 2050];
      const weights = [1 - Math.max(a, b), Math.abs(a - b), Math.min(a, b)];
      const sampled = corners.reduce((z, c, i) => z + elevations[c] * weights[i], 0);
      const delta = (height(x, y) - sampled) / weights.reduce((s, w) => s + w * w, 0);
      for (const [i, c] of corners.entries()) elevations[c] += delta * weights[i];
    }
  }
  slopes(game, region, elevations, rgb);
  writeFileSync(region.folder + "water.f32", waterGrid(game, region, elevations));
}
