import { expect, test } from "vitest";
import {
  CATEGORIES,
  type CategoryId,
  KNOWN_PIN_TYPES,
  categoryOf,
  isKnownPinType,
  pinTypeLabelKey,
} from "../../src/map/categories.ts";

const GROUPS: Readonly<Record<CategoryId, ReadonlyArray<string>>> = {
  general: ["RoadSign", "NoticeBoard", "Harbor", "PlayerStash", "PlayerStashDiscoverable"],
  exploration: [
    "TreasureHuntMappin",
    "Entrance",
    "BossAndTreasure",
    "Contraband",
    "BanditCampfire",
    "MonsterNest",
    "RescuingTown",
    "DungeonCrawl",
    "BanditCamp",
    "SpoilsOfWar",
    "InfestedVineyard",
    "Plegmund",
    "WineContract",
    "Hideout",
    "KnightErrant",
    "SignalingStake",
  ],
  buffs: [
    "Whetstone",
    "ArmorRepairTable",
    "PlaceOfPower",
    "AlchemyTable",
    "Bookshelf",
    "MutagenDismantle",
  ],
  other: ["MagicLamp", "Bed", "WitcherHouse"],
  hidden: ["Rift", "Teleport"],
};

test("each of the game's 32 pin types has its category", () => {
  for (const [category, types] of Object.entries(GROUPS)) {
    for (const type of types) expect([type, categoryOf(type)]).toEqual([type, category]);
  }
  expect([...KNOWN_PIN_TYPES].toSorted()).toEqual(Object.values(GROUPS).flat().toSorted());
  expect(KNOWN_PIN_TYPES).toHaveLength(32);
});

test("an unknown type is drawn under other and is not known", () => {
  expect([categoryOf("Zeppelin"), isKnownPinType("Zeppelin")]).toEqual(["other", false]);
  expect([categoryOf("roadsign"), isKnownPinType("roadsign")]).toEqual(["other", false]);
  expect([categoryOf(""), isKnownPinType("RoadSign"), isKnownPinType("Bed")]).toEqual([
    "other",
    true,
    true,
  ]);
});

test("the categories are in the game's menu order, with the game's label keys", () => {
  expect(CATEGORIES).toEqual([
    { id: "general", labelKey: "map_category_general" },
    { id: "exploration", labelKey: "map_category_exploration" },
    { id: "buffs", labelKey: "map_category_buffs" },
    { id: "other", labelKey: undefined },
    { id: "hidden", labelKey: undefined },
  ]);
});

test("a pin type's label key follows the game's rule", () => {
  expect(
    [
      "RoadSign",
      "BanditCampfire",
      "PlayerStash",
      "PlayerStashDiscoverable",
      "ArmorRepairTable",
      "NoticeBoard",
      "Zeppelin",
    ].map(pinTypeLabelKey),
  ).toEqual([
    "map_location_roadsign",
    "map_location_banditcampfire",
    "map_location_playerstash",
    "map_location_playerstash",
    "map_location_armor_repair_table",
    "map_location_noticeboard",
    "map_location_zeppelin",
  ]);
});
