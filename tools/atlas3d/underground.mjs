import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isBuilding, plansOf } from "../../src/interiors/plans.ts";
import { distanceToPolygon } from "../../src/interiors/model.ts";
import { hiddenAtStart, hiddenLayerGroups } from "../extract/collectibles.ts";
import { readResource } from "../extract/cr2w.ts";
import { openGame } from "../extract/game.ts";
import { reader } from "./model.mjs";
import { placements } from "./placements.mjs";
import { world } from "./world.mjs";

const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const underground =
  /cave|dungeon|crypt|mine|grot|tunnel|sewer|prison|cellar|basement|underg|catacomb|tomb|elven|interior|ruin|temple|laborat|quarry|vault|cavern|dwarf|kaer_trold|hideout|den_|well|tumulus|elf|burrow|lair|subterr|mansion|villa_|auction_house|moonshine/;
const solid =
  /ground|floor|wall|clif|terrain|dirt|pavement|ledge|balustrade|rock_(?:solid|pack|cliff)|arch|column|pillar|platform|beam|support|stair|step|post|ladder|bridge|fence|door|gate|grate|barrel|crate|chest|box_wood|plank|walkway|ramp|passage|corridor|cave_niche|tunnel|sewer|stalagmite|prison_bars|coffin|sarcophag|altar|pedestal|statue|slab|foundation|cellar_mod|boulder|masonry|scaffold|rail/;
const skip =
  /invisible|collision|collider|_coll\b|blocker|blockout|proxy|volume|shadow|occlud|ceiling|(?:^|_)roof(?:_|$)|(?:^|_)hanging|stalactite|decal|interior_window|_plane|debris|cobweb|puddle|moss_large|^fx_|leaf|grass_bush|torch|brazier|candle|curtain|tapestry|carpet|light_shaft/;
const housePart =
  /floor|wall|stair|beam|platform|door|frame|interior|pillar|column|ladder|plank|wooden|house|f[0-9](?:_|$)|room|support|partition|railing|fireplace|hearth|_int_|_int$|_shell/;
const furniture =
  /(?:^|_)(?:bed|bedframe|counter|table|bench|cupboard|wardrobe|bookshelf|shelf|shelves|chair|stool|barrel|crate|chest)(?:_|$)/;
const below = /cave|dungeon|crypt|mine_|tunnel|sewer|q310_prison|catacomb|tomb|grotto/;
// Some freestanding interiors use an area trigger instead of a component attached to the shell.
const roomTrigger =
  /^(?:hindarsfjall_main_building|island_of_mist_hut|whitebridge_very_rich_maison|kaer_trolde_defense_post|kaer_trolde_port_building|sheepherd_settlement_building|spikeroog_village_building|larvik_building|skellige_blacksmith_house_outhouse|skellige_butcher_house|yennefers_room|novigrad_(?:herbalist_house|midget_forgers|favela_house|thatched_house|rich_stone_warehouse)|horse_racing_tent)/;
const vineyardRoom =
  /house|vineyard|inn|corvo_bianco|harbour|village|castel_ravello|settlement|tavern|shop|hut|^city_of_beauclair/;
const shipRooms = {
  ice_giant_island_giant_ship: /^ice_giant_ship_(?:beams|hull|planks)$/,
  sq202_yen_ship: /^merchant_ship_(?:interior|frame|openings|hull|hatch_door)/,
};
const tentLayers = {
  prolog_village_redanian_tent_01: "village/camp_redanian/",
  q501_nilfgaard_tent_01: "ice_giant_island/q501_eredin_decoration/501_nilfgaard_camp/",
  q501_nilfgaard_tent_02: "ice_giant_island/q501_eredin_decoration/501_nilfgaard_camp/",
};
const bucket = (x, y) => Math.floor(x / 16) + "," + Math.floor(y / 16);

function index(game, source, { id, dir }) {
  const region = read(join(source, "atlas.json")).regions.find((r) => r.id === id);
  const manifest = join(source, region.manifest);
  const interiors = read(manifest).files.interiors;
  const dirs = new Set();
  const houses = new Map();
  const ships = new Map();
  const camps = new Set();
  if (!interiors) return { floors: [], dirs, houses, ships, camps };
  const hidden = hiddenLayerGroups(game);
  const data = read(join(dirname(manifest), interiors));
  for (const { source } of data.interiors) {
    const dir = source.depotPath.match(/^dlc\/[^/]+\/levels\/[^/]+\//)?.[0];
    if (dir) dirs.add(dir);
  }
  const floors = [];
  for (const plan of plansOf(data)) {
    // Those triggers intersect only the end of a bridge support and the tip of a boulder.
    if (
      plan.id === "86959819-4BC199CC-1A13D884-3A164F5C" ||
      plan.id === "5CED8C29-4C58020A-2B4874BA-2036DFAF"
    )
      continue;
    // Quest ships still have mapped hold plans. Read only their own hulls at the authored pivots.
    if (
      isBuilding(plan) &&
      plan.floors.some((f) => /^(?:merchant_ship|hms_oxenfurt_tretogor)/.test(f.name))
    )
      for (const { source, position } of plan.interiors) {
        const path = source.depotPath;
        if (!path.includes("/quests/") && !hiddenAtStart(path, hidden)) continue;
        if (!ships.has(path)) ships.set(path, []);
        ships.get(path).push(position);
      }
    // The game ships trigger polygons and height bounds even for rooms without minimap art.
    for (const floor of plan.floors) {
      if (!isBuilding(plan)) {
        const source = plan.interiors[0].source.depotPath;
        // Broad gameplay and lighting volumes overlap separate playable rooms.
        if (
          !floor.image &&
          /\/(?:entity_lights|exploration|salt_mine\/gameplay)\.w2l$/.test(source)
        )
          continue;
        const camp = tentLayers[floor.name];
        if (camp) camps.add(dir + camp);
        floors.push({ plan: plan.id, floor, layer: camp });
        if (
          !roomTrigger.test(floor.name) &&
          !(
            id === "toussaint" &&
            (vineyardRoom.test(floor.name) || source.includes("/grandmas_house/"))
          )
        )
          continue;
      }
      const points = [...floor.footprint, ...plan.interiors.map((i) => i.position)];
      const xs = points.map((p) => p.x),
        ys = points.map((p) => p.y);
      const entry = { plan: plan.id, floor, interiors: plan.interiors };
      for (let x = Math.min(...xs) - 3; x < Math.max(...xs) + 19; x += 16)
        for (let y = Math.min(...ys) - 3; y < Math.max(...ys) + 19; y += 16) {
          const key = bucket(x, y);
          if (!houses.has(key)) houses.set(key, []);
          houses.get(key).push(entry);
        }
    }
  }
  return { floors, dirs, houses, ships, camps };
}

function atOrigin(m, p) {
  return Math.hypot(m[9] - p.x, m[10] - p.y, m[11] - p.z) < 0.12;
}

function isHousePart({ name, path, file }) {
  if (
    /^(?:windmill_base|tower_a_optimized(?:_entrance|_base|_detail)?|barn_stone_small_exterior|poor_loamwood_bottom_a|poor_loam_(?:floor|part|bottom)_\w+|rich_stone_warehouse_big_\w+)$/.test(
      name,
    )
  )
    return true;
  if (file.endsWith("/horse_racing.w2l") && isCampPart({ name })) return true;
  if (
    /^thatched_pigsty(?:_details)?$|^kaertro_inn_(?:guest_rooms_old|main_hall|stable_old)$/.test(
      name,
    )
  )
    return true;
  if (/^tretogor_(?:main_body|body_details)$|^hindarsfjall_main_building$/.test(name)) return true;
  // The Lofoten house and its interior are both placed in the tunnel layer.
  if (name.startsWith("broken_kaertro_house_med_side_old")) return true;
  if (/^merchant_ship_(?:hull|frame|interior|openings)/.test(name)) return true;
  if (/^merge(?:d)?_.*(?:basket|bottle|shelf|crate|deco_int)/.test(name)) return false;
  return (
    !below.test(file + " " + path) &&
    (furniture.test(name) ||
      (housePart.test(name) &&
        /\/architecture\/|\/buildings\/|\/decoration_sets\/houses\/|interior/.test(
          path + " " + file,
        )))
  );
}
function isUnderground({ name, path, file }) {
  if (file.includes("/castel_ravello/") && /^(?:bob_farm_ravello|bob_farm_01_wood)$/.test(name))
    return true;
  if (
    file.includes("/poi_cor_ww_3_abandoned_settlement/") &&
    /^bob_(?:plane_ground_rock|long_rock|long_curve_rock|square_rock|round_rock)/.test(name)
  )
    return true;
  if (
    /^(?:wyzima_castle|building_sketch)\//.test(file) &&
    /^(?:wyzima_castle_|visima_|garden_(?:building|floor)|throne_room_floor)/.test(name)
  )
    return true;
  if (
    file.endsWith("/auction_house.w2l") &&
    /^auction_house_(?:first|second|entrance|towers|balcony)/.test(name)
  )
    return true;
  if (
    file.startsWith("novigrad/bathhouse/") &&
    /^(?:bathhouse|bathouse|main_bath|bath_house|cellar_bathouse)/.test(name)
  )
    return true;
  if (file.endsWith("/hs11_island/shipwreck.w2l") && /^(?:torture_ship|int_prison_ship)/.test(name))
    return true;
  if (name === "flat_rock_low" && file.endsWith("/cave.w2l")) return true;
  return !name.includes("roof") && solid.test(name) && underground.test(file + " " + path);
}

function isShipPart({ name, file }) {
  return (
    (file.startsWith("ice_giant_island/giant_ship/") &&
      shipRooms.ice_giant_island_giant_ship.test(name)) ||
    (file.startsWith("ard_skellig/sq202_yen/ship_on_mountain/") &&
      shipRooms.sq202_yen_ship.test(name))
  );
}

function isCampPart({ name }) {
  return (
    /^(?:big_tent_wood_support|spiral_corridor_floor|int_pw_wall|entrance_wall_line|platform_|box_wood|old_chest)/.test(
      name,
    ) || furniture.test(name)
  );
}

// The surface reader splits vertices at UV seams. A position-only cutaway can share them.
function geometry(model) {
  const points = [],
    indices = [];
  const byPosition = new Map();
  const remap = model.points.map(([x, y, z]) => {
    const key = x + "," + y + "," + z;
    if (!byPosition.has(key)) byPosition.set(key, points.push([x / 100, y / 100, z / 100]) - 1);
    return byPosition.get(key);
  });
  for (let i = 0; i < model.indices.length; i += 3) {
    const a = remap[model.indices[i]],
      b = remap[model.indices[i + 1]],
      c = remap[model.indices[i + 2]];
    if (a !== b && b !== c && c !== a) indices.push(a, b, c);
  }
  return { name: model.name, points, indices };
}

function overlaps(item, box, floors, houses) {
  const { m, file } = item;
  const centre = m.slice(9);
  const reach = [0, 0, 0];
  for (const [i, axis] of ["X", "Y", "Z"].entries()) {
    const lo = box.Min[axis],
      hi = box.Max[axis];
    for (let j = 0; j < 3; j++) {
      const scale = m[3 * i + j];
      centre[j] += (hi + lo) * 0.5 * scale;
      reach[j] += (hi - lo) * 0.5 * Math.abs(scale);
    }
  }
  const [x, y, z] = centre;
  const radius = Math.hypot(reach[0], reach[1]);
  const plans = new Set();
  const dungeon = isUnderground(item);
  const ship = isShipPart(item);
  const camp = /\/(?:camp_redanian|501_nilfgaard_camp)\//.test(file);
  if (dungeon || camp || ship)
    for (const { plan, floor, layer } of floors) {
      if (ship && !shipRooms[floor.name]?.test(item.name)) continue;
      if (layer && !file.startsWith(layer)) continue;
      if (camp !== Boolean(tentLayers[floor.name])) continue;
      if (plans.has(plan) || z - reach[2] > floor.maxZ + 0.5 || z + reach[2] < floor.minZ - 1)
        continue;
      if (distanceToPolygon(floor.footprint, { x, y }) <= radius + 0.75) plans.add(plan);
    }
  if (camp || ship || !isHousePart(item)) return plans;
  // The same house template can provide the shell and several different storeys.
  for (const { plan, floor, interiors } of houses.get(bucket(x, y)) ?? []) {
    if (plans.has(plan) || z - reach[2] > floor.maxZ + 0.15 || z + reach[2] < floor.minZ - 0.4)
      continue;
    const sameOrigin = interiors.some(({ position }) => atOrigin(m, position));
    if (item.name.startsWith("thatched_pigsty") && floor.name !== "thatched_pigsty") continue;
    if (
      item.name.startsWith("tretogor_") &&
      (!sameOrigin || floor.name !== "hms_oxenfurt_tretogor")
    )
      continue;
    const sameLayer = interiors.some((i) => i.source.depotPath.endsWith("/" + file));
    const distance = distanceToPolygon(floor.footprint, { x, y });
    if (item.name.startsWith("merchant_ship_") && !floor.name.startsWith("merchant_ship")) continue;
    if (sameOrigin || distance <= (sameLayer ? 1.5 : furniture.test(item.name) ? 0.05 : 0.55))
      plans.add(plan);
  }
  return plans;
}

function extract(game, region, source) {
  const { floors, dirs, houses, ships, camps } = index(game, source, region);
  const models = [],
    plans = {};
  if (floors.length || houses.size) {
    const audit = { unknownSectors: 0, unreadableStreams: [] };
    const groups = new Map();
    const interiorLayers = new Set(ships.keys());
    if (camps.size)
      for (const { entry } of game.list(".w2l"))
        for (const camp of camps) if (entry.path.startsWith(camp)) interiorLayers.add(entry.path);
    // Hearts of Stone uses Novigrad's coordinates and separate placement layers.
    for (const dir of new Set([region.dir, ...dirs])) {
      const found = placements(
        game,
        { ...region, dir },
        audit,
        {
          interiorLayers,
          placed(item) {
            if (!item.path.endsWith(".w2mesh")) return false;
            // Lornruk's roofless lighthouse mesh contains the tower walls around all three floors.
            if (skip.test(item.name) && item.name !== "lighthouse_cracked_no_roof") return false;
            const pivots = ships.get(dir + item.file);
            if (pivots)
              return (
                /^(?:merchant_ship_|tretogor_)/.test(item.name) &&
                isHousePart(item) &&
                pivots.some((p) => atOrigin(item.m, p))
              );
            if (interiorLayers.has(dir + item.file)) return isCampPart(item);
            return isUnderground(item) || isHousePart(item) || isShipPart(item);
          },
        },
        { add() {} },
      );
      for (const [path, items] of Object.entries(found)) {
        if (!groups.has(path)) groups.set(path, []);
        for (const item of items) groups.get(path).push(item);
      }
    }
    // Reuse the surface reader's LOD checks without fetching textures for this geometry pass.
    const decode = reader(game, undefined, [], () => 0, [], { materials: () => () => "stone" });
    for (const [path, items] of groups) {
      const box = readResource(game, path).chunks[0].properties.boundingBox;
      if (!box) continue;
      const matches = items.flatMap((item) => {
        const ids = overlaps(item, box, floors, houses);
        return ids.size ? [{ item, ids }] : [];
      });
      if (!matches.length) continue;
      const model = decode(
        path,
        matches.map(({ item }) => item),
      );
      if (!model) continue;
      const mesh = geometry(model);
      if (!mesh.indices.length) continue;
      const idx = models.push(mesh) - 1;
      for (const { item, ids } of matches)
        for (const plan of ids) (plans[plan] ??= []).push([idx, ...item.m]);
    }
  }
  writeFileSync(join(region.folder, "underground.json"), JSON.stringify({ models, plans }));
  console.log(
    region.id,
    models.length,
    Object.keys(plans).length,
    Object.values(plans).flat().length,
  );
}

const [root, id, source = "reference/atlas3d/source", out = "reference/atlas3d"] =
  process.argv.slice(2);
const game = openGame(root);
try {
  extract(game, world(game, id, source, out), source);
} finally {
  game.close();
}
