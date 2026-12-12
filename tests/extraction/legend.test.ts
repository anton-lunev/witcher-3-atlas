import { join } from "node:path";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { LegendFile, StringId } from "../../src/data/schema.ts";
import { buildLegend, legendFor, sharedDisplayNames } from "../../tools/extract/legend.ts";
import { createCoverage } from "../../tools/extract/report.ts";
import { extractFixture } from "./fixture-atlas.ts";
import { emptyDir, readJson } from "./helpers.ts";

const IDS: Readonly<Record<string, string>> = {
  map_location_entrance: "9000200",
  map_location_roadsign: "9000201",
  map_location_playerstash: "9000300",
  map_category_general: "9000210",
  map_category_exploration: "9000211",
  map_category_buffs: "9000212",
  map_description_roadsign: "9000202",
  map_description_container: "9000203",
  item_name_honeycomb: "9000204",
};
const useKey = (key: string): StringId | undefined => {
  const id = IDS[key];
  return id === undefined ? undefined : Schema.decodeSync(StringId)(id);
};
const CATEGORY_ROWS = [
  { id: "general", nameStringId: "9000210" },
  { id: "exploration", nameStringId: "9000211" },
  { id: "buffs", nameStringId: "9000212" },
  { id: "other" },
  { id: "hidden" },
];

test("the legend lists each pin type once, sorted, with the name its key resolves to", () => {
  const { legend, unknown } = legendFor(
    ["RoadSign", "Whetstone", "Entrance", "RoadSign", "PlayerStashDiscoverable", "PlayerStash"],
    useKey,
  );
  expect(legend.pinTypes).toEqual([
    { pinType: "Entrance", nameStringId: "9000200" },
    { pinType: "PlayerStash", nameStringId: "9000300" },
    { pinType: "PlayerStashDiscoverable", nameStringId: "9000300" },
    { pinType: "RoadSign", nameStringId: "9000201", descriptionStringId: "9000202" },
    { pinType: "Whetstone" },
  ]);
  expect(legend.categories).toEqual(CATEGORY_ROWS);
  expect(unknown).toEqual([]);
});

test("collectibles take their name and description from their own keys", () => {
  const { legend } = legendFor(["HollowTree", "Beehive"], useKey);
  expect(legend.pinTypes).toEqual([
    { pinType: "Beehive", nameStringId: "9000204" },
    { pinType: "HollowTree", descriptionStringId: "9000203" },
  ]);
});

test("a type the atlas does not know is written, drawn under other and reported", () => {
  const dataDir = emptyDir();
  const coverage = createCoverage();
  const name = buildLegend({ dataDir, coverage, useKey }, ["Zeppelin", "RoadSign", "Zeppelin"]);
  expect(name).toMatch(/^legend\.[0-9a-f]{16}\.json$/);
  const legend = Schema.decodeUnknownSync(LegendFile)(readJson(join(dataDir, name)));
  expect(legend.pinTypes).toEqual([
    { pinType: "RoadSign", nameStringId: "9000201", descriptionStringId: "9000202" },
    { pinType: "Zeppelin" },
  ]);
  expect(coverage.build("0.0.0.1").unresolved).toEqual([
    { kind: "pin-type", reference: "Zeppelin", reason: "not a known pin type; drawn under other" },
  ]);
});

test("the exported legend lists the fixture pin types and categories", async () => {
  const { data, read } = await extractFixture();
  const legend = read(data.atlas.legend, LegendFile);
  expect(legend).toEqual({
    pinTypes: [
      { pinType: "ArmorRepairTable" },
      { pinType: "Beehive", nameStringId: "9000600" },
      { pinType: "Entrance", nameStringId: "9000200" },
      { pinType: "GwentPlayer", nameStringId: "9000907" },
      { pinType: "HollowTree", descriptionStringId: "9000601" },
      { pinType: "NoticeBoard" },
      { pinType: "RoadSign", nameStringId: "9000201", descriptionStringId: "9000603" },
      { pinType: "TreasureHuntMappin" },
      { pinType: "Whetstone" },
    ],
    categories: CATEGORY_ROWS,
  });
});

test("a name two characters carry is shared; a story character's copies per quest are one", () => {
  const texts = new Map([
    [1, "Merchant"],
    [2, "Merchant"],
    [3, "Hugo"],
    [4, "Elihal"],
    [5, "Swordsmith"],
  ]);
  const shared = sharedDisplayNames(
    [
      { path: "gameplay/community/a/merchant_01.w2ent", displayName: 1 },
      { path: "dlc/bob/data/living_world/merchants/shop_45.w2ent", displayName: 2 },
      { path: "quests/part_1/q101_merchant.w2ent", displayName: 1 },
      { path: "dlc/bob/data/quests/mq7021/characters/mq7021_hugo.w2ent", displayName: 3 },
      { path: "dlc/bob/data/quests/mq7021/characters/mq7021_hugov2.w2ent", displayName: 3 },
      { path: "quests/secondary_npcs/elihal.w2ent", displayName: 4 },
      { path: "gameplay/community/community_npcs/elihal_night.w2ent", displayName: 4 },
      { path: "gameplay/community/barons_keep_armorer_01.w2ent", displayName: 5 },
      { path: "gameplay/community/barons_keep_armorer_01.w2ent", displayName: 5 },
      { path: "gameplay/community/unnamed.w2ent", displayName: undefined },
    ],
    (id) => texts.get(id),
  );
  expect([...shared].toSorted((a, b) => a - b)).toEqual([1, 2]);
});

test("the legend lists the shared names once, sorted", () => {
  const ids = ["9000802", "9000801", "9000802"].map((id) => Schema.decodeSync(StringId)(id));
  expect(legendFor([], useKey, ids).legend.sharedNameStringIds).toEqual(["9000801", "9000802"]);
  expect(legendFor([], useKey).legend).not.toHaveProperty("sharedNameStringIds");
});
