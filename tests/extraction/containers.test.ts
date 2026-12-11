import { join } from "node:path";
import { Schema } from "effect";
import { expect, test } from "vitest";
import {
  ContainersFile,
  Feature,
  HerbsFile,
  LootFile,
  RegionId,
  StringId,
  WorldPosition,
} from "../../src/data/schema.ts";
import { hiddenLayerGroups } from "../../tools/extract/collectibles.ts";
import {
  buildContainers,
  guaranteedEntries,
  kindOf,
  pinCodes,
  TREASURE_TEMPLATE,
} from "../../tools/extract/containers.ts";
import { openGame } from "../../tools/extract/game.ts";
import { buildHerbs, herbId } from "../../tools/extract/herbs.ts";
import { scanLayers } from "../../tools/extract/layers.ts";
import {
  createLootPlacementCollector,
  createNearIndex,
  createTemplateLootReader,
  kindByName,
  kindWord,
} from "../../tools/extract/loot-placements.ts";
import { readLootIndex } from "../../tools/extract/loot.ts";
import type { RegionSource } from "../../tools/extract/regions.ts";
import { runExtract } from "../../tools/extract/run.ts";
import { lootTemplate } from "../../tools/fixtures/loot.ts";
import {
  emptyDir,
  fixtureGame,
  gameWith,
  loadAtlas,
  readJson,
  sourceRow,
  withStageContext,
} from "./helpers.ts";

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

const gameRoot = fixtureGame();
const out = emptyDir();
const atlas = await runExtract({ gameRoot, out, detailRegions: ["fixture-land"] });
const { manifest, regionDir } = loadAtlas(out);
const containers = Schema.decodeUnknownSync(ContainersFile)(
  readJson(join(regionDir, manifest.files.containers ?? "")),
);
const featured = Schema.decodeUnknownSync(ContainersFile)(
  readJson(join(regionDir, manifest.files.featuredContainers ?? "")),
);
const herbs = Schema.decodeUnknownSync(HerbsFile)(
  readJson(join(regionDir, manifest.files.herbs ?? "")),
);
const loot = Schema.decodeUnknownSync(LootFile)(readJson(join(out, atlas.loot ?? "")));

const game = openGame(gameRoot);
const collector = createLootPlacementCollector(game, hiddenLayerGroups(game));
scanLayers(game, ["fixture_land"], [collector.visitor]);
const lootIndex = readLootIndex(game);
const placement = (guid: string) => {
  const found = collector.containers().find((entry) => entry.guid.endsWith(guid));
  if (found === undefined) throw new Error(`no fixture container ${guid}`);
  return found;
};

const byId = new Map(containers.containers.map((row) => [row.id, row]));
const row = (guid: string) => {
  const found = containers.containers.find((entry) => entry.id.endsWith(guid));
  if (found === undefined) throw new Error(`no container ${guid}`);
  return found;
};

test("a template's loot comes from its own parameters and those of its includes, and a hollow tree's mesh through its includes", () => {
  const tree = placement("C0000000-00000000-00000000-00000001");
  expect(tree.template.hollowTree).toBe(true);
  expect(tree.template.params).toEqual([
    {
      name: "tree",
      tables: [{ table: "fixture_tree_gold", chance: undefined }],
      use: undefined,
      alwaysPresent: false,
    },
  ]);
  expect(kindOf(tree)).toBe("hollow-tree");
  const barrel = placement("13");
  expect(barrel.template.pick).toEqual({ min: 1, max: 1 });
  expect(
    barrel.template.params.map((param) => [param.name, param.alwaysPresent, param.use]),
  ).toEqual([
    ["coins", true, undefined],
    ["odds", false, { min: 1, max: 1 }],
  ]);
  // The letter box holds its own inventory, which this collector is not asked to read.
  expect(collector.tally).toEqual({
    noLootParam: 2,
    missingTemplate: 0,
    noPosition: 0,
    herbNoPosition: 0,
  });
});

test("a template takes loot parameters from what it includes and the loot entity it spawns, not from a remains template it names", () => {
  const base = "fixtures/containers/base_chest.w2ent";
  const loot = "fixtures/containers/stash_loot.w2ent";
  const remains = "fixtures/containers/remains.w2ent";
  const param = (name: string) => [{ name, tables: [`fixture_${name}`] }];
  const game = gameWith({
    [base]: lootTemplate("W3Container", param("base")),
    [loot]: lootTemplate("W3Container", param("loot")),
    [remains]: lootTemplate("W3ActorRemains", param("remains")),
    "fixtures/containers/chest.w2ent": lootTemplate("W3Container", param("own"), {
      includes: [base],
    }),
    "fixtures/containers/stash.w2ent": lootTemplate("W3ClueStash", [], {
      refers: { lootEntityTemplate: loot },
    }),
    "fixtures/containers/nest.w2ent": lootTemplate("CMonsterNestEntity", [], {
      refers: { lootOnNestDestroyed: loot },
    }),
    // A body names the bag its inventory drops into, as a crab names its remains: not its loot.
    "fixtures/containers/body.w2ent": lootTemplate("W3AnimatedContainer", param("own"), {
      refers: { containerTemplate: remains },
    }),
  });
  const read = createTemplateLootReader(game);
  const names = (path: string) => read(path)?.params.map(({ name }) => name);
  expect(names("fixtures/containers/chest.w2ent")).toEqual(["own", "base"]);
  expect(names("fixtures/containers/stash.w2ent")).toEqual(["loot"]);
  expect(names("fixtures/containers/nest.w2ent")).toEqual(["loot"]);
  expect(names("fixtures/containers/body.w2ent")).toEqual(["own"]);
});

test("a template takes its displayName from what it includes, never from a loot entity, remains or other template it only names", () => {
  const named = "fixtures/names/named.w2ent";
  const unnamed = "fixtures/names/unnamed.w2ent";
  const remains = "fixtures/names/remains.w2ent";
  const loot = "fixtures/names/stash_loot.w2ent";
  const param = [{ name: "own", tables: ["fixture_own"] }];
  const game = gameWith({
    [named]: lootTemplate("W3Container", param, { displayName: 9000501 }),
    [unnamed]: lootTemplate("W3Container", param),
    [remains]: lootTemplate("W3ActorRemains", param, { displayName: 9000502 }),
    [loot]: lootTemplate("W3Container", param, { displayName: 9000503 }),
    "fixtures/names/own.w2ent": lootTemplate("W3Container", param, {
      includes: [named],
      displayName: 9000504,
    }),
    "fixtures/names/derived.w2ent": lootTemplate("W3Container", param, {
      includes: [unnamed, named],
    }),
    // The unnamed include comes first, so the old rule took the remains' name it only names.
    "fixtures/names/body.w2ent": lootTemplate("W3AnimatedContainer", param, {
      includes: [unnamed],
      refers: { containerTemplate: remains },
    }),
    "fixtures/names/stash.w2ent": lootTemplate("W3ClueStash", [], {
      refers: { lootEntityTemplate: loot },
    }),
    "fixtures/names/nest.w2ent": lootTemplate("CMonsterNestEntity", [], {
      refers: { lootOnNestDestroyed: loot },
    }),
    "fixtures/names/deep.w2ent": lootTemplate("W3Container", param, {
      includes: ["fixtures/names/body.w2ent"],
    }),
  });
  const read = createTemplateLootReader(game);
  const name = (file: string) => read(`fixtures/names/${file}.w2ent`)?.displayName;
  expect(name("own")).toBe(9000504);
  expect(name("derived")).toBe(9000501);
  expect(name("body")).toBeUndefined();
  expect(name("stash")).toBeUndefined();
  expect(name("nest")).toBeUndefined();
  // An include passes on only what it holds by its own includes.
  expect(name("deep")).toBeUndefined();
  // The stash still takes its loot entity's parameters.
  expect(read("fixtures/names/stash.w2ent")?.params.map((each) => each.name)).toEqual(["own"]);
});

test("a container always holds the guaranteed entries of the parameters and tables it always takes", () => {
  expect(guaranteedEntries(placement("10").template, undefined, lootIndex)).toEqual([
    { table: "fixture_treasure", item: "Fixture Sword" },
    { table: "fixture_treasure", item: "Fixture Map" },
  ]);
  // The level-gated bolt is still guaranteed once the level is reached.
  expect(guaranteedEntries(placement("11").template, undefined, lootIndex)).toEqual([
    { table: "fixture_odds", item: "Fixture Bolt" },
  ]);
  // The barrel picks one of two parameters, and its second parameter takes one of two tables:
  // only the parameter that is always present counts, and its table guarantees nothing.
  const barrel = placement("13").template;
  expect(guaranteedEntries(barrel, barrel.pick, lootIndex)).toEqual([]);
  // A table named with a chance below 100 guarantees nothing.
  expect(guaranteedEntries(placement("12").template, undefined, lootIndex)).toEqual([
    { table: "fixture_quest_reward", item: "Fixture Map" },
  ]);
});

test("the notable chest has N1 with its relic and quest item, N3 from the treasure pin, both badges, its key, its fact and its ID tag", () => {
  expect(row("D1000000-00000000-00000000-00000010")).toEqual({
    id: "fixture-land/W3AnimatedContainer/D1000000-00000000-00000000-00000010",
    sourceTag: "D2000000-00000000-00000000-00000010",
    className: "W3AnimatedContainer",
    kind: "chest",
    position: { x: 60, y: -40, z: 2 },
    template: 9,
    notable: [
      {
        _tag: "GuaranteedTreasure",
        entries: [
          { table: "fixture_treasure", item: "Fixture Sword" },
          { table: "fixture_treasure", item: "Fixture Map" },
        ],
      },
      {
        _tag: "PinnedByGame",
        featureId: "fixture-land/TreasureHuntMappin/fixture_treasure",
        distance: 1.414,
      },
    ],
    badges: ["quest", "relic"],
    flags: ["locked"],
    key: "Fixture Key",
    factOnOpen: "fixture_chest_opened",
    pins: ["fixture-land/TreasureHuntMappin/fixture_treasure"],
    source: { layer: 1, chunk: 5 },
  });
  expect(containers.templates[9]?.path).toBe("fixtures/containers/treasure_chest.w2ent");
});

test("the sack is not notable, the diagram chest has N1 and N2, and in a quest layer a relic counts but a quest item alone does not (C1)", () => {
  const sack = row("11");
  expect(sack.kind).toBe("sack");
  expect(sack.notable).toBeUndefined();
  expect(sack.badges).toBeUndefined();
  expect(row("12").notable?.map((rule) => rule._tag)).toEqual([
    "GuaranteedTreasure",
    "TreasureHunt",
  ]);
  const questCopy = row("14");
  expect(questCopy.flags).toEqual(["quest-layer"]);
  expect(questCopy.notable?.map((rule) => rule._tag)).toEqual(["GuaranteedTreasure"]);
  expect(questCopy.badges).toEqual(["quest", "relic"]);
  const questBag = row("16");
  expect(questBag.flags).toEqual(["quest-layer"]);
  expect(questBag.notable).toBeUndefined();
  expect(questBag.badges).toEqual(["quest"]);
  // A one-entry table without a chance always gives its item, so the relic chest is notable.
  expect(row("15")).toMatchObject({
    notable: [
      { _tag: "GuaranteedTreasure", entries: [{ table: "fixture_relic", item: "Fixture Sword" }] },
    ],
    badges: ["relic"],
  });
});

test("each beehive pin links its own container, and the hidden hive and the winter repeats link none", () => {
  const hives = containers.containers.filter((entry) => entry.kind === "beehive");
  expect(hives.map((entry) => [entry.id, entry.pins, entry.flags])).toEqual([
    [
      "fixture-land/CBeehiveEntity/C0000000-00000000-00000000-00000002",
      ["fixture-land/Beehive/C0000000-00000000-00000000-00000002"],
      undefined,
    ],
    [
      "fixture-land/CBeehiveEntity/C0000000-00000000-00000000-00000005",
      undefined,
      ["hidden-at-start"],
    ],
    [
      "fixture-land/W3BeehiveStandingEntity/C0000000-00000000-00000000-00000004",
      ["fixture-land/Beehive/C0000000-00000000-00000000-00000004"],
      undefined,
    ],
  ]);
});

test("the barrel in the cave is on the cave's floor, and the hollow tree links its pin without a second pin", () => {
  const barrel = row("13");
  expect(barrel.kind).toBe("barrel");
  expect(containers.floors[barrel.floor ?? -1]).toEqual({
    interior: "C0000000-00000000-00000000-00000001",
    floor: "C0000000-00000000-00000000-00000001.F0000000-00000000-00000000-000000FF",
  });
  const tree = row("W3Container/C0000000-00000000-00000000-00000001");
  expect(tree.pins).toEqual(["fixture-land/HollowTree/C0000000-00000000-00000000-00000001"]);
  expect(containers.templates[tree.template]?.params).toEqual([
    { tables: [{ table: "fixture_tree_gold" }], alwaysPresent: false },
  ]);
  expect(loot.tables.find((table) => table.id === "fixture_tree_gold")?.entries).toEqual([
    { item: "Fixture Coin", quantity: { min: 1, max: 15 }, odds: { _tag: "Guaranteed" } },
  ]);
});

test("the featured file holds exactly the notable and pinned containers, with its own indexes (C6)", () => {
  expect(featured.containers.map((entry) => entry.id)).toEqual([
    "fixture-land/CBeehiveEntity/C0000000-00000000-00000000-00000002",
    "fixture-land/W3AnimatedContainer/D1000000-00000000-00000000-00000010",
    "fixture-land/W3AnimatedContainer/D1000000-00000000-00000000-00000014",
    "fixture-land/W3AnimatedContainer/D1000000-00000000-00000000-00000015",
    "fixture-land/W3AnimatedContainer/D1000000-00000000-00000000-00000017",
    "fixture-land/W3AnimatedContainer/D1000000-00000000-00000000-00000030",
    "fixture-land/W3BeehiveStandingEntity/C0000000-00000000-00000000-00000004",
    "fixture-land/W3Container/C0000000-00000000-00000000-00000001",
    "fixture-land/W3treasureHuntContainer/D1000000-00000000-00000000-00000012",
  ]);
  for (const entry of featured.containers) {
    const full = byId.get(entry.id);
    expect(featured.templates[entry.template]).toEqual(containers.templates[full?.template ?? -1]);
    expect(featured.layers[entry.source.layer]).toEqual(
      containers.layers[full?.source.layer ?? -1],
    );
  }
});

test("the herbs file holds one row per herb, grouped by kind, without the repeat, with the moss on the cave's floor", () => {
  expect(herbs.kinds.map(({ item, count, nameStringId }) => [item, count, nameStringId])).toEqual([
    ["Fixture moss", 1, "9000701"],
    ["Fixture root", 2, "9000700"],
  ]);
  expect(herbs.points).toEqual({ x: [-90, 10, 12], y: [-110, 10, 10], z: [-3, 1, 1] });
  expect(herbs.inside).toEqual([[0, 0]]);
  expect(herbs.floors).toEqual([
    {
      interior: "C0000000-00000000-00000000-00000001",
      floor: "C0000000-00000000-00000000-00000001.F0000000-00000000-00000000-000000FF",
    },
  ]);
  expect(herbId(regionId, "Fixture root", 10, 10, 1)).toBe(
    "fixture-land/W3Herb/Fixture%20root/10/10/1",
  );
});

const feature = (pinType: string, sourceTag: string, x: number, y: number): Feature =>
  Schema.decodeSync(Feature)({
    id: `fixture-land/${pinType}/${sourceTag}`,
    sourceTag,
    kind: pinType,
    pinType,
    position: { x, y, z: 0 },
    expansion: "base",
    source: { bundle: "b", depotPath: "p", recordIndex: 0, contentHash: "" },
  });

test("a treasure pin owns the nearest container within 15 m (N3), repeats are dropped and unknown tables are reported", async () => {
  const chest = placement("10");
  const sack = placement("11");
  const unknown = {
    ...placement("12"),
    guid: "E0000000-00000000-00000000-00000001",
    template: {
      ...placement("12").template,
      params: [
        {
          name: "x",
          tables: [{ table: "nowhere", chance: undefined }],
          use: undefined,
          alwaysPresent: false,
        },
      ],
    },
  };
  const result = await withStageContext({}, (context) => {
    const written = buildContainers(
      context,
      region,
      join(context.dataDir, "regions", "fixture-land"),
      [chest, chest, { ...sack, guid: "E0000000-00000000-00000000-00000002" }, sack, unknown],
      { noLootParam: 0, missingTemplate: 0, noPosition: 0, herbNoPosition: 0 },
      [
        // 1 m from the chest and 3 m from the sack; the contraband pin is out of reach.
        feature("TreasureHuntMappin", "fixture_loot_treasure", 61, -40),
        feature("Contraband", "contraband_far", 200, 200),
      ],
      undefined,
      lootIndex,
      collector.layerHashes,
    );
    return {
      file: Schema.decodeUnknownSync(ContainersFile)(
        readJson(join(context.dataDir, "regions", "fixture-land", written.file)),
      ),
      coverage: context.coverage.build("0.0.0.1"),
    };
  });
  expect(result.file.containers.map((entry) => [entry.id.slice(-2), entry.notable])).toEqual([
    [
      "10",
      [
        {
          _tag: "GuaranteedTreasure",
          entries: [
            { table: "fixture_treasure", item: "Fixture Sword" },
            { table: "fixture_treasure", item: "Fixture Map" },
          ],
        },
        {
          _tag: "PinnedByGame",
          featureId: "fixture-land/TreasureHuntMappin/fixture_loot_treasure",
          distance: 1,
        },
      ],
    ],
    // The first of the two sacks at one place, in layer order, is kept.
    ["02", undefined],
  ]);
  expect(sourceRow(result.coverage, "containers", "fixture-land")).toEqual({
    family: "containers",
    region: "fixture-land",
    found: 5,
    emitted: 2,
    skipped: [
      { reason: "repeats a container of the same class and GUID", count: 1 },
      { reason: "repeats its template within 0.1 m", count: 1 },
      { reason: "unknown-loot-name", count: 1 },
    ],
  });
  expect(result.coverage.unresolved).toEqual([
    {
      kind: "container-loot-table",
      reference: "fixture-land: nowhere",
      reason: "in no loot file; containers: 1",
    },
  ]);
});

test("a Bandit Camp pin owns the camp's chest it stands on, so the chest is not drawn a second time", async () => {
  const file = await withStageContext({}, (context) => {
    const written = buildContainers(
      context,
      region,
      join(context.dataDir, "regions", "fixture-land"),
      [placement("10")],
      { noLootParam: 0, missingTemplate: 0, noPosition: 0, herbNoPosition: 0 },
      [feature("BanditCampfire", "fixture_camp", 60.2, -40)],
      undefined,
      lootIndex,
      collector.layerHashes,
    );
    return Schema.decodeUnknownSync(ContainersFile)(
      readJson(join(context.dataDir, "regions", "fixture-land", written.file)),
    );
  });
  const [chest] = file.containers;
  expect(chest?.pins).toEqual(["fixture-land/BanditCampfire/fixture_camp"]);
  expect(chest?.notable).toContainEqual({
    _tag: "PinnedByGame",
    featureId: "fixture-land/BanditCampfire/fixture_camp",
    distance: 0.2,
  });
});

test("a treasure pin owns the container with treasure evidence before a nearer junk one", async () => {
  // The camp pin stands 1 m from the supply sack and 3 m from the relic chest.
  const file = await withStageContext({}, (context) => {
    const written = buildContainers(
      context,
      region,
      join(context.dataDir, "regions", "fixture-land"),
      [placement("10"), placement("11")],
      { noLootParam: 0, missingTemplate: 0, noPosition: 0, herbNoPosition: 0 },
      [feature("BanditCampfire", "fixture_camp", 63, -40)],
      undefined,
      lootIndex,
      collector.layerHashes,
    );
    return Schema.decodeUnknownSync(ContainersFile)(
      readJson(join(context.dataDir, "regions", "fixture-land", written.file)),
    );
  });
  const pinsOf = (guid: string) => file.containers.find((entry) => entry.id.endsWith(guid))?.pins;
  expect(pinsOf("10")).toEqual(["fixture-land/BanditCampfire/fixture_camp"]);
  expect(pinsOf("11")).toBeUndefined();
});

test("a treasure template is named for the game's treasure, camp chests or point-of-interest loot", () => {
  expect(
    [
      "gameplay/containers/_container_definitions/chest_wooden_container__treasure__q3__novigrad.w2ent",
      "living_world/containers/lw_campfire_chest_q2.w2ent",
      "dlc/bob/data/living_world/containers/poi_bar_a_08_cont.w2ent",
      "gameplay/containers/old_chest_muddy_container__militarycamp_bandits__everywhere.w2ent",
      "gameplay/containers/sack_carry__mine__nml.w2ent",
      "gameplay/containers/windmill_sack_junk.w2ent",
      "dlc/bob/data/gameplay/containers/ep2_loot_junk_poor__barrel_closed_metal_a.w2ent",
    ].map((path) => TREASURE_TEMPLATE.test(path)),
  ).toEqual([true, true, true, true, false, false, false]);
});

test("pin codes are the quest and place codes of a tag, without expansion prefixes; kinds follow the template's name", () => {
  expect(pinCodes("gf200_mp_nml")).toEqual(["gf200"]);
  expect(pinCodes("ep1_mq1104b_Treasure")).toEqual(["mq1104b"]);
  expect(pinCodes("contraband")).toEqual([]);
  expect(kindByName("gameplay/containers/_container_definitions/human_remains/x.w2ent")).toBe(
    "corpse",
  );
  expect(kindByName("environment/barrels/big_barrel_loot.w2ent")).toBe("barrel");
  expect(kindByName("dlc/bob/chests/wooden.w2ent")).toBe("chest");
  expect(kindByName("props/thing.w2ent")).toBe("other");
});

test("a herb without an IdTag keeps an empty tag, and a repeat without one adds no also-tag", async () => {
  const [seed] = collector.herbs();
  if (seed === undefined) throw new Error("no fixture herb");
  const at = (x: number) => Schema.decodeSync(WorldPosition)({ x, y: 500, z: 0 });
  const herb = (guid: string, idTag: string, x: number) => ({
    ...seed,
    guid,
    idTag,
    hiddenAtStart: false,
    position: at(x),
  });
  const file = await withStageContext({}, (context) => {
    const dir = join(context.dataDir, "regions", "fixture-land");
    const written = buildHerbs(
      context,
      region,
      dir,
      [herb("E1", "", 0), herb("E2", "", 0.04), herb("E3", "TAG-3", 0.05), herb("E4", "", 50)],
      0,
      undefined,
      lootIndex,
    );
    return Schema.decodeUnknownSync(HerbsFile)(readJson(join(dir, written.file)));
  });
  expect(file.tags).toEqual(["", ""]);
  expect(file.alsoTags).toEqual([[0, "TAG-3"]]);
});

test("a near index answers the first position within reach, and a strict one excludes the reach itself", () => {
  const position = (x: number) => Schema.decodeSync(WorldPosition)({ x, y: 0, z: 0 });
  const [one, other] = [position(0), position(5)];
  const index = createNearIndex(5);
  index.add("herb", one);
  index.add("herb", other);
  // The scan visits the lower cell first, so the first in range is not the closest.
  expect(index.firstNear("herb", position(5))).toBe(one);
  expect(index.firstNear("herb", position(10))).toBe(other);
  expect(index.near("herb", position(11))).toBe(false);
  expect(index.near("other", position(0))).toBe(false);
  const strict = createNearIndex(5, { strict: true });
  strict.add("herb", one);
  expect(strict.near("herb", position(5))).toBe(false);
  expect(strict.near("herb", position(4.999))).toBe(true);
  expect(strict.firstNear("herb", position(4))).toBe(one);
});

const HIVE = "C0000000-00000000-00000000-00000002";
const buildWith = (
  placements: ReadonlyArray<ReturnType<typeof placement>>,
  pins: ReadonlyArray<Feature>,
) =>
  withStageContext({}, (context) => {
    const written = buildContainers(
      context,
      region,
      join(context.dataDir, "regions", "fixture-land"),
      placements,
      { noLootParam: 0, missingTemplate: 0, noPosition: 0, herbNoPosition: 0 },
      pins,
      undefined,
      lootIndex,
      collector.layerHashes,
    );
    return {
      file: Schema.decodeUnknownSync(ContainersFile)(
        readJson(join(context.dataDir, "regions", "fixture-land", written.file)),
      ),
      coverage: context.coverage.build("0.0.0.1"),
    };
  });

test("a hidden hive copy that sorts first by layer still yields to its visible twin, which keeps the pin", async () => {
  const hive = placement(HIVE);
  const hidden = {
    ...hive,
    guid: "E0000000-00000000-00000000-00000003",
    layer: "a_first/hidden.w2l",
    hiddenAtStart: true,
  };
  const { file, coverage } = await buildWith(
    [hidden, hive],
    [feature("Beehive", HIVE, hive.position.x, hive.position.y)],
  );
  expect(file.containers.map((entry) => [entry.id, entry.pins, entry.flags])).toEqual([
    [`fixture-land/CBeehiveEntity/${HIVE}`, [`fixture-land/Beehive/${HIVE}`], undefined],
  ]);
  expect(sourceRow(coverage, "containers", "fixture-land")?.skipped).toContainEqual({
    reason: "less than 0.2 m from a hollow tree or beehive of its kind",
    count: 1,
  });
});

test("a hollow tree or beehive pin that links no container or several stops the extraction", async () => {
  const hive = placement(HIVE);
  const pin = feature("Beehive", HIVE, hive.position.x, hive.position.y);
  await expect(buildWith([], [pin])).rejects.toThrow(
    `fixture-land/Beehive/${HIVE} links 0 containers`,
  );
  // Another class with the same GUID, 1 m away, is no repeat and links the same pin.
  const twin = {
    ...hive,
    className: "W3BeehiveStandingEntity",
    position: Schema.decodeSync(WorldPosition)({ ...hive.position, x: hive.position.x + 1 }),
  };
  await expect(buildWith([hive, twin], [pin])).rejects.toThrow(
    `fixture-land/Beehive/${HIVE} links 2 containers`,
  );
});

test("a template names its containers by its displayName when the text table has it, and a dead name is left out", () => {
  const chest = row("D1000000-00000000-00000000-00000010");
  expect(containers.templates[chest.template]?.nameStringId).toBe("9000722");
  const sack = row("11");
  expect(containers.templates[sack.template]?.path).toBe("fixtures/containers/supply_sack.w2ent");
  expect(containers.templates[sack.template]?.nameStringId).toBeUndefined();
  expect(atlas.coverage).toBeDefined();
  const coverage = readJson(join(out, atlas.coverage)) as {
    readonly unresolved: ReadonlyArray<{ readonly reference: string }>;
  };
  expect(coverage.unresolved.map(({ reference }) => reference)).not.toContain("9000799");
});

test("a name that names another kind of container is left out; one that names no kind stays", async () => {
  const bag = containers.templates.find(
    ({ path }) => path === "fixtures/containers/quest_bag.w2ent",
  );
  expect(bag).toBeDefined();
  expect(bag?.nameStringId).toBeUndefined();
  expect(
    [
      "treasure chest",
      "adventurer",
      "stash",
      "ravens' nest",
      "jester",
      "strongbox",
      "deadwood",
      "baggage",
      "wooden box",
      "wooden crates",
    ].map(kindWord),
  ).toEqual([
    "chest",
    "other",
    "other",
    "other",
    "other",
    "other",
    "other",
    "other",
    "crate",
    "crate",
  ]);
  const strongboxId = 9000901;
  const boxId = 9000902;
  const chest = placement("10");
  const sack = placement("11");
  const file = await withStageContext(
    { useString: (id) => Schema.decodeSync(StringId)(String(id)) },
    (context) => {
      const strings = new Map(context.english.strings);
      strings.set(strongboxId, "Strongbox");
      strings.set(boxId, "Wooden Box");
      const written = buildContainers(
        { ...context, english: { ...context.english, strings } },
        region,
        join(context.dataDir, "regions", "fixture-land"),
        [
          { ...chest, template: { ...chest.template, displayName: strongboxId } },
          { ...sack, template: { ...sack.template, displayName: boxId } },
        ],
        { noLootParam: 0, missingTemplate: 0, noPosition: 0, herbNoPosition: 0 },
        [],
        undefined,
        lootIndex,
        collector.layerHashes,
      );
      return Schema.decodeUnknownSync(ContainersFile)(
        readJson(join(context.dataDir, "regions", "fixture-land", written.file)),
      );
    },
  );
  expect(file.templates.map(({ path, nameStringId }) => [path, nameStringId])).toEqual([
    ["fixtures/containers/supply_sack.w2ent", undefined],
    ["fixtures/containers/treasure_chest.w2ent", String(strongboxId)],
  ]);
});

test("a template of kind other keeps a name that names another kind; the other kinds lose it", async () => {
  const chest = placement("10");
  const sack = placement("11");
  const casket = {
    ...chest,
    template: { ...chest.template, path: "fixtures/containers/casino_casket.w2ent" },
  };
  expect(kindByName(casket.template.path)).toBe("other");
  const named = await withStageContext(
    { useString: (id) => Schema.decodeSync(StringId)(String(id)) },
    (context) => {
      const strings = new Map(context.english.strings);
      strings.set(9000903, "Treasure Chest");
      const written = buildContainers(
        { ...context, english: { ...context.english, strings } },
        region,
        join(context.dataDir, "regions", "fixture-land"),
        [
          { ...casket, template: { ...casket.template, displayName: 9000903 } },
          { ...sack, template: { ...sack.template, displayName: 9000903 } },
        ],
        { noLootParam: 0, missingTemplate: 0, noPosition: 0, herbNoPosition: 0 },
        [],
        undefined,
        lootIndex,
        collector.layerHashes,
      );
      return Schema.decodeUnknownSync(ContainersFile)(
        readJson(join(context.dataDir, "regions", "fixture-land", written.file)),
      );
    },
  );
  expect(named.templates.map(({ path, nameStringId }) => [path, nameStringId])).toEqual([
    ["fixtures/containers/casino_casket.w2ent", "9000903"],
    ["fixtures/containers/supply_sack.w2ent", undefined],
  ]);
});

test("the featured file counts the full file's containers, and a container in an add-on's layer keeps its expansion", async () => {
  expect(featured.total).toBe(containers.containers.length);
  expect(containers.total).toBeUndefined();
  expect(containers.containers.every((entry) => entry.expansion === undefined)).toBe(true);
  const sack = placement("11");
  const { file } = await buildWith(
    [{ ...sack, layer: "dlc/bob/data/levels/bob/fixture/loot.w2l" }],
    [],
  );
  expect(file.containers.map((entry) => entry.expansion)).toEqual(["blood-and-wine"]);
});

test("an Abandoned Site or Hanse Base pin owns only a container with treasure evidence, never the junk beside it", async () => {
  // Each pin stands 1 m from the supply sack; the relic chest is 3 m away.
  const site = feature("RescuingTown", "fixture_site", 63, -40);
  const { file } = await buildWith([placement("10"), placement("11")], [site]);
  const pinsOf = (guid: string) => file.containers.find((entry) => entry.id.endsWith(guid))?.pins;
  expect(pinsOf("10")).toEqual(["fixture-land/RescuingTown/fixture_site"]);
  expect(pinsOf("11")).toBeUndefined();
  const base = feature("Hideout", "fixture_base", 63, -40);
  const { file: junkOnly } = await buildWith([placement("11")], [base]);
  expect(junkOnly.containers.map((entry) => entry.pins)).toEqual([undefined]);
});

const ownersOf = async (
  pins: ReadonlyArray<Feature>,
  placements: ReadonlyArray<ReturnType<typeof placement>>,
) => {
  const file = await withStageContext({}, (context) => {
    const written = buildContainers(
      context,
      region,
      join(context.dataDir, "regions", "fixture-land"),
      placements,
      { noLootParam: 0, missingTemplate: 0, noPosition: 0, herbNoPosition: 0 },
      pins,
      undefined,
      lootIndex,
      collector.layerHashes,
    );
    return Schema.decodeUnknownSync(ContainersFile)(
      readJson(join(context.dataDir, "regions", "fixture-land", written.file)),
    );
  });
  return new Map(file.containers.map((entry) => [entry.id.slice(-2), entry]));
};

test("a monster nest is a container of kind other, and the nest pin on it owns it without a second pin", async () => {
  expect(placement("18").className).toBe("CMonsterNestEntity");
  const nest = row("18");
  expect(nest.kind).toBe("other");
  expect(nest.pins).toBeUndefined();
  // The pin stands 0.003 m off the nest, as the game's nest pins do (at most 0.007 m).
  const owned = await ownersOf(
    [feature("MonsterNest", "fixture_nest", -20.003, 60)],
    [placement("18"), placement("11")],
  );
  expect(owned.get("18")?.pins).toEqual(["fixture-land/MonsterNest/fixture_nest"]);
  expect(owned.get("18")?.notable).toEqual([
    { _tag: "PinnedByGame", featureId: "fixture-land/MonsterNest/fixture_nest", distance: 0.003 },
  ]);
  expect(owned.get("11")?.pins).toBeUndefined();
});

test("a nest pin owns only a nest within a metre: a sack beside it is never taken, nor a nest 2 m off", async () => {
  // The sack is 5 m from the pin and the nest 2 m: the pin owns neither.
  const none = await ownersOf(
    [feature("MonsterNest", "quest_rat_nest", 59, -40)],
    [
      placement("11"),
      { ...placement("18"), position: Schema.decodeSync(WorldPosition)({ x: 61, y: -40, z: 2 }) },
    ],
  );
  expect([...none.values()].flatMap((entry) => entry.pins ?? [])).toEqual([]);
  // An infested vineyard stands on its nest the same way.
  const vineyard = await ownersOf(
    [feature("InfestedVineyard", "fixture_vineyard", -20, 60.5)],
    [placement("18")],
  );
  expect(vineyard.get("18")?.pins).toEqual(["fixture-land/InfestedVineyard/fixture_vineyard"]);
  // A sack inside the metre and closer than the nest is still not the pin's: it takes the nest.
  const at = (x: number) => Schema.decodeSync(WorldPosition)({ x, y: -40, z: 2 });
  const closer = await ownersOf(
    [feature("MonsterNest", "quest_rat_nest", 59, -40)],
    [
      { ...placement("11"), position: at(59.2) },
      { ...placement("18"), position: at(59.9) },
    ],
  );
  expect(closer.get("11")?.pins).toBeUndefined();
  expect(closer.get("18")?.pins).toEqual(["fixture-land/MonsterNest/quest_rat_nest"]);
});

test("a treasure pin never takes a nest, even the nearest container", async () => {
  const owned = await ownersOf(
    [feature("BossAndTreasure", "fixture_boss", -20, 61)],
    [placement("18"), placement("10")],
  );
  expect(owned.get("18")?.pins).toBeUndefined();
  expect(owned.get("10")?.pins).toBeUndefined();
  // A sack beside the same pin is its container, and the nest stays unowned.
  const beside = await ownersOf(
    [feature("PlayerStashDiscoverable", "fixture_stash", -20, 61)],
    [
      placement("18"),
      { ...placement("11"), position: Schema.decodeSync(WorldPosition)({ x: -20, y: 62, z: 0 }) },
    ],
  );
  expect(beside.get("18")?.pins).toBeUndefined();
  expect(beside.get("11")?.pins).toEqual(["fixture-land/PlayerStashDiscoverable/fixture_stash"]);
});

test("the discoverable player stash is a treasure pin like the plain one", async () => {
  const owned = await ownersOf(
    [feature("PlayerStashDiscoverable", "fixture_stash", 60.1, -40)],
    [placement("10")],
  );
  expect(owned.get("10")?.pins).toEqual(["fixture-land/PlayerStashDiscoverable/fixture_stash"]);
});
