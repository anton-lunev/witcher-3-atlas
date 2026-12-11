import { join } from "node:path";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { AtlasEntry, LegendFile, StringId, StringsFile } from "../../src/data/schema.ts";
import { buildLegend, legendFor, sharedDisplayNames } from "../../tools/extract/legend.ts";
import { createCoverage } from "../../tools/extract/report.ts";
import { runExtract } from "../../tools/extract/run.ts";
import { emptyDir, fixtureGame, readJson } from "./helpers.ts";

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
const asked: Array<string> = [];
const useKey = (key: string): StringId | undefined => {
  asked.push(key);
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
  expect(asked).toContain("map_location_whetstone");
  expect(asked.filter((key) => key.startsWith("map_category_")).toSorted()).toEqual([
    "map_category_buffs",
    "map_category_exploration",
    "map_category_general",
  ]);
});

test("a type takes the description its name key implies, and a collectible its own keys", () => {
  const { legend } = legendFor(["RoadSign", "Whetstone", "HollowTree", "Beehive"], useKey);
  expect(legend.pinTypes).toEqual([
    { pinType: "Beehive", nameStringId: "9000204" },
    { pinType: "HollowTree", descriptionStringId: "9000203" },
    { pinType: "RoadSign", nameStringId: "9000201", descriptionStringId: "9000202" },
    { pinType: "Whetstone" },
  ]);
  expect(asked).toContain("map_description_whetstone");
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

test("a run writes the legend, names it in atlas.json and ships its strings", async () => {
  const gameRoot = fixtureGame();
  const out = emptyDir();
  const entry = await runExtract({ gameRoot, out, detailRegions: ["fixture-land"] });
  const atlas = Schema.decodeUnknownSync(AtlasEntry)(readJson(join(out, "atlas.json")));
  expect(atlas.legend).toMatch(/^data\/legend\.[0-9a-f]{16}\.json$/);
  expect(entry.legend).toBe(atlas.legend);
  const legend = Schema.decodeUnknownSync(LegendFile)(readJson(join(out, atlas.legend)));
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
  const strings = Schema.decodeUnknownSync(StringsFile)(
    readJson(join(out, atlas.locales[0]!.strings)),
  );
  expect(strings.strings).toEqual({
    "175619": "Innkeeper",
    "1065949": "Filters",
    "1065955": "World Map",
    "9000000": "Fixture Land",
    "9000001": "Fixture Crossing",
    "9000200": "Entrance",
    "9000201": "Signpost",
    "9000210": "General",
    "9000211": "Exploration",
    "9000212": "Buffs",
    "9000400": "The Fixture Errand",
    "9000401": "Read the notice at the crossing.",
    "9000402": "Search the old orchard.",
    "9000403": "Side with the miller.",
    "9000404": "Side with the baker.",
    "9000405": "Find the strongbox in the vault.",
    "9000406": "Wait until dusk.",
    "9000407": "Talk to the courier.",
    "9000408": "Follow the wandering trader.",
    "9000409": "Open the sealed door.",
    "9000410": "Report to the outpost.",
    "9000411": "Check the ferry landing.",
    "9000413": "The Fixture Contract",
    "9000414": "Track the beast.",
    "9000417": "A notice at the crossing<br>asks for a helping hand.",
    "9000418": "The miller and the baker each want the orchard.",
    "9000419": "Something has been taking sheep.",
    "9000420": "Suggested level",
    "9000600": "Honeycomb",
    "9000601": "Something may be stored inside.",
    "9000602": "Two fixture roads meet here.<br><font color='#ffffff'>Travel</font> starts here.",
    "9000603": "A place to travel from.",
    "9000700": "Fixture Root",
    "9000701": "Fixture Moss",
    "9000702": "Fixture Sword",
    "9000703": "Fixture Map",
    "9000704": "Fixture Coin",
    "9000705": "Fixture Bread",
    "9000706": "Fixture Wine",
    "9000707": "Fixture Bolt",
    "9000708": "Fixture Lute",
    "9000709": "Diagram: Fixture Sword",
    "9000710": "A loaf for the road.",
    "9000711": "Slashing damage",
    "9000712": "Critical hit chance",
    "9000713": "Weight",
    "9000714": "Required Level",
    "9000715": "Steel Sword",
    "9000716": "Crafting Diagram",
    "9000717": "Relic",
    "9000718": "Fixture Seal",
    "9000719": "A new shield may form by $S$% for each piece. Current chance is: $S$%.",
    "9000720": "Shield damage rises by $S$%.",
    "9000721": "Upgrade the piece to unlock its bonuses.",
    "9000722": "Fixture Treasure Chest",
    "9000723": "Armor",
    "9000744": "Fixture Crossbow",
    "9000745": "Diagram: Fixture Crossbow",
    "9000750": "Fixture Essence",
    "9000751": "Werewolf",
    "9000760": "Fixture Bandit",
    "9000761": "Fixture Letter",
    "9000766": "Diagram: Fixture Sword (New Game+)",
    "9000772": "Fixture Warg",
    "9000800": "Fixture Smith",
    "9000801": "Fixture Armorer",
    "9000802": "Fixture Herbalist",
    "9000803": "Fixture Innkeeper",
    "9000810": "Shopkeeper",
    "9000811": "Buys and sells goods.",
    "9000812": "Blacksmith",
    "9000813": "Archmaster",
    "9000814": "Herbalist",
    "9000815": "Sells herbs and potions.",
    "9000900": "Fixture Lute Card",
    "9000901": "Fixture Bolt Card",
    "9000902": "Fixture Hero",
    "9000903": "Fixture Spy",
    "9000904": "Fixture King",
    "9000905": "Nilfgaardian Empire",
    "9000906": "Northern Realms",
    "9000907": "Gwent",
    "9000908": '"A fixture of every table."',
    "9000909": "Hero",
    "9000910": "No special card or ability touches this one.",
    "9000911": "Spy",
    "9000912": "Goes to the rival's side of the table; you draw two more.",
    "9000913": "Faction",
    "9000914": "Fixture Card Strength",
    "9000915": "Long Range<br>",
    "9000916": "Card type",
    "9001100": "Fixture Beasts",
    "9001101": "Fixture Wolf",
    "9001102": "Fixture Hound",
    "9001103": "Fixture Bat",
    "9001120": "Wolf",
    "9001130": "Igni",
    "9001131": "Aard",
    "9001132": "Knock-down",
    "9001133": "Essence",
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
