import { AREAS_FILE } from "../extract/regions.ts";
import type { FixturePart } from "./build.ts";
import {
  WORLD_CLASS,
  areaFile,
  areaRecord,
  emptyResource,
  pinFile,
  pinsMounter,
} from "./regions.ts";
import { type FixtureProperty, type FixtureValue, prop, vector } from "./write-resource.ts";

const WORLD = "levels/fixture_land/fixture_land.w2w";
// The region's second world file, like White Orchard's winter world: a mounter names it.
export const WINTER_WORLD = "levels/fixture_land_winter/fixture_land.w2w";
const BASE_PINS = "game/hub_pins/fixture_land.w2em";
const EXPANSION_PINS = "dlc/ep1/data/game/hub_pins/fixture_land.w2em";

/** One `SEntityMapPinInfo` record: the four properties every pin stores, then `other`. */
export const pinRecord = (
  name: string,
  type: string,
  tags: ReadonlyArray<string>,
  [x, y, z]: readonly [number, number, number],
  other: ReadonlyArray<FixtureProperty> = [],
): FixtureValue => ({
  struct: [
    prop("entityName", "CName", name),
    prop("entityType", "CName", type),
    prop("entityTags", "TagList", tags),
    prop("entityPosition", "Vector", vector(x, y, z)),
    ...other,
  ],
});

/** An entrance pin whose only tag is its name, for the entrance rule of the interiors. */
const entrance = (name: string, position: readonly [number, number, number]): FixtureValue =>
  pinRecord(name, "Entrance", [name], position);

const basePins = pinFile([
  pinRecord(
    "fixture_crossing",
    "RoadSign",
    ["fixture_crossing", "Fixture_Crossing"],
    [100, 50, 5],
    [
      prop("fastTravelTeleportWayPointTag", "CName", "fixture_crossing_tp"),
      prop("fastTravelTeleportWayPointPosition", "Vector", vector(102, 48, 5.5)),
      prop("fastTravelTeleportWayPointRotation", "EulerAngles", {
        struct: [prop("Yaw", "Float", 90)],
      }),
    ],
  ),
  pinRecord("Whetstone", "Whetstone", ["Whetstone"], [-20, 30, 2]),
  pinRecord(
    "Repair Table",
    "ArmorRepairTable",
    ["Repair Table"],
    [10, -40, 1],
    [prop("entityCustomNameId", "Uint32", 2147483700)],
  ),
  entrance("fixture_cave_mouth", [-108, -100, 0]),
  entrance("fixture_cave_back", [-80, -74, 13]),
  entrance("fixture_house_door", [-100, -152, 21]),
  entrance("fixture_far_door", [-60, -190, 0]),
  // Beside the notable chest of `lootPart`, which it owns (Container loot, Notable, N3).
  pinRecord("fixture_treasure", "TreasureHuntMappin", ["mq9001_fixture_treasure"], [61, -41, 2]),
]);

const expansionPins = pinFile([pinRecord("Whetstone", "Whetstone", ["Whetstone"], [60, -70, 3])]);

/**
 * The fixture set's one region, Fixture Land: its area, its world, a base pin
 * file with a signpost, a whetstone, a repair table whose custom name the
 * English table lacks and four entrances near the interiors of
 * `interiorsPart`, a treasure pin beside the notable chest of `lootPart`, and a Hearts of Stone pin file with a second whetstone,
 * so the two whetstones collide. Two strings name the region and the signpost;
 * a third is in the tables but no manifest refers to it. Five more name the
 * Entrance and RoadSign pin types and three categories for the legend; the
 * Whetstone and ArmorRepairTable types have no name. A second mounter names the
 * region's winter world, which only adds a world path.
 */
export const pinsPart: FixturePart = {
  resources: [
    {
      bundle: "startup.bundle",
      path: AREAS_FILE,
      compression: 0,
      bytes: areaFile([
        areaRecord(
          1,
          "AN_FixtureLand",
          WORLD.replaceAll("/", "\\"),
          "map_location_fixture_land",
          "fixture_land",
        ),
      ]),
    },
    { bundle: "startup.bundle", path: WORLD, compression: 0, bytes: emptyResource(WORLD_CLASS) },
    { bundle: "startup.bundle", path: BASE_PINS, compression: 1, bytes: basePins },
    {
      bundle: "ep1.bundle",
      path: "dlc/ep1/ep1.reddlc",
      compression: 0,
      bytes: pinsMounter(WORLD, EXPANSION_PINS),
    },
    { bundle: "ep1.bundle", path: EXPANSION_PINS, compression: 1, bytes: expansionPins },
    {
      bundle: "startup.bundle",
      path: WINTER_WORLD,
      compression: 0,
      bytes: emptyResource(WORLD_CLASS),
    },
    {
      bundle: "ep1.bundle",
      path: "dlc/ep1/ep1_winter.reddlc",
      compression: 0,
      bytes: pinsMounter(WINTER_WORLD, EXPANSION_PINS),
    },
  ],
  textures: [],
  strings: [
    { id: 9000000, text: "Fixture Land", key: "map_location_fixture_land" },
    { id: 9000001, text: "Fixture Crossing", key: "map_location_fixture_crossing" },
    { id: 9000002, text: "Unused Text" },
    { id: 9000200, text: "Entrance", key: "map_location_entrance" },
    { id: 9000201, text: "Signpost", key: "map_location_roadsign" },
    { id: 9000210, text: "General", key: "map_category_general" },
    { id: 9000211, text: "Exploration", key: "map_category_exploration" },
    { id: 9000212, text: "Buffs", key: "map_category_buffs" },
  ],
};
