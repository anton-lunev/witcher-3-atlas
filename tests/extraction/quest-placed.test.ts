import { join } from "node:path";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { ContainersFile, RegionId, WorldPosition } from "../../src/data/schema.ts";
import { hiddenLayerGroups } from "../../tools/extract/collectibles.ts";
import { buildContainers } from "../../tools/extract/containers.ts";
import { openGame } from "../../tools/extract/game.ts";
import { scanLayers } from "../../tools/extract/layers.ts";
import {
  type LootPlacement,
  type TaggedEntity,
  createLootPlacementCollector,
} from "../../tools/extract/loot-placements.ts";
import { readLootIndex } from "../../tools/extract/loot.ts";
import { type TagGive, givesByTag, readQuestGives } from "../../tools/extract/quest-givers.ts";
import {
  joinQuestPlacements,
  withPlacedContainers,
  withPlacedTables,
} from "../../tools/extract/quest-placed.ts";
import type { RegionSource } from "../../tools/extract/regions.ts";
import { param, scriptBlock } from "../../tools/fixtures/quests.ts";
import { prop, writeResource } from "../../tools/fixtures/write-resource.ts";
import { fixtureGame, gameWith, readJson, withStageContext } from "./helpers.ts";

const Q1 = "A0000000-00000000-00000000-00000001";
const Q2 = "A0000000-00000000-00000000-00000002";
const CAMP = "quests/fixture_camp/fixture_camp.w2phase";
const EVENT = "living_world/fixture_event.w2phase";

const graph = (blocks: ReturnType<typeof scriptBlock>[]) =>
  writeResource({
    chunks: [
      { className: "CQuestPhase", properties: [] },
      { className: "CQuestGraph", parent: 0, properties: [] },
      ...blocks,
    ],
  });

// A camp graph no quest plays: it fills the camp chest, hands Geralt a sword and moves Geralt's
// own sword into the chest. A living-world event outside the quest folders fills another chest.
const quests = gameWith({
  [CAMP]: graph([
    scriptBlock(1, "AddItemQuest", [
      param("targetTag", "CName", "camp_chest"),
      param("itemName", "CName", "Fixture root"),
      param("quantity", "Int32", 3),
    ]),
    scriptBlock(1, "AddItemQuestExt", [
      param("targetTag", "CName", "camp_chest"),
      param("items", "array:2,0,SItemExt", [
        {
          struct: [
            prop("itemName", "SItemNameProperty", {
              struct: [prop("itemName", "CName", "Fixture Map")],
            }),
            prop("quantity", "Int32", 2),
          ],
        },
      ]),
    ]),
    scriptBlock(1, "AddItemQuest", [
      param("targetTag", "CName", "PLAYER"),
      param("itemName", "CName", "Fixture Sword"),
    ]),
    scriptBlock(1, "TransferItemQuest", [
      param("sourceTag", "CName", "PLAYER"),
      param("targetTag", "CName", "camp_chest"),
      param("itemName", "CName", "Fixture Sword"),
    ]),
  ]),
  [EVENT]: graph([
    scriptBlock(1, "AddItemQuest", [
      param("targetTag", "CName", "event_chest"),
      param("itemName", "CName", "Fixture root"),
    ]),
  ]),
});

test("an add block to a tag puts its items there with their quantities, and moving Geralt's own item puts nothing", () => {
  const scan = readQuestGives(
    quests,
    new Set(["Fixture root", "Fixture Map", "Fixture Sword"]),
    [],
    new Map(),
  );
  // The unnamed event outside the quest folders counts for nothing, as in the catalogue.
  expect(givesByTag(scan)).toEqual(
    new Map([
      [
        "camp_chest",
        [
          { item: "Fixture root", quantity: 3, quests: [], file: CAMP },
          { item: "Fixture Map", quantity: 2, quests: [], file: CAMP },
        ],
      ],
    ]),
  );
  expect(scan.gives.find((give) => give.item === "Fixture Sword")).toMatchObject({
    giving: "given",
  });
  expect(scan.gives.find((give) => give.item === "Fixture Sword")?.target).toBeUndefined();
});

const regionId = Schema.decodeSync(RegionId)("fixture-land");
const region: RegionSource = {
  id: regionId,
  gameWorld: "fixture_land",
  worldDirs: ["fixture_land"],
  worlds: ["levels/fixture_land/fixture_land.w2w"],
  areaNames: [],
  nameKeys: [],
  pinFiles: [],
  questPinFiles: [],
};
const game = openGame(fixtureGame());
const collector = createLootPlacementCollector(
  game,
  hiddenLayerGroups(game),
  undefined,
  new Set(["fq_strongbox", "fq_ferry", "fq_nowhere"]),
);
scanLayers(game, ["fixture_land"], [collector.visitor]);
const lootIndex = readLootIndex(game);
const sack = collector.containers().find((entry) => entry.guid.endsWith("11"));
if (sack === undefined) throw new Error("no fixture sack");
// Placements made up from the sack: one whose template has no loot of its own, at a place.
const bare = (n: string, x: number, layer = sack.layer): LootPlacement => ({
  ...sack,
  guid: `F0000000-00000000-00000000-000000${n}`,
  layer,
  position: Schema.decodeSync(WorldPosition)({ ...sack.position, x }),
  template: { ...sack.template, params: [] },
});

test("the collector lists each positioned entity of a wanted tag, and only a positioned one", () => {
  const strongbox = collector.tagged.get("fq_strongbox");
  expect(strongbox?.map(({ className, listed }) => [className, listed])).toEqual([
    ["CGameplayEntity", false],
  ]);
  expect(collector.tagged.get("fq_ferry")).toHaveLength(2);
  expect(collector.tagged.get("fq_nowhere")).toBeUndefined();
});

const give = (item: string, quantity: number, quests: ReadonlyArray<string>): TagGive => ({
  item,
  quantity,
  quests,
  file: CAMP,
});

test("a tag on one container joins it, one table per quest; any other tag stays in the catalogue", () => {
  const shelf = bare("01", 10);
  const npc = { ...bare("02", 20), className: "CNewNPC" };
  const entity = (placement: LootPlacement, listed = false): TaggedEntity => ({
    className: placement.className,
    placement,
    listed,
  });
  const tagged = new Map([
    [
      "fixture-land",
      new Map([
        ["camp_chest", [entity(sack, true)]],
        ["shelf", [entity(shelf)]],
        ["twins", [entity(bare("03", 30)), entity(bare("04", 40))]],
        ["guard", [entity(npc)]],
      ]),
    ],
  ]);
  const byTag = new Map([
    // The same item twice keeps the larger quantity; a give two quests play names neither.
    [
      "camp_chest",
      [
        give("Fixture root", 1, [Q1]),
        give("Fixture root", 3, [Q1]),
        give("Fixture Map", 1, [Q2, Q1]),
      ],
    ],
    ["shelf", [give("Fixture Map", 1, [])]],
    ["twins", [give("Fixture root", 1, [Q1])]],
    ["guard", [give("Fixture root", 1, [Q1])]],
    ["nowhere", [give("Fixture root", 1, [Q1])]],
  ]);
  const joined = joinQuestPlacements(quests, lootIndex, byTag, tagged);
  expect(joined.tables.map(({ name, entries, placed }) => [name, entries, placed])).toEqual([
    [
      "placed camp_chest",
      [
        {
          item: "Fixture root",
          quantity: { min: 3, max: 3 },
          level: { min: 0, max: 0 },
          chance: undefined,
        },
      ],
      true,
    ],
    [
      "placed camp_chest~2",
      [
        {
          item: "Fixture Map",
          quantity: { min: 1, max: 1 },
          level: { min: 0, max: 0 },
          chance: undefined,
        },
      ],
      true,
    ],
    [
      "placed shelf",
      [
        {
          item: "Fixture Map",
          quantity: { min: 1, max: 1 },
          level: { min: 0, max: 0 },
          chance: undefined,
        },
      ],
      true,
    ],
  ]);
  expect(joined.givers).toEqual(
    new Map([
      ["placed camp_chest", { _tag: "Quest", quest: Q1 }],
      ["placed camp_chest~2", { _tag: "Quest" }],
      ["placed shelf", { _tag: "Quest" }],
    ]),
  );
  expect(joined.missed).toEqual(
    new Map([
      ["guard", "not-a-container"],
      ["nowhere", "no-entity"],
      ["twins", "several-entities"],
    ]),
  );
  expect(joined.joined).toEqual(new Map([["fixture-land", ["camp_chest", "shelf"]]]));
  // Each table names the quest file that fills it, after the loot index's own files.
  expect(joined.files.map(({ depotPath }) => depotPath)).toEqual([CAMP]);
  expect(joined.tables[0]?.file).toBe(lootIndex.files.length);
  const placed = withPlacedContainers([sack], tagged.get("fixture-land") ?? new Map(), joined);
  expect(placed.containers.map(({ guid, placed: tables }) => [guid.slice(-2), tables])).toEqual([
    ["11", ["placed camp_chest", "placed camp_chest~2"]],
    ["01", ["placed shelf"]],
  ]);
  expect(placed.added).toEqual([shelf]);
  const loot = withPlacedTables(lootIndex, joined);
  expect(loot.tables.get("placed shelf")?.placed).toBe(true);
  expect(loot.tablesRead).toBe(lootIndex.tablesRead + 3);
});

test("a quest-placed item makes a container notable outside a quest layer, unless it is a quest item; copies of a shelf with other items are kept", async () => {
  const quest = "levels/fixture_land/quests/fixture_camp/props.w2l";
  const placements = [
    bare("05", 100),
    bare("06", 120, quest),
    bare("07", 140),
    // Two reports on one shelf, 5 cm apart: the same template, different items.
    bare("08", 160),
    bare("09", 160.05),
  ];
  const tagged = new Map([
    [
      "fixture-land",
      new Map(
        ["root_box", "quest_box", "map_box", "report_a", "report_b"].map((tag, at) => [
          tag,
          [{ className: "W3Container", placement: placements[at], listed: false }],
        ]),
      ),
    ],
  ]);
  const byTag = new Map([
    ["root_box", [give("Fixture root", 1, [Q1])]],
    ["quest_box", [give("Fixture root", 1, [Q1])]],
    ["map_box", [give("Fixture Map", 1, [Q1])]],
    ["report_a", [give("Fixture root", 1, [])]],
    ["report_b", [give("Fixture Sword", 1, [])]],
  ]);
  const joined = joinQuestPlacements(quests, lootIndex, byTag, tagged);
  const { containers } = withPlacedContainers([], tagged.get("fixture-land") ?? new Map(), joined);
  const file = await withStageContext({}, (context) => {
    const written = buildContainers(
      context,
      region,
      join(context.dataDir, "regions", "fixture-land"),
      containers,
      { noLootParam: 0, missingTemplate: 0, noPosition: 0, herbNoPosition: 0 },
      [],
      undefined,
      withPlacedTables(lootIndex, joined),
      collector.layerHashes,
    );
    expect(written.tables).toEqual(new Set(joined.tables.map(({ name }) => name)));
    return Schema.decodeUnknownSync(ContainersFile)(
      readJson(join(context.dataDir, "regions", "fixture-land", written.file)),
    );
  });
  const row = (n: string) => file.containers.find((each) => each.id.endsWith(n));
  expect(row("05")).toMatchObject({
    placed: ["placed root_box"],
    notable: [
      { _tag: "GuaranteedTreasure", entries: [{ table: "placed root_box", item: "Fixture root" }] },
    ],
  });
  expect(row("06")).toMatchObject({ placed: ["placed quest_box"], flags: ["quest-layer"] });
  expect(row("06")?.notable).toBeUndefined();
  expect(row("07")).toMatchObject({ placed: ["placed map_box"], badges: ["quest"] });
  expect(row("07")?.notable).toBeUndefined();
  expect(row("08")?.placed).toEqual(["placed report_a"]);
  expect(row("09")).toMatchObject({ placed: ["placed report_b"], badges: ["relic"] });
  expect(file.templates[row("05")?.template ?? -1]?.params).toEqual([]);
});
