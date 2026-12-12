import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Order, Schema } from "effect";
import { expect, test } from "vitest";
import { ITEM_DETAIL_SHARDS } from "../../src/data/item-details.ts";
import { completionKeys, completionTags } from "../../src/data/completion.ts";
import {
  type AtlasEntry,
  BestiaryFile,
  CompletionFile,
  CompletionKeysFile,
  ContainersFile,
  type Feature,
  HerbsFile,
  LegendFile,
  MerchantsFile,
  MonstersFile,
  QuestIndex,
  SearchFile,
  StringId,
  StringsFile,
} from "../../src/data/schema.ts";
import { i18nReady } from "../../src/i18n/i18n.ts";
import { buildIndex } from "../../src/search/index.ts";
import { openBundle } from "../../tools/extract/bundles.ts";
import { gamePaths, openGame } from "../../tools/extract/game.ts";
import { AREAS_FILE } from "../../tools/extract/regions.ts";
import { EXPORT_MARKER, runExtract } from "../../tools/extract/run.ts";
import { NOT_IN_ENGLISH } from "../../tools/extract/game-ui.ts";
import { GAME_UI_FIXTURE } from "../../tools/fixtures/game-ui.ts";
import gameUi from "../../src/i18n/game-ui.json" with { type: "json" };
import { UI_MOVIES } from "../../tools/extract/ui-elements.ts";
import { WORLD_CLASS, areaFile, areaRecord, emptyResource } from "../../tools/fixtures/regions.ts";
import {
  HOUND_CONTRACT,
  WOLF_GUID,
  WOLF_JOURNAL,
  WOLF_N,
  paragraphGuid,
} from "../../tools/fixtures/bestiary.ts";
import { contentHash } from "../../tools/hash.ts";
import {
  contentsOf,
  emptyDir,
  filesOf,
  fixtureGame,
  loadAtlas,
  readJson,
  sourceRow,
  tempDir,
} from "./helpers.ts";

const extract = (gameRoot: string, out: string): Promise<AtlasEntry> =>
  runExtract({ gameRoot, out, detailRegions: ["fixture-land"] });

const BASE_PINS = "game/hub_pins/fixture_land.w2em";
const EXPANSION_PINS = "dlc/ep1/data/game/hub_pins/fixture_land.w2em";
const HASH = /^[0-9a-f]{16}$/;

// One run that the read-only tests share.
const gameRoot = fixtureGame();
const out = emptyDir();
const entry = await extract(gameRoot, out);
const data = loadAtlas(out);
const featureById = new Map<string, Feature>(
  data.features.features.map((feature) => [feature.id, feature]),
);

test("the output is atlas.json, the marker and hashed files under data", () => {
  // A tile is named `<y>.webp` inside a hashed directory, a floor picture by its picture name
  // and a joined level picture by its hash inside one, so these are left out here.
  const files = filesOf(out).filter(
    (name) => !name.includes("/tiles/") && !name.includes("/floors-") && !name.includes("/plans-"),
  );
  // Each pin's pictures are in data/pins, the files of identical ratios written once.
  const pictures = files.filter((name) => name.startsWith("data/pins/"));
  expect(
    new Set(
      pictures.map((name) => name.replace(/-(?:map|legend)\.[0-9a-f]{16}\.(?:svg|webp)$/, "")),
    ),
  ).toEqual(
    new Set(
      [
        "Archmaster",
        "ArmorRepairTable",
        "Beehive",
        "Blacksmith",
        "Container",
        "Corpse",
        "Entrance",
        "GwentPlayer",
        "Herb",
        "Herbalist",
        "HollowTree",
        "Innkeeper",
        "QuestReturn",
        "RoadSign",
        "Shopkeeper",
        "Whetstone",
      ].map((id) => `data/pins/${id}`),
    ),
  );
  expect(files.filter((name) => name.startsWith("data/items/details-"))).toHaveLength(
    ITEM_DETAIL_SHARDS,
  );
  expect(
    files
      .filter((name) => !name.startsWith("data/pins/") && !name.startsWith("data/items/details-"))
      .map((name) => name.replace(/\.[0-9a-f]{16}\./, ".<hash>.")),
  ).toEqual([
    "atlas.json",
    "data/.atlas-export",
    "data/bestiary.<hash>.json",
    "data/bestiary/bestiary_fixture_bat_icon.<hash>.webp",
    "data/bestiary/bestiary_fixture_bat_picture.<hash>.webp",
    "data/bestiary/bestiary_fixture_wolf_icon.<hash>.webp",
    "data/bestiary/bestiary_fixture_wolf_picture.<hash>.webp",
    "data/completion-keys.<hash>.json",
    "data/completion.<hash>.json",
    "data/coverage.<hash>.json",
    "data/gwent.<hash>.json",
    "data/gwent/fixture_hero_art-small.<hash>.webp",
    "data/gwent/fixture_hero_art.<hash>.webp",
    "data/items/catalog.<hash>.json",
    "data/items/fixture_loaf_64x64.<hash>.webp",
    "data/items/fixture_map_64x64.<hash>.webp",
    "data/items/fixture_sword_64x128.<hash>.webp",
    "data/legend.<hash>.json",
    "data/loot.<hash>.json",
    "data/pin-symbols.<hash>.json",
    "data/regions/fixture-land/container-floors.<hash>.json",
    "data/regions/fixture-land/containers-featured.<hash>.json",
    "data/regions/fixture-land/containers.<hash>.json",
    "data/regions/fixture-land/features.<hash>.json",
    "data/regions/fixture-land/herbs.<hash>.json",
    "data/regions/fixture-land/interiors.<hash>.json",
    "data/regions/fixture-land/manifest.<hash>.json",
    "data/regions/fixture-land/merchants.<hash>.json",
    "data/regions/fixture-land/monsters.<hash>.json",
    "data/regions/fixture-land/quests.<hash>.json",
    "data/search.<hash>.json",
    "data/strings/bestiary-en.<hash>.json",
    "data/strings/bestiary-ru.<hash>.json",
    "data/strings/en.<hash>.json",
    "data/strings/items-en.<hash>.json",
    "data/strings/items-ru.<hash>.json",
    "data/strings/ru.<hash>.json",
    "data/ui/world-backdrop.<hash>.webp",
    "data/ui/world-edge.<hash>.webp",
    "data/ui/world-fixture_land-rest.<hash>.svg",
    "data/world-view.<hash>.json",
  ]);
  expect(EXPORT_MARKER).toBe(".atlas-export");
  // One fixed line, so two runs write the same bytes.
  expect(readFileSync(join(out, "data", EXPORT_MARKER), "utf8")).toMatch(
    /^[^\n]*extractor[^\n]*\n$/,
  );
  const hashed = files.filter((file) => file.startsWith("data/") && !file.endsWith(EXPORT_MARKER));
  for (const name of hashed) {
    expect(name, name).toContain(`.${contentHash(readFileSync(join(out, name)))}.`);
  }
  expect(data.atlas).toEqual(entry);
  expect(readJson(join(out, "atlas.json"))).toEqual({
    schemaVersion: 1,
    gameBuild: "0.0.0.1",
    regions: [
      {
        id: "fixture-land",
        manifest: expect.stringMatching(
          /^data\/regions\/fixture-land\/manifest\.[0-9a-f]{16}\.json$/,
        ),
        nameStringIds: ["9000000"],
        // The pins fixture's mounter names the winter world beside the area's own.
        worlds: [
          "levels/fixture_land/fixture_land.w2w",
          "levels/fixture_land_winter/fixture_land.w2w",
        ],
        // Its herbs file carries IdTags, so a save tracks its herbs.
        herbTags: true,
      },
    ],
    locales: [
      {
        tag: "en",
        table: "en",
        strings: expect.stringMatching(/^data\/strings\/en\.[0-9a-f]{16}\.json$/),
        itemStrings: expect.stringMatching(/^data\/strings\/items-en\.[0-9a-f]{16}\.json$/),
        bestiaryStrings: expect.stringMatching(/^data\/strings\/bestiary-en\.[0-9a-f]{16}\.json$/),
      },
      {
        tag: "ru",
        table: "ru",
        strings: expect.stringMatching(/^data\/strings\/ru\.[0-9a-f]{16}\.json$/),
        itemStrings: expect.stringMatching(/^data\/strings\/items-ru\.[0-9a-f]{16}\.json$/),
        bestiaryStrings: expect.stringMatching(/^data\/strings\/bestiary-ru\.[0-9a-f]{16}\.json$/),
      },
    ],
    bestiary: expect.stringMatching(/^data\/bestiary\.[0-9a-f]{16}\.json$/),
    coverage: expect.stringMatching(/^data\/coverage\.[0-9a-f]{16}\.json$/),
    completion: expect.stringMatching(/^data\/completion\.[0-9a-f]{16}\.json$/),
    completionKeys: expect.stringMatching(/^data\/completion-keys\.[0-9a-f]{16}\.json$/),
    gwent: expect.stringMatching(/^data\/gwent\.[0-9a-f]{16}\.json$/),
    itemCatalog: expect.stringMatching(/^data\/items\/catalog\.[0-9a-f]{16}\.json$/),
    legend: expect.stringMatching(/^data\/legend\.[0-9a-f]{16}\.json$/),
    loot: expect.stringMatching(/^data\/loot\.[0-9a-f]{16}\.json$/),
    pinSymbols: expect.stringMatching(/^data\/pin-symbols\.[0-9a-f]{16}\.json$/),
    search: expect.stringMatching(/^data\/search\.[0-9a-f]{16}\.json$/),
    worldView: expect.stringMatching(/^data\/world-view\.[0-9a-f]{16}\.json$/),
  });
});

test("each shipped locale holds the English string IDs, falling back to English by ID", () => {
  const filesOfLocale = (tag: string) => {
    const locale = entry.locales.find((candidate) => candidate.tag === tag);
    const read = (file: string | undefined) =>
      Schema.decodeUnknownSync(StringsFile)(readJson(join(out, file ?? "")));
    return { strings: read(locale?.strings), items: read(locale?.itemStrings) };
  };
  const en = filesOfLocale("en");
  const ru = filesOfLocale("ru");
  expect(ru.strings.locale).toBe("ru");
  expect(Object.keys(ru.strings.strings).toSorted()).toEqual(
    Object.keys(en.strings.strings).toSorted(),
  );
  expect(Object.keys(ru.items.strings).toSorted()).toEqual(
    Object.keys(en.items.strings).toSorted(),
  );
  // Translated texts by their first characters, and the fixture's missing texts in English.
  const ruText = { ...ru.strings.strings, ...ru.items.strings };
  const firstCharacters = (id: string) => ruText[Schema.decodeSync(StringId)(id)]?.slice(0, 4);
  expect(["9000000", "9000400", "9000740", "9000001", "9000742"].map(firstCharacters)).toEqual([
    "Фикс",
    "Пору",
    "Гриф",
    "Fixt",
    "Fixt",
  ]);
  // The `ar` table is found and counted but not shipped; the strings fallback and the item strings fallback are counted apart.
  expect(data.coverage.locales).toEqual([
    {
      table: "ar",
      tag: "ar",
      files: ["content/content0/ar.w3strings"],
      shipped: false,
      fallbacks: { strings: 0, itemStrings: 0 },
    },
    {
      table: "en",
      tag: "en",
      files: ["content/content0/en.w3strings"],
      shipped: true,
      fallbacks: { strings: 0, itemStrings: 0 },
    },
    {
      table: "ru",
      tag: "ru",
      files: ["content/content0/ru.w3strings"],
      shipped: true,
      fallbacks: { strings: 1, itemStrings: 1 },
    },
  ]);
});

test("the completion files hold the region's legend counts, by the region page's own rule", () => {
  const regionFile = <S extends Schema.ConstraintDecoder<unknown>>(
    file: string | undefined,
    schema: S,
  ): S["Type"] =>
    Schema.decodeUnknownSync(schema)(readJson(join(out, "data/regions/fixture-land", file ?? "")));
  const sources = {
    features: data.features.features,
    featured: regionFile(data.manifest.files.featuredContainers, ContainersFile),
    quests: regionFile(data.manifest.files.quests, QuestIndex),
    merchants: regionFile(data.manifest.files.merchants, MerchantsFile),
  };
  const groups = completionKeys(sources);
  const tags = completionTags(sources);
  const keys = Schema.decodeUnknownSync(CompletionKeysFile)(
    readJson(join(out, entry.completionKeys ?? "")),
  );
  const totals = Schema.decodeUnknownSync(CompletionFile)(
    readJson(join(out, entry.completion ?? "")),
  );
  expect(keys).toEqual({ regions: [{ region: "fixture-land", groups, tags }] });
  // Every pin a save gives evidence for carries its tag, under the key its mark is stored by.
  expect(tags.length).toBeGreaterThan(0);
  expect(tags.map(([, , pinType]) => pinType)).toContain("RoadSign");
  expect(totals.regions[0]?.groups).toEqual(
    groups.map(({ group, keys: members }) => ({ group, total: members.length })),
  );
  // Every pin and quest of the fixture is in one group, and only notable containers count.
  const counted = groups.flatMap(({ keys: members }) => members);
  expect(counted.filter((key) => key.startsWith("quest:"))).toHaveLength(
    regionFile(data.manifest.files.quests, QuestIndex).quests.length,
  );
  expect(groups.map(({ group }) => group)).toEqual(
    expect.arrayContaining(["general", "exploration", "notable", "merchants"]),
  );
});

test("each herb row carries its IdTag, and a herb repeating a place adds its tag to the row it repeats", () => {
  const herbs = Schema.decodeUnknownSync(HerbsFile)(
    readJson(join(out, "data/regions/fixture-land", data.manifest.files.herbs ?? "")),
  );
  const rowAt = (x: number, y: number) =>
    herbs.points.x.findIndex((value, row) => value === x && herbs.points.y[row] === y);
  // Fixture herbs 01, 02 and 04 are kept; 03 stands 0.045 m from 01, so it repeats its place.
  expect(herbs.tags).toHaveLength(herbs.points.x.length);
  expect(herbs.tags).toHaveLength(3);
  expect(herbs.tags?.[rowAt(10, 10)]).toBe("D3000000-00000000-00000000-00000001");
  expect(herbs.tags?.[rowAt(12, 10)]).toBe("D3000000-00000000-00000000-00000002");
  expect(herbs.tags?.[rowAt(-90, -110)]).toBe("D3000000-00000000-00000000-00000004");
  expect(herbs.alsoTags).toEqual([[rowAt(10, 10), "D3000000-00000000-00000000-00000003"]]);
});

test("the region manifest has the map's bounds and both layers", () => {
  expect(data.manifest).toEqual({
    id: "fixture-land",
    gameWorld: "fixture_land",
    bounds: { minX: -256, minY: -256, maxX: 256, maxY: 256 },
    layers: [
      expect.objectContaining({ _tag: "Available", kind: "regional" }),
      expect.objectContaining({ _tag: "Available", kind: "outdoor" }),
    ],
    controlPoints: expect.any(Array),
    files: {
      containers: expect.stringMatching(/^containers\.[0-9a-f]{16}\.json$/),
      featuredContainers: expect.stringMatching(/^containers-featured\.[0-9a-f]{16}\.json$/),
      containerFloors: expect.stringMatching(/^container-floors\.[0-9a-f]{16}\.json$/),
      features: expect.stringMatching(/^features\.[0-9a-f]{16}\.json$/),
      herbs: expect.stringMatching(/^herbs\.[0-9a-f]{16}\.json$/),
      interiors: expect.stringMatching(/^interiors\.[0-9a-f]{16}\.json$/),
      merchants: expect.stringMatching(/^merchants\.[0-9a-f]{16}\.json$/),
      monsters: expect.stringMatching(/^monsters\.[0-9a-f]{16}\.json$/),
      quests: expect.stringMatching(/^quests\.[0-9a-f]{16}\.json$/),
    },
    hasHerbs: true,
  });
  expect(data.features.region).toBe("fixture-land");
  expect(featureById.get("fixture-land/GwentPlayer/fixture_innkeeper")?.pairedMerchants).toEqual([
    "fixture-land/Innkeeper/fixture_innkeeper",
  ]);
});

test("the bestiary ships the entries a family holds, with their links and descriptions", () => {
  const bestiary = Schema.decodeUnknownSync(BestiaryFile)(
    readJson(join(out, entry.bestiary ?? "")),
  );
  expect(bestiary.families).toEqual([{ id: "FixtureBeasts", nameStringId: "9001100" }]);
  expect(bestiary.labels).toEqual({
    effects: [{ effect: "Knockdown", nameStringId: "9001132" }],
    health: [{ type: "Essence", nameStringId: "9001133" }],
  });
  expect(bestiary.entries.map(({ tag }) => tag)).toEqual([
    "FixtureBat",
    "FixtureHound",
    "FixtureWolf",
  ]);
  const wolf = bestiary.entries.find(({ tag }) => tag === "FixtureWolf");
  expect(wolf).toMatchObject({
    id: WOLF_GUID,
    nameStringId: "9001101",
    family: 0,
    weaknesses: [
      { _tag: "Item", item: "Fixture Bolt" },
      { _tag: "Sign", sign: "Igni", labelStringId: "9001130" },
    ],
    descriptions: [
      { stringId: "9001110", guid: paragraphGuid(WOLF_N, 0) },
      { stringId: "9001111", guid: paragraphGuid(WOLF_N, 1) },
    ],
    drops: ["_monster__Fixture_wolf"],
    // The second wolf template names no loot, so the table is no sure drop of the entry.
    uncertainDrops: ["_monster__Fixture_wolf"],
    quests: [],
    expansion: "base",
    regions: [{ region: "fixture-land", spawns: 1 }],
    source: { depotPath: WOLF_JOURNAL, recordIndex: 0 },
  });
  expect(wolf?.icon).toMatch(/^data\/bestiary\/bestiary_fixture_wolf_icon\./);
  const hound = bestiary.entries.find(({ tag }) => tag === "FixtureHound");
  expect(hound).toMatchObject({
    drops: ["_monster__Fixture_wolf", "_monster_add__Fixture_trophies"],
    quests: ["A0000000-00000000-00000000-00000002"],
  });
  expect(hound?.uncertainDrops).toBeUndefined();
  expect(bestiary.quests).toEqual([
    { id: "A0000000-00000000-00000000-00000002", titleStringId: "9000413" },
  ]);
  // The fixture's wolf encounter joins through the kill rule; its entry lists the region. The big
  // wolves' level initializer sets level 12, which their abilities lift to 14.
  const monsters = Schema.decodeUnknownSync(MonstersFile)(
    readJson(join(out, "data/regions/fixture-land", data.manifest.files.monsters ?? "")),
  );
  expect(monsters.spawns.map(({ id, entries }) => ({ id, entries }))).toEqual([
    {
      id: "fixture-land/Encounter/fixture_wolves",
      entries: [
        {
          entry: WOLF_GUID,
          level: 5,
          levelMax: 14,
          // Level 5 and 12 give 4 and 11 level bonuses of 1 % each; the pack adds poison.
          healthType: "Vitality",
          resistances: [
            { type: "Fire", value: -0.2 },
            { type: "Poison", value: 0.15, valueMax: 0.25 },
            { type: "Burning", value: 0.04, valueMax: 0.11 },
            { type: "Force", value: 0.04, valueMax: 0.11 },
            { type: "Shock", value: 0.04, valueMax: 0.11 },
            { type: "Will", value: 0.04, valueMax: 0.11 },
          ],
          // Both share knockdown; burning only one has; the player's own buffs drop out.
          immunities: ["Knockdown"],
          // The trophy both carry; the claws are `NoDrop`.
          carries: ["Fixture Wolf trophy"],
          // The table its own wolves name, not the entry's union; one wolf drops it with a chance.
          drops: ["_monster__Fixture_wolf"],
          uncertainDrops: ["_monster__Fixture_wolf"],
        },
      ],
    },
  ]);
  const bat = bestiary.entries.find(({ tag }) => tag === "FixtureBat");
  expect(bat).toMatchObject({
    healthTypes: [{ type: "Essence", kinds: 1 }],
    // Its flying combat tree; the big wolf's flying spawn animation is no flight.
    flies: true,
    // 150 % bleeding resistance is capped at 100 %; level 30 gives 29 monster level bonuses.
    resistances: [
      { type: "Poison", min: 1, max: 1 },
      { type: "Bleeding", min: 1, max: 1 },
      { type: "Burning", min: 0.29, max: 0.29 },
      { type: "Force", min: 0.29, max: 0.29 },
      { type: "Shock", min: 0.29, max: 0.29 },
      { type: "Will", min: 0.29, max: 0.29 },
    ],
    immunities: ["Poison", "Bleeding", "AxiiGuardMe"],
    oils: ["Fixture Vampire Oil 1"],
    carries: ["Fixture Bat mutagen"],
  });
  expect(bat?.regenerates).toBeUndefined();
  expect(hound).toMatchObject({
    regenerates: true,
    oils: ["Fixture Beast Oil 1"],
    // The contract hound at 12, the quest hound that includes it at its own 7.
    levels: { min: 7, max: 12 },
  });
  expect(hound?.flies).toBeUndefined();
  // The spirit wolf's essence mixes the health types, and so does the guard, whose health is its
  // one level bonus; the spawn's two wolves give the levels, the wolves no spawn places do not.
  // Not every wolf shares an immunity.
  expect(wolf).toMatchObject({
    healthTypes: [
      { type: "Vitality", kinds: 7 },
      { type: "Essence", kinds: 2 },
    ],
    levels: { min: 5, max: 14 },
    carries: ["Fixture Wolf trophy"],
  });
  expect(wolf?.immunities).toBeUndefined();
  const [english, russian] = entry.locales.map((locale) =>
    Schema.decodeUnknownSync(StringsFile)(readJson(join(out, locale.bestiaryStrings ?? ""))),
  );
  expect(english?.strings).toEqual({
    "9001110": "The fixture wolf hunts in packs.",
    "9001111": "Later in the story, more about the fixture wolf.",
    "9001112": "A hound a contract asks for.",
    "9001113": "A bat of the add-on.",
  });
  expect(Object.keys(russian?.strings ?? {})).toEqual(Object.keys(english?.strings ?? {}));
  // The descriptions ship in the bestiary strings only.
  const main = Schema.decodeUnknownSync(StringsFile)(
    readJson(join(out, entry.locales[0]?.strings ?? "")),
  );
  expect(Object.keys(main.strings)).not.toContain("9001110");
  expect(Object.entries(main.strings)).toContainEqual(["9001101", "Fixture Wolf"]);
  const row = (family: string) => data.coverage.sources.find((source) => source.family === family);
  expect(row("bestiary-entries")).toEqual({
    family: "bestiary-entries",
    found: 5,
    emitted: 3,
    skipped: [
      { reason: "name without text", count: 1 },
      { reason: "no family", count: 1 },
    ],
  });
  expect(row("bestiary-rules")).toMatchObject({ found: 4, emitted: 4 });
  // The wolf's nine templates, the hound's contract, the bat, two cloaks and the quest hound; not
  // the ghost, the bandit, the ungated cloak or the two quest templates the rules exclude.
  expect(row("monster-templates")).toMatchObject({ found: 19, emitted: 14 });
  expect(row("bestiary-art")).toMatchObject({ found: 6, emitted: 4 });
  expect(data.coverage.unresolved).toContainEqual({
    kind: "monster-template",
    reference: HOUND_CONTRACT,
    reason: `the rule gives ${WOLF_GUID}; the entry's own template wins`,
  });
});

test("the two same-named pins become ~1 and ~2 with different sources and one collision entry", () => {
  expect([...featureById.keys()]).toEqual([
    "fixture-land/ArmorRepairTable/Repair%20Table",
    "fixture-land/Beehive/C0000000-00000000-00000000-00000002",
    "fixture-land/Beehive/C0000000-00000000-00000000-00000004",
    "fixture-land/Entrance/fixture_cave_back",
    "fixture-land/Entrance/fixture_cave_mouth",
    "fixture-land/Entrance/fixture_far_door",
    "fixture-land/Entrance/fixture_house_door",
    "fixture-land/Entrance/fixture_quest_vault_entrance",
    "fixture-land/GwentPlayer/fixture_innkeeper",
    "fixture-land/HollowTree/C0000000-00000000-00000000-00000001",
    "fixture-land/NoticeBoard/fixture_quest_board",
    "fixture-land/RoadSign/fixture_crossing",
    "fixture-land/TreasureHuntMappin/fixture_treasure",
    "fixture-land/Whetstone/Whetstone~1",
    "fixture-land/Whetstone/Whetstone~2",
  ]);
  expect(featureById.get("fixture-land/Whetstone/Whetstone~1")).toMatchObject({
    sourceTag: "Whetstone",
    position: { x: 60, y: -70, z: 3 },
    expansion: "hearts-of-stone",
    source: { bundle: "ep1.bundle", depotPath: EXPANSION_PINS, recordIndex: 0 },
  });
  expect(featureById.get("fixture-land/Whetstone/Whetstone~2")).toMatchObject({
    sourceTag: "Whetstone",
    position: { x: -20, y: 30, z: 2 },
    expansion: "base",
    source: { bundle: "startup.bundle", depotPath: BASE_PINS, recordIndex: 1 },
  });
  expect(data.coverage.collisions).toEqual([
    {
      region: "fixture-land",
      kind: "Whetstone",
      sourceTag: "Whetstone",
      ids: ["fixture-land/Whetstone/Whetstone~1", "fixture-land/Whetstone/Whetstone~2"],
    },
  ]);
});

test("the signpost keeps its position, its teleport position, its name and its source", () => {
  const game = openGame(gameRoot);
  expect(featureById.get("fixture-land/RoadSign/fixture_crossing")).toEqual({
    id: "fixture-land/RoadSign/fixture_crossing",
    sourceTag: "fixture_crossing",
    kind: "pin",
    pinType: "RoadSign",
    position: { x: 100, y: 50, z: 5 },
    teleportPosition: { x: 102, y: 48, z: 5.5 },
    nameStringId: "9000001",
    descriptionStringId: "9000602",
    expansion: "base",
    source: {
      bundle: "startup.bundle",
      depotPath: BASE_PINS,
      recordIndex: 0,
      contentHash: contentHash(game.read(BASE_PINS)),
    },
  });
  game.close();
});

test("a tag with a space and capitals is escaped in the ID and exact in sourceTag", () => {
  const table = featureById.get("fixture-land/ArmorRepairTable/Repair%20Table");
  expect(table).toMatchObject({
    sourceTag: "Repair Table",
    pinType: "ArmorRepairTable",
    source: { depotPath: BASE_PINS, recordIndex: 2 },
  });
  expect(table?.source.contentHash).toMatch(HASH);
  expect(table !== undefined && "nameStringId" in table).toBe(false);
  expect(
    data.coverage.unresolved.filter(
      (row) => row.kind === "pin-custom-name" || row.kind === "ui-elements",
    ),
  ).toEqual([
    {
      kind: "pin-custom-name",
      reference: `${BASE_PINS}#2`,
      reason: "string 2147483700 is not in the English table",
    },
    {
      kind: "ui-elements",
      reference: UI_MOVIES.common,
      reason: "not in any bundle; its elements are not drawn",
    },
    {
      kind: "ui-elements",
      reference: UI_MOVIES.journal,
      reason: "not in any bundle; its elements are not drawn",
    },
    {
      kind: "ui-elements",
      reference: UI_MOVIES.overlay,
      reason: "not in any bundle; its elements are not drawn",
    },
    {
      kind: "ui-elements",
      reference: UI_MOVIES.worldmap,
      reason: [
        "missing frameKey: no class InputFeedbackButtonRef",
        String.raw`frameMap: no child matches /^mcWorldMapButton\/mcBackground$/`,
        "frameSelectMap: no class HubMapPinCategoryListRendererRef",
        "frameSelectTracker: no class MC_HubMapQuestTracker_ObjSelector",
        "legendArrowLeft: no class HubMapPinCategoryListRendererRef",
        "legendArrowRight: no class HubMapPinCategoryListRendererRef",
        "legendDisabled: no class HubMapPinCategoryListRendererRef",
        String.raw`mapLegendArrowDown: no child matches /^mcHubMapPinPanel\/mcHubMapPinArrowDown$/`,
        String.raw`mapLegendArrowUp: no child matches /^mcHubMapPinPanel\/mcHubMapPinArrowUp$/`,
        "pinGlow: no class PinGlow",
        "tooltipDelimiter: no class TooltipMap",
        "trackIndicator: no class HubMapQuestTrackerRendererItemRef",
        "trackerPinGeneric: no class HubMapQuestTrackerRendererItemRef",
        "trackerPinObjective: no class HubMapQuestTrackerRendererItemRef",
        "trackerPinQuest: no class HubMapQuestTrackerRef",
        "vignette: no child matches /^#182$/",
        "not drawn",
      ].join("; "),
    },
  ]);
});

test("the strings file holds only the strings a manifest or the legend refers to", () => {
  expect(data.strings).toEqual({
    locale: "en",
    gameUi: {
      "filters.heading": "1065949",
      "nav.worldMap": "1065955",
    },
    strings: {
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
    },
  });
});

test("the coverage report counts every family", () => {
  expect(data.coverage.gameBuild).toBe("0.0.0.1");
  const families: ReadonlyArray<string> = [
    "areas",
    "containers",
    "herbs",
    "items",
    "loot-tables",
    "pin-symbols",
    "pin-types",
    "pins",
    "strings",
    "ui-elements",
  ];
  expect(data.coverage.sources.filter((source) => families.includes(source.family))).toEqual([
    { family: "areas", found: 1, emitted: 1, skipped: [] },
    // The chest beside the hollow tree carries no loot parameter; the winter layer repeats the
    // hanging hive by its GUID and the standing one 0.1 m away.
    {
      family: "containers",
      found: 17,
      emitted: 14,
      skipped: [
        { reason: "less than 0.2 m from a hollow tree or beehive of its kind", count: 1 },
        { reason: "no-loot-param", count: 1 },
        { reason: "repeats a container of the same class and GUID", count: 1 },
      ],
    },
    {
      family: "containers",
      region: "fixture-land",
      found: 17,
      emitted: 14,
      skipped: [
        { reason: "less than 0.2 m from a hollow tree or beehive of its kind", count: 1 },
        { reason: "no-loot-param", count: 1 },
        { reason: "repeats a container of the same class and GUID", count: 1 },
      ],
    },
    {
      family: "herbs",
      found: 4,
      emitted: 3,
      skipped: [{ reason: "repeats a herb of its kind within 0.1 m", count: 1 }],
    },
    {
      family: "herbs",
      region: "fixture-land",
      found: 4,
      emitted: 3,
      skipped: [{ reason: "repeats a herb of its kind within 0.1 m", count: 1 }],
    },
    // The crafted-only armour and its diagram, the reward trophy, the test item, the scabbard,
    // the twelve items only quests give, and the monsters' oils, mutagen and claws. The wolf's
    // trophy is in its template's fixed inventory, a table of its own.
    {
      family: "items",
      found: 57,
      emitted: 25,
      skipped: [{ reason: "in no loot table", count: 32 }],
    },
    { family: "loot-tables", found: 24, emitted: 24, skipped: [] },
    { family: "pin-symbols", found: 12, emitted: 12, skipped: [] },
    { family: "pin-types", found: 9, emitted: 9, skipped: [] },
    { family: "pins", found: 11, emitted: 11, skipped: [] },
    { family: "pins", region: "fixture-land", found: 11, emitted: 11, skipped: [] },
    { family: "strings", found: 100, emitted: 100, skipped: [] },
    // The 18 world map rows of `UI_ELEMENTS`, none of which the fixture's world map movie holds.
    { family: "ui-elements", found: 16, emitted: 0, skipped: [] },
  ]);
  const art = ["gwent-art", "item-icons", "quest-items"];
  expect(data.coverage.sources.filter((source) => art.includes(source.family))).toEqual([
    // Fixture Spy names a picture the texture cache lacks.
    {
      family: "gwent-art",
      found: 2,
      emitted: 1,
      skipped: [{ reason: "not in the texture cache or not decodable", count: 1 }],
    },
    // Bread, wine and the reward trophy share one loaf; Fixture Coin names an icon the cache lacks.
    {
      family: "item-icons",
      found: 6,
      emitted: 5,
      skipped: [{ reason: "not in the texture cache", count: 1 }],
    },
    // Two quests read the map, so only the seal, which quest 1 alone checks, gets its quest.
    {
      family: "quest-items",
      found: 2,
      emitted: 1,
      skipped: [{ reason: "no one quest checks, takes or is coded in the item", count: 1 }],
    },
  ]);
});

test("a second run is byte-identical", async () => {
  const again = emptyDir();
  await extract(gameRoot, again);
  expect(contentsOf(again)).toEqual(contentsOf(out));
});

test("a rerun into a folder the extractor wrote removes what the last run left and keeps other files", async () => {
  const target = emptyDir();
  await extract(gameRoot, target);
  const expected = [...filesOf(target), "robots.txt"].toSorted();
  mkdirSync(join(target, "data", "regions", "old-region"), { recursive: true });
  writeFileSync(
    join(target, "data", "regions", "old-region", "features.0000000000000000.json"),
    "{}",
  );
  writeFileSync(join(target, "data", "strings", "en.0000000000000000.json"), "{}");
  writeFileSync(join(target, "robots.txt"), "User-agent: *\n");
  await extract(gameRoot, target);
  expect(filesOf(target)).toEqual(expected);
});

test("a stage that fails leaves no atlas.json", async () => {
  const root = fixtureGame();
  const target = emptyDir();
  await extract(root, target);
  expect(existsSync(join(target, "atlas.json"))).toBe(true);
  // Damage the stored bytes of the expansion pin file. Discovering the regions only looks the file up;
  // the features stage is the first to read it, after the previous output has been deleted.
  const file = join(gamePaths(root).bundles, "ep1.bundle");
  const bundle = openBundle(file);
  const stored = bundle.find(EXPANSION_PINS)!;
  bundle.close();
  const bytes = readFileSync(file);
  bytes[stored.offset + 8] = bytes[stored.offset + 8]! ^ 0xff;
  writeFileSync(file, bytes);
  await expect(extract(root, target)).rejects.toMatchObject({
    _tag: "CorruptInput",
    offset: stored.offset,
  });
  expect(existsSync(join(target, "atlas.json"))).toBe(false);
});

test("a game without an English table is a missing resource that names the file", async () => {
  const root = fixtureGame();
  const english = gamePaths(root).stringTable("en");
  rmSync(english);
  await expect(extract(root, emptyDir())).rejects.toMatchObject({
    _tag: "MissingResource",
    depotPath: english,
  });
});

test("a table with no locale tag and a shipped table the game lacks are unresolved rows", async () => {
  const root = fixtureGame();
  const paths = gamePaths(root);
  rmSync(paths.stringTable("ru"));
  writeFileSync(join(paths.stringTable("en"), "..", "xx.w3strings"), new Uint8Array(0));
  const target = emptyDir();
  const written = await extract(root, target);
  const { coverage } = loadAtlas(target);
  expect(
    coverage.unresolved
      .filter(({ kind }) => kind === "text-table")
      .map(({ reference, reason }) => ({ reference, reason })),
  ).toEqual([
    { reference: "content/content0/xx.w3strings", reason: "no locale tag for this table name" },
    { reference: "ru", reason: "a shipped table the game does not have" },
  ]);
  expect(written.locales.map(({ tag }) => tag)).toEqual(["en"]);
});

test("an output folder that overlaps the game root is refused before anything is deleted", async () => {
  const root = fixtureGame();
  const inside = join(root, "public");
  mkdirSync(inside);
  writeFileSync(join(inside, "atlas.json"), "old");
  await expect(extract(root, inside)).rejects.toMatchObject({
    _tag: "UnsafeOutput",
    out: resolve(inside),
    gameRoot: resolve(root),
  });
  await expect(extract(root, root)).rejects.toMatchObject({ _tag: "UnsafeOutput" });
  await expect(extract(root, join(root, "content", "..", "bin"))).rejects.toMatchObject({
    _tag: "UnsafeOutput",
  });
  expect(readFileSync(join(inside, "atlas.json"), "utf8")).toBe("old");
  // The game root inside <out>/data would be deleted with the previous output.
  const outer = emptyDir();
  const nested = fixtureGame(join(outer, "data"));
  await expect(extract(nested, outer)).rejects.toMatchObject({ _tag: "UnsafeOutput" });
  expect(existsSync(join(nested, ".atlas-fixture"))).toBe(true);
});

test("an output folder or a game root reached through a junction is checked where it leads", async () => {
  // A junction needs no privilege on Windows; elsewhere the type is ignored and a symbolic link is made.
  const root = fixtureGame();
  const links = tempDir("atlas-links-");
  const intoGame = join(links, "into-game");
  symlinkSync(root, intoGame, "junction");
  await expect(extract(root, join(intoGame, "public"))).rejects.toMatchObject({
    _tag: "UnsafeOutput",
    out: resolve(intoGame, "public"),
    gameRoot: resolve(root),
  });
  expect(existsSync(join(root, "public"))).toBe(false);

  const outer = emptyDir();
  const nested = fixtureGame(join(outer, "data"));
  const toNested = join(links, "to-nested");
  symlinkSync(nested, toNested, "junction");
  await expect(extract(toNested, outer)).rejects.toMatchObject({
    _tag: "UnsafeOutput",
    out: resolve(outer),
    gameRoot: resolve(toNested),
  });
  expect(existsSync(join(nested, ".atlas-fixture"))).toBe(true);
});

test("a data folder the extractor did not write is refused and every file in it survives", async () => {
  const target = emptyDir();
  mkdirSync(join(target, "data", "photos"), { recursive: true });
  writeFileSync(join(target, "data", "photos", "holiday.jpg"), "photo");
  writeFileSync(join(target, "data", "notes.txt"), "notes");
  const before = contentsOf(target);
  await expect(extract(gameRoot, target)).rejects.toMatchObject({
    _tag: "ForeignOutput",
    out: resolve(target),
  });
  expect(contentsOf(target)).toEqual(before);
});

test("a folder named like the marker does not make a data folder the extractor's", async () => {
  const target = emptyDir();
  mkdirSync(join(target, "data", EXPORT_MARKER), { recursive: true });
  writeFileSync(join(target, "data", "notes.txt"), "notes");
  const before = contentsOf(target);
  await expect(extract(gameRoot, target)).rejects.toMatchObject({ _tag: "ForeignOutput" });
  expect(contentsOf(target)).toEqual(before);
});

test("an atlas.json the extractor did not write is refused and survives", async () => {
  const target = emptyDir();
  writeFileSync(join(target, "atlas.json"), "mine");
  await expect(extract(gameRoot, target)).rejects.toMatchObject({ _tag: "ForeignOutput" });
  expect(filesOf(target)).toEqual(["atlas.json"]);
  expect(readFileSync(join(target, "atlas.json"), "utf8")).toBe("mine");
});

test("an empty data folder and a folder with other files are accepted", async () => {
  const target = emptyDir();
  mkdirSync(join(target, "data"));
  writeFileSync(join(target, "index.html"), "<p>");
  await extract(gameRoot, target);
  expect(contentsOf(target).filter(([name]) => name !== "index.html")).toEqual(contentsOf(out));
  expect(readFileSync(join(target, "index.html"), "utf8")).toBe("<p>");
  await extract(gameRoot, join(target, "not", "there", "yet"));
  expect(contentsOf(join(target, "not", "there", "yet"))).toEqual(contentsOf(out));
});

test("a misspelled game root and an unknown detail region leave the previous output as it was", async () => {
  const target = emptyDir();
  await extract(gameRoot, target);
  const before = contentsOf(target);
  const typo = `${gameRoot}-typo`;
  await expect(extract(typo, target)).rejects.toMatchObject({
    _tag: "GameNotFound",
    gameRoot: resolve(typo),
  });
  expect(contentsOf(target)).toEqual(before);
  await expect(
    runExtract({ gameRoot, out: target, detailRegions: ["no-such-region"] }),
  ).rejects.toMatchObject({ _tag: "UnknownRegion", region: "no-such-region" });
  expect(contentsOf(target)).toEqual(before);
});

test("a detail region the game does not have is named", async () => {
  const target = emptyDir();
  const run = runExtract({
    gameRoot,
    out: target,
    detailRegions: ["fixture-land", "velen-novigrad"],
  });
  await expect(run).rejects.toMatchObject({
    _tag: "UnknownRegion",
    region: "velen-novigrad",
    known: ["fixture-land"],
  });
  expect(existsSync(join(target, "atlas.json"))).toBe(false);
});

test("a region without features or map settings has bounds of a metre around the origin", async () => {
  const world = "levels/empty_land/empty_land.w2w";
  const root = fixtureGame(undefined, [
    {
      resources: [
        {
          bundle: "startup.bundle",
          path: AREAS_FILE,
          compression: 0,
          bytes: areaFile([areaRecord(1, "AN_EmptyLand", world)]),
        },
        {
          bundle: "startup.bundle",
          path: world,
          compression: 0,
          bytes: emptyResource(WORLD_CLASS),
        },
      ],
      textures: [],
      strings: [],
    },
  ]);
  const target = emptyDir();
  await runExtract({ gameRoot: root, out: target, detailRegions: [] });
  const empty = loadAtlas(target);
  expect(empty.manifest.id).toBe("empty-land");
  expect(empty.manifest.bounds).toEqual({ minX: -1, minY: -1, maxX: 1, maxY: 1 });
  expect(empty.features.features).toEqual([]);
});

// The game names the hive by its honeycomb; the base search took "Beehive" as an alias too.
test("searching beehive finds the honeycomb pins", async () => {
  await i18nReady;
  const file = Schema.decodeUnknownSync(SearchFile)(readJson(join(out, entry.search ?? "")));
  const legend = Schema.decodeUnknownSync(LegendFile)(readJson(join(out, entry.legend)));
  const index = buildIndex({ file, strings: data.strings, legend, entry });
  const hives = (query: string) =>
    (index.search(query).get("places") ?? []).flatMap(({ target }) =>
      target.kind === "spot" && target.spot._tag === "Pin" ? [target.spot.sel] : [],
    );
  const honeycomb = [
    "fixture-land/Beehive/C0000000-00000000-00000000-00000002",
    "fixture-land/Beehive/C0000000-00000000-00000000-00000004",
  ];
  expect(hives("beehive").toSorted(Order.String)).toEqual(honeycomb);
  expect(hives("honeycomb").toSorted(Order.String)).toEqual(honeycomb);
});

test("the search index places every spot by its nearest signpost and gives each card's givers", () => {
  const search = Schema.decodeUnknownSync(SearchFile)(readJson(join(out, entry.search ?? "")));
  const spot = (sel: string) => search.spots.findIndex((row) => row.sel === sel);
  expect(search.regions).toEqual(["fixture-land"]);
  expect(search.spots[spot("fixture-land/RoadSign/fixture_crossing")]).toMatchObject({
    name: "9000001",
  });
  expect(search.spots[spot("fixture-land/RoadSign/fixture_crossing")]).not.toHaveProperty("near");
  expect(
    search.spots
      .filter((row) => row.x !== undefined && row.sel !== "fixture-land/RoadSign/fixture_crossing")
      .every((row) => row.near === "9000001"),
  ).toBe(true);
  // A merchant the game never places has no spot on the map and no place near it.
  expect(search.spots[spot("fixture-land/Shopkeeper/fixture_lost_trader")]).toEqual({
    _tag: "Merchant",
    region: 0,
    sel: "fixture-land/Shopkeeper/fixture_lost_trader",
    pinType: "Shopkeeper",
    kinds: ["Shopkeeper"],
  });
  // The innkeeper's pin stands in for the Gwent player beside it, so the player has no row.
  expect(search.spots.some((row) => row._tag === "Pin" && row.pinType === "GwentPlayer")).toBe(
    false,
  );
  const innkeeper = spot("fixture-land/Innkeeper/fixture_innkeeper");
  expect(search.cards.find((card) => card.nameStringId === "9000902")?.won).toEqual([innkeeper]);
  expect(search.quests.map((quest) => [quest.titleStringId, quest.near])).toEqual([
    ["9000400", "9000001"],
    ["9000413", "9000001"],
  ]);
  // An item's places say how each gives it, so a treasure pin never reads as a seller.
  const tags = (spots: ReadonlyArray<number>) => [
    ...new Set(spots.map((at) => search.spots[at]?._tag ?? "missing")),
  ];
  const sword = search.items.find((item) => item.nameStringId === "9000702");
  expect(sword?.found).toContain(spot("fixture-land/TreasureHuntMappin/fixture_treasure"));
  expect(sword && tags(sword.sold)).toEqual(["Merchant"]);
  expect(sword && tags(sword.found).toSorted(Order.String)).toEqual(["Container", "Pin"]);
  const moss = search.items.find((item) => item.nameStringId === "9000701");
  expect(moss && tags(moss.picked)).toEqual(["Herb"]);
  expect(moss && tags(moss.sold)).toEqual(["Merchant"]);
});

test("the strings files carry the game's interface texts mapped in game-ui.json; unmatched ones are reported", () => {
  const fileOf = (tag: string) => {
    const locale = entry.locales.find((candidate) => candidate.tag === tag);
    return Schema.decodeUnknownSync(StringsFile)(readJson(join(out, locale?.strings ?? "")));
  };
  const textOf = (tag: string, id: number) =>
    fileOf(tag).strings[Schema.decodeSync(StringId)(String(id))];
  for (const { id, english, russian } of GAME_UI_FIXTURE) {
    expect(textOf("en", id)).toBe(english);
    expect(textOf("ru", id)).toBe(russian);
  }
  // The fixture game has no other mapped string, so every other key is reported, not shipped.
  const verified = Object.entries(gameUi).filter(([, id]) =>
    GAME_UI_FIXTURE.some((fixture) => fixture.id === id),
  );
  expect(verified.map(([key]) => key)).toEqual(
    expect.arrayContaining(GAME_UI_FIXTURE.map(({ key }) => key)),
  );
  for (const tag of ["en", "ru"]) {
    expect(fileOf(tag).gameUi).toEqual(
      Object.fromEntries(verified.map(([key, id]) => [key, String(id)])),
    );
  }
  const shared = verified.length;
  const total = Object.keys(gameUi).length;
  expect(sourceRow(data.coverage, "game-ui", undefined)).toEqual({
    family: "game-ui",
    found: total,
    emitted: shared,
    skipped: [{ reason: NOT_IN_ENGLISH, count: total - shared }],
  });
  expect(data.coverage.unresolved.filter(({ kind }) => kind === "game-ui")).toHaveLength(
    total - shared,
  );
});
