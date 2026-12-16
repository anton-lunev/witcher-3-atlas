import { expect, test } from "vitest";
import { categoryOf, isKnownPinType, pinTypeLabelKey } from "../../src/map/categories.ts";

test("an unknown type is drawn under other and is not known", () => {
  expect([categoryOf("Zeppelin"), isKnownPinType("Zeppelin")]).toEqual(["other", false]);
  expect([categoryOf("roadsign"), isKnownPinType("roadsign")]).toEqual(["other", false]);
  expect([categoryOf(""), isKnownPinType("RoadSign"), isKnownPinType("Bed")]).toEqual([
    "other",
    true,
    true,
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
