import { dirname, join } from "node:path";
import { Order, Schema } from "effect";
import { describe, expect, test } from "vitest";
import { guardianQuestReader } from "../../tools/extract/guardian-quests.ts";
import { pinTypeName, textOf } from "../../src/data/names.ts";
import {
  ContainersFile,
  GwentFile,
  HerbsFile,
  InteriorIndex,
  LegendFile,
  LootFile,
  MerchantsFile,
  PinSymbolsFile,
  type QuestLocation,
  RegionManifest,
  StringId,
  UiElementsFile,
} from "../../src/data/schema.ts";
import { isMapped, worldToFloor } from "../../src/interiors/model.ts";
import { markersOf } from "../../src/quests/model.ts";
import { createCollectibleCollector, hiddenLayerGroups } from "../../tools/extract/collectibles.ts";
import { entriesByTemplate, readBestiary } from "../../tools/extract/bestiary.ts";
import {
  createMonsterJoin,
  readKillRules,
  readQuestLevels,
} from "../../tools/extract/bestiary-rule.ts";
import { RawValue } from "../../tools/extract/cr2w-values.ts";
import { parseResource } from "../../tools/extract/cr2w.ts";
import { pinFeature, pinNameKey } from "../../tools/extract/features.ts";
import { type Game, openGame } from "../../tools/extract/game.ts";
import { assignFeatureIds } from "../../tools/extract/ids.ts";
import { scanLayers } from "../../tools/extract/layers.ts";
import { keyHash, readStringTable } from "../../tools/extract/locales.ts";
import { createLootPlacementCollector } from "../../tools/extract/loot-placements.ts";
import { readLootIndex } from "../../tools/extract/loot.ts";
import { readMapSettings } from "../../tools/extract/map-settings.ts";
import { scanMonsterTemplates } from "../../tools/extract/monster-templates.ts";
import { createMerchantCollector, readCommunityMerchants } from "../../tools/extract/merchants.ts";
import {
  communityDrafts,
  createMonsterCollector,
  encounterDrafts,
  mapWorldDir,
  resolveSpawns,
} from "../../tools/extract/monsters.ts";
import { readPinFile } from "../../tools/extract/pins.ts";
import {
  createTagIndex,
  playOrderOf,
  readQuestSources,
  resolveQuests,
} from "../../tools/extract/quests.ts";
import { type RegionSource, discoverRegions, readAreas } from "../../tools/extract/regions.ts";
import {
  PIN_MOVIE,
  PIN_SPRITE_CLASS,
  loadMovie,
  pinSymbols,
  readFonts,
} from "../../tools/extract/pin-symbols.ts";
import { runExtract } from "../../tools/extract/run.ts";
import { spawnTreesFor } from "../../tools/extract/spawn-tree.ts";
import { openTextureCache } from "../../tools/extract/textures.ts";
import { UI_ELEMENTS, UI_MOVIES, type UiElementEntry } from "../../tools/extract/ui-elements.ts";
import { contentsOf, emptyDir, loadAtlas, readJson } from "./helpers.ts";

const root = process.env["ATLAS_GAME_ROOT"];

// Values read from build 5.0.0.1145604 and recorded in docs/data-sources.md.
describe.skipIf(root === undefined)("the installed game, build 5.0.0.1145604", () => {
  test("bundles", () => {
    const game = openGame(root!);
    expect(game.build).toBe("5.0.0.1145604");
    expect(game.bundles).toHaveLength(31);
    expect(game.list(".w2em")).toHaveLength(9);
    expect(game.list(".w2am").map((resource) => resource.entry.path)).toEqual(["game/world.w2am"]);
    expect(game.find("game/hub_pins/novigrad.w2em")?.bundle).toBe("startup.bundle");
    const world = game.read("game/world.w2am");
    expect(world.length).toBe(3187);
    expect(new TextDecoder().decode(world.subarray(0, 4))).toBe("CR2W");
    game.close();
  });

  test("text tables", () => {
    const game = openGame(root!);
    const en = readStringTable(game.stringTable("en"));
    expect(en.strings.size).toBe(96978);
    expect(en.strings.get(1053339)).toBe("Downwarren");
    expect(en.strings.get(337286)).toBe("Family Matters");
    const pl = readStringTable(game.stringTable("pl"));
    expect(pl.strings.get(1053339)).toBe("Sztygary");
    for (const code of [
      "ar",
      "br",
      "cn",
      "cz",
      "de",
      "es",
      "esmx",
      "fr",
      "hu",
      "it",
      "jp",
      "kr",
      "ru",
      "tr",
      "ua",
      "zh",
    ]) {
      const table = readStringTable(game.stringTable(code));
      expect(table.strings.size).toBeGreaterThan(96000);
    }
    game.close();
  });

  test("texture cache", () => {
    const game = openGame(root!);
    const cache = openTextureCache(game.textureCache);
    expect(cache.entries).toHaveLength(25487);
    const count = (pattern: RegExp): number =>
      cache.entries.filter((entry) => pattern.test(entry.path)).length;
    expect(count(/(^|\/)gameplay\/gui_new\/maps\/[^/]+\/level\d+\/tile-?\d+x-?\d+\.jpg$/)).toBe(
      838,
    );
    expect(count(/(^|\/)gameplay\/gui_new\/minimaps\/[^/]+\/tile-?\d+x-?\d+\.jpg$/)).toBe(1610);
    expect(count(/(^|\/)gameplay\/gui_new\/interiors\/[^/]+\.png$/)).toBe(1025);
    const overview = cache.decode(cache.find("gameplay/gui_new/maps/novigrad/level0/tile0x0.jpg")!);
    expect([overview.width, overview.height, overview.rgba.length]).toEqual([
      1024,
      1024,
      1024 * 1024 * 4,
    ]);
    // The data sources document records that this tile is padded with opaque black outside columns 256 to 1023 and rows 0 to 767.
    expect([...overview.rgba.subarray(0, 4)]).toEqual([0, 0, 0, 255]);
    cache.close();
    game.close();
  });

  const rawValues = (value: unknown): number => {
    if (value instanceof RawValue) return 1;
    if (value === null || typeof value !== "object" || ArrayBuffer.isView(value)) return 0;
    const items: ReadonlyArray<unknown> = Array.isArray(value) ? value : Object.values(value);
    return items.reduce((sum: number, item) => sum + rawValues(item), 0);
  };
  const recordCounts = (game: Game, suffix: string): ReadonlyArray<readonly [string, number]> =>
    game.list(suffix).map((resource) => {
      const list = parseResource(game.read(resource.entry.path), resource.entry.path).chunks[0]
        ?.properties["mappinsInfo"];
      return [resource.entry.path, Array.isArray(list) ? list.length : 0] as const;
    });

  test("pin resources", () => {
    const game = openGame(root!);
    const pins = game.list(".w2em").flatMap((resource) => readPinFile(game, resource.entry.path));
    expect(recordCounts(game, ".w2em")).toEqual([
      ["dlc/bob/data/game/hub_pins/bob.w2em", 229],
      ["dlc/ep1/data/game/hub_pins/novigrad.w2em", 53],
      ["game/hub_pins/island_of_mist.w2em", 0],
      ["game/hub_pins/kaer_morhen.w2em", 58],
      ["game/hub_pins/novigrad.w2em", 366],
      ["game/hub_pins/prolog_village.w2em", 43],
      ["game/hub_pins/skellige.w2em", 308],
      ["game/hub_pins/spiral.w2em", 2],
      ["game/hub_pins/wyzima_castle.w2em", 1],
    ]);
    expect(pins).toHaveLength(1060);
    expect(new Set(pins.map((pin) => pin.entityType)).size).toBe(32);
    expect(pins.filter((pin) => pin.teleport !== undefined)).toHaveLength(262);
    expect(pins.filter((pin) => pin.radius !== undefined)).toHaveLength(146);
    expect(
      pins
        .flatMap((pin) => (pin.customNameId === undefined ? [] : [pin.customNameId]))
        .toSorted((a, b) => a - b),
    ).toEqual([2147483713, 2147483796, 2147484470]);
    const downwarren = pins.find(
      (pin) =>
        pin.source.depotPath === "game/hub_pins/novigrad.w2em" && pin.source.recordIndex === 38,
    );
    expect(downwarren).toEqual({
      source: {
        bundle: "startup.bundle",
        depotPath: "game/hub_pins/novigrad.w2em",
        recordIndex: 38,
        contentHash: expect.stringMatching(/^[0-9a-f]{16}$/),
      },
      entityName: "downwarren",
      entityType: "RoadSign",
      entityTags: ["downwarren", "Downwarren"],
      position: { x: 1446.2646484375, y: -328.7046813964844, z: 9.93035888671875 },
      radius: undefined,
      customNameId: undefined,
      fastTravelSpotName: undefined,
      fastTravelGroupName: undefined,
      teleport: {
        tag: "downwarren_tp",
        position: { x: 1446.48876953125, y: -331.20086669921875, z: 9.4243316650390625 },
        // The game stores this Roll as the float -0, which toEqual tells apart from 0.
        rotation: { pitch: 0, yaw: 24.193525314331055, roll: -0 },
      },
    });
    game.close();
  });

  test("quest pins and world areas", () => {
    const game = openGame(root!);
    expect(recordCounts(game, ".w2qm")).toEqual([
      ["dlc/ep1/data/game/hub_pins/novigrad.w2qm", 1],
      ["game/hub_pins/island_of_mist.w2qm", 8],
      ["game/hub_pins/kaer_morhen.w2qm", 190],
      ["game/hub_pins/novigrad.w2qm", 971],
      ["game/hub_pins/prolog_village.w2qm", 67],
      ["game/hub_pins/skellige.w2qm", 534],
      ["game/hub_pins/spiral.w2qm", 5],
      ["game/hub_pins/wyzima_castle.w2qm", 1],
    ]);
    expect(recordCounts(game, ".w2am")).toEqual([["game/world.w2am", 10]]);
    game.close();
  });

  test("the small resource families decode completely", { timeout: 120_000 }, () => {
    const game = openGame(root!);
    const families = [".journal", ".reddlc", ".w2em", ".w2qm", ".w2am"].map((suffix) => {
      const chunks = game
        .list(suffix)
        .flatMap(
          (resource) => parseResource(game.read(resource.entry.path), resource.entry.path).chunks,
        );
      const undecoded = chunks.reduce((sum, chunk) => sum + rawValues(chunk.properties), 0);
      const tails = chunks.filter((chunk) => chunk.tail.length > 0).length;
      return [suffix, game.list(suffix).length, undecoded, tails];
    });
    expect(families).toEqual([
      [".journal", 1442, 0, 0],
      [".reddlc", 23, 0, 0],
      [".w2em", 9, 0, 0],
      [".w2qm", 8, 0, 0],
      [".w2am", 1, 0, 0],
    ]);
    game.close();
  });

  test("the bestiary journals and the kill rule", { timeout: 120_000 }, () => {
    const game = openGame(root!);
    const sources = readBestiary(game);
    expect(sources.creatures).toHaveLength(138);
    expect(sources.creatures.filter(({ family }) => family !== undefined)).toHaveLength(130);
    expect(new Set(sources.creatures.flatMap(({ family }) => family ?? [])).size).toBe(11);
    expect(sources.creatures.reduce((sum, { paragraphs }) => sum + paragraphs.length, 0)).toBe(279);
    const rules = readKillRules(game, 60);
    expect(rules.rules).toHaveLength(83);
    expect(rules.rules.filter(({ alias }) => alias !== undefined)).toHaveLength(82);
    const scan = scanMonsterTemplates(
      game,
      createMonsterJoin(game, rules, sources.byJournal, entriesByTemplate(sources)),
    );
    expect(scan.joins.size).toBe(856);
    expect(new Set([...scan.joins.values()].map(({ entry }) => entry)).size).toBe(119);
    // docs/data-sources.md, Bestiary, Level: the quests' level calls by NPC tag.
    expect(readQuestLevels(game)).toEqual(
      new Map([
        ["mq1060_evil_spirit", { _tag: "Runtime" }],
        ["rosa", { _tag: "Set", level: 10 }],
        ["lugos", { _tag: "Set", level: 31 }],
      ]),
    );
  });

  test("monster spawns of every region", { timeout: 900_000 }, () => {
    const game = openGame(root!);
    const sources = readBestiary(game);
    const shipped = new Set(
      sources.creatures.flatMap(({ guid, family }) => (family === undefined ? [] : [guid])),
    );
    const join = createMonsterJoin(
      game,
      readKillRules(game, 60),
      sources.byJournal,
      entriesByTemplate(sources),
      (entry) => shipped.has(entry),
    );
    const trees = spawnTreesFor(game, (template) => join(template) !== undefined);
    const communities = readCommunityMerchants(game, (template) => join(template) !== undefined);
    const areas = readAreas(game);
    const hidden = hiddenLayerGroups(game);
    const regions = discoverRegions(game);
    const questOf = guardianQuestReader(game, readQuestSources(game, regions).journals, (id) =>
      Schema.decodeSync(StringId)(String(id)),
    );
    const perRegion = regions.map((region) => {
      const collector = createMonsterCollector(
        game,
        join,
        trees,
        hidden,
        mapWorldDir(areas, region),
        communities,
      );
      const places = createTagIndex();
      scanLayers(game, region.worldDirs, [collector.visitor, places.visitor]);
      const raw = region.pinFiles.flatMap((file) =>
        readPinFile(game, file.depotPath).map((pin) => pinFeature(pin, file.expansion, undefined)),
      );
      const { features } = assignFeatureIds(region.id, raw);
      const { drafts, nests } = encounterDrafts(
        collector.encounters(),
        collector.nests(),
        features,
        collector.guardAreas(),
      );
      const treasures = features.filter(({ pinType }) => pinType === "BossAndTreasure");
      const { spawns } = resolveSpawns(
        region.id,
        drafts,
        join,
        undefined,
        undefined,
        undefined,
        treasures,
        questOf,
      );
      const fromCommunities = communityDrafts(
        communities,
        { places, layerPoints: collector.actionPoints(), hidden },
        { mapWorld: collector.worldDir, regionWorlds: region.worldDirs },
      );
      const community = resolveSpawns(region.id, fromCommunities.drafts, join, undefined).spawns;
      return { region: region.id, spawns, nests, community, phases: fromCommunities.phases };
    });
    expect(
      perRegion.map(({ region, spawns, nests }) => [
        region,
        spawns.length,
        nests.linked + nests.noSpawn + nests.noPin,
        nests.linked,
      ]),
    ).toEqual([
      ["island-of-mist", 9, 0, 0],
      ["kaer-morhen", 124, 0, 0],
      ["skellige", 508, 5, 4],
      ["spiral", 1, 0, 0],
      ["toussaint", 311, 15, 6],
      ["velen-novigrad", 605, 29, 16],
      ["vizima", 0, 0, 0],
      ["white-orchard", 50, 3, 3],
    ]);
    const spawns = perRegion.flatMap((each) => each.spawns);
    expect(spawns).toHaveLength(1608);
    expect(new Set(spawns.map(({ source }) => JSON.stringify(source))).size).toBe(728);
    // The water hag of gf_poe_02 guards the Guarded Treasure gf202 east of Arette, 6 m away.
    expect(
      spawns.find(({ id }) => id === "velen-novigrad/Encounter/gf_ga_02_water_hag"),
    ).toMatchObject({
      position: { x: 1054.7030029296875, y: 2012.42431640625 },
      across: 30,
      source: { depotPath: "levels/novigrad/living_world/poe/_gustfields/gf_poe_02/encounter.w2l" },
    });
    expect(
      spawns.flatMap(({ id, guardQuest }) =>
        guardQuest === undefined ? [] : [[id, guardQuest.when, guardQuest.titleStringId]],
      ),
    ).toEqual([
      ["skellige/Encounter/mh203_trigger_guard_beach", "during", "368919"],
      ["toussaint/Encounter/poi_gor_a_08_ga", "after", "1187564"],
      ["velen-novigrad/Encounter/lw_cp11_common_ga", "after", "1038351"],
      ["velen-novigrad/Encounter/lw_hs22_ga", "after", "1028150"],
      ["velen-novigrad/Encounter/sq108_enc_griffon", "during", "1038351"],
    ]);
    const entriesOf = (each: typeof spawns) =>
      new Set(each.flatMap(({ entries }) => entries.map(({ entry }) => entry)));
    expect(entriesOf(spawns).size).toBe(70);
    // Community spawns and their placed phases of the phases that belong to the region (lane M5).
    expect(
      perRegion.map(({ region, community, phases }) => [
        region,
        community.length,
        phases.placed,
        phases.placed + phases.unplaced + phases.otherWorld + phases.none,
      ]),
    ).toEqual([
      ["island-of-mist", 8, 8, 8],
      ["kaer-morhen", 39, 49, 49],
      ["skellige", 194, 207, 208],
      ["spiral", 5, 5, 5],
      ["toussaint", 216, 229, 237],
      ["velen-novigrad", 395, 401, 427],
      ["vizima", 0, 0, 0],
      ["white-orchard", 14, 21, 23],
    ]);
    const community = perRegion.flatMap((each) => each.community);
    expect(community).toHaveLength(871);
    expect(entriesOf(community).size).toBe(103);
    expect(entriesOf([...spawns, ...community]).size).toBe(114);
    game.close();
  });

  test("regions and pin features", () => {
    const game = openGame(root!);
    const en = readStringTable(game.stringTable("en"));
    const regions = discoverRegions(game);
    expect(regions.map((region) => region.id)).toEqual([
      "island-of-mist",
      "kaer-morhen",
      "skellige",
      "spiral",
      "toussaint",
      "velen-novigrad",
      "vizima",
      "white-orchard",
    ]);
    const byId = new Map<string, RegionSource>(regions.map((region) => [region.id, region]));
    expect(byId.get("velen-novigrad")).toEqual({
      id: "velen-novigrad",
      gameWorld: "novigrad",
      worldDirs: ["novigrad"],
      areaNames: ["AN_NMLandNovigrad", "AN_Velen"],
      nameKeys: ["map_location_novigrad", "map_location_no_mans_land"],
      pinFiles: [
        { depotPath: "dlc/ep1/data/game/hub_pins/novigrad.w2em", expansion: "hearts-of-stone" },
        { depotPath: "game/hub_pins/novigrad.w2em", expansion: "base" },
      ],
      questPinFiles: ["dlc/ep1/data/game/hub_pins/novigrad.w2qm", "game/hub_pins/novigrad.w2qm"],
      worlds: ["levels/novigrad/novigrad.w2w"],
    });
    expect(byId.get("white-orchard")).toMatchObject({
      gameWorld: "prolog_village",
      worldDirs: ["prolog_village", "prolog_village_winter"],
      worlds: [
        "levels/prolog_village/prolog_village.w2w",
        "levels/prolog_village_winter/prolog_village.w2w",
      ],
      areaNames: ["AN_Prologue_Village", "AN_Prologue_Village_Winter"],
      nameKeys: ["map_location_prolog_village"],
    });
    expect(byId.get("spiral")).toMatchObject({
      gameWorld: "spiral",
      worldDirs: ["the_spiral"],
      areaNames: ["AN_Spiral"],
    });
    expect(byId.get("toussaint")).toEqual({
      id: "toussaint",
      gameWorld: "bob",
      worldDirs: ["bob"],
      worlds: ["dlc/bob/data/levels/bob/bob.w2w"],
      areaNames: ["AN_Bob"],
      nameKeys: ["map_location_bob"],
      pinFiles: [{ depotPath: "dlc/bob/data/game/hub_pins/bob.w2em", expansion: "blood-and-wine" }],
      questPinFiles: [],
    });
    const areas = readAreas(game);
    expect(areas).toHaveLength(11);
    expect(
      areas.filter((area) => !area.worldFound).map((area) => [area.areaName, area.worldPath]),
    ).toEqual([["AN_CombatTestLevel", "dummy.w2w"]]);

    const perRegion = regions.map((region) => {
      const raw = region.pinFiles.flatMap((file) =>
        readPinFile(game, file.depotPath).map((pin) => {
          const id = en.keys.get(keyHash(pinNameKey(pin.entityName)));
          return pinFeature(
            pin,
            file.expansion,
            id === undefined ? undefined : Schema.decodeSync(StringId)(String(id)),
          );
        }),
      );
      return assignFeatureIds(region.id, raw);
    });
    expect(regions.map((region, index) => [region.id, perRegion[index]!.features.length])).toEqual([
      ["island-of-mist", 0],
      ["kaer-morhen", 58],
      ["skellige", 308],
      ["spiral", 2],
      ["toussaint", 229],
      ["velen-novigrad", 419],
      ["vizima", 1],
      ["white-orchard", 43],
    ]);
    const features = perRegion.flatMap((result) => result.features);
    const collisions = perRegion.flatMap((result) => result.collisions);
    expect(new Set(features.map((feature) => feature.id)).size).toBe(1060);
    expect(features.filter((feature) => feature.nameStringId !== undefined)).toHaveLength(284);
    expect(collisions).toHaveLength(7);
    expect(collisions.flatMap((collision) => collision.ids)).toHaveLength(19);
    expect(
      features.find((feature) => feature.id === "velen-novigrad/RoadSign/downwarren"),
    ).toMatchObject({
      sourceTag: "downwarren",
      nameStringId: "1079710",
      position: { x: 1446.2646484375, y: -328.7046813964844, z: 9.93035888671875 },
      teleportPosition: { x: 1446.48876953125, y: -331.20086669921875, z: 9.4243316650390625 },
      expansion: "base",
      source: {
        bundle: "startup.bundle",
        depotPath: "game/hub_pins/novigrad.w2em",
        recordIndex: 38,
      },
    });
    expect(en.strings.get(1079710)).toBe("Downwarren");
    game.close();
  });

  test("map settings of every region", () => {
    const game = openGame(root!);
    const settings = new Map(
      discoverRegions(game).map((region) => [region.gameWorld, readMapSettings(game, region)]),
    );
    expect([...settings.keys()].toSorted(Order.String)).toEqual([
      "bob",
      "island_of_mist",
      "kaer_morhen",
      "novigrad",
      "prolog_village",
      "skellige",
      "spiral",
      "wyzima_castle",
    ]);
    expect(settings.get("novigrad")).toEqual({
      worldSize: 8625,
      tileCount: 46,
      minimapTextureSize: 512,
      interiorTextureSize: 2048,
      mapTextureSize: 1024,
      minLod: 2,
      maxLod: 4,
      visible: { minX: -500, maxX: 910, minY: -510, maxY: 785 },
    });
    expect(settings.get("bob")).toMatchObject({
      worldSize: 8000,
      tileCount: 32,
      minimapTextureSize: 512,
      minLod: 2,
      maxLod: 4,
      visible: { minX: -660, maxX: 600, minY: -740, maxY: 350 },
    });
    expect(settings.get("spiral")).toMatchObject({
      worldSize: 8000,
      tileCount: 24,
      minimapTextureSize: 1024,
    });
    expect(settings.get("wyzima_castle")).toMatchObject({ worldSize: 3600, tileCount: 9 });
    game.close();
  });

  test("the layers of Velen and Novigrad", { timeout: 300_000 }, () => {
    const game = openGame(root!);
    let entities = 0;
    let templated = 0;
    const layers = scanLayers(
      game,
      ["novigrad"],
      [
        (list) => {
          entities += list.length;
          templated += list.filter((entity) => entity.template !== undefined).length;
        },
      ],
    );
    expect([layers, entities, templated]).toEqual([15871, 126874, 44803]);
    game.close();
  });

  test("hollow trees and beehives of every region", { timeout: 600_000 }, () => {
    const game = openGame(root!);
    const hidden = hiddenLayerGroups(game);
    const counts = discoverRegions(game).map((region) => {
      const collector = createCollectibleCollector(game, hidden);
      scanLayers(game, region.worldDirs, [collector.visitor]);
      const features = collector.features();
      const of = (type: string) => features.filter((feature) => feature.pinType === type).length;
      return [region.id, of("HollowTree"), of("Beehive")];
    });
    expect(counts.toSorted(Order.mapInput(Order.String, ([id]) => String(id)))).toEqual([
      ["island-of-mist", 10, 0],
      ["kaer-morhen", 0, 0],
      ["skellige", 127, 20],
      ["spiral", 6, 0],
      ["toussaint", 0, 42],
      ["velen-novigrad", 215, 123],
      ["vizima", 0, 0],
      ["white-orchard", 25, 54],
    ]);
    game.close();
  });

  test("the whole pipeline, twice", { timeout: 2_400_000 }, async () => {
    const extract = (out: string) =>
      runExtract({ gameRoot: root!, out, detailRegions: ["velen-novigrad"] });
    const first = emptyDir();
    const second = emptyDir();
    const entry = await extract(first);
    await extract(second);
    expect(contentsOf(second)).toEqual(contentsOf(first));

    expect(entry.gameBuild).toBe("5.0.0.1145604");
    expect(entry.regions.map((region) => [region.id, region.nameStringIds])).toEqual([
      ["island-of-mist", ["1086365"]],
      ["kaer-morhen", ["1053372"]],
      ["skellige", ["320361"]],
      ["spiral", ["1083700"]],
      ["toussaint", ["1208494"]],
      ["velen-novigrad", ["1053361", "1079778"]],
      ["vizima", ["1053374"]],
      ["white-orchard", ["1053373"]],
    ]);

    const { coverage, strings } = loadAtlas(first);
    // The tile rows are checked in tests/tiles/real-game.test.ts.
    const families: ReadonlyArray<string> = ["areas", "pin-types", "pins", "strings"];
    expect(coverage.sources.filter((source) => families.includes(source.family))).toEqual([
      {
        family: "areas",
        found: 11,
        emitted: 10,
        skipped: [{ reason: "world file not in the build", count: 1 }],
      },
      { family: "pin-types", found: 35, emitted: 35, expected: 35, skipped: [] },
      { family: "pins", found: 1060, emitted: 1060, expected: 1060, skipped: [] },
      { family: "pins", region: "island-of-mist", found: 0, emitted: 0, skipped: [] },
      { family: "pins", region: "kaer-morhen", found: 58, emitted: 58, skipped: [] },
      { family: "pins", region: "skellige", found: 308, emitted: 308, skipped: [] },
      { family: "pins", region: "spiral", found: 2, emitted: 2, skipped: [] },
      { family: "pins", region: "toussaint", found: 229, emitted: 229, skipped: [] },
      { family: "pins", region: "velen-novigrad", found: 419, emitted: 419, skipped: [] },
      { family: "pins", region: "vizima", found: 1, emitted: 1, skipped: [] },
      { family: "pins", region: "white-orchard", found: 43, emitted: 43, skipped: [] },
      { family: "strings", found: 5971, emitted: 5971, skipped: [] },
    ]);
    const art = ["bestiary-art", "gwent-art", "item-icons", "quest-items"];
    // With Velen and Novigrad in detail; every picture a card or a shown item names decodes.
    // One bestiary texture is blank: Pixies' black icon (docs/data-sources.md, Bestiary, Art).
    // Every catalogue item's icon is read; 75 name a texture the cache lacks (Item icons, Gaps).
    expect(coverage.sources.filter((source) => art.includes(source.family))).toEqual([
      {
        family: "bestiary-art",
        found: 256,
        emitted: 255,
        skipped: [{ reason: "blank", count: 1 }],
      },
      { family: "gwent-art", found: 228, emitted: 228, skipped: [] },
      {
        family: "item-icons",
        found: 4035,
        emitted: 3960,
        skipped: [{ reason: "not in the texture cache", count: 75 }],
      },
      {
        family: "quest-items",
        found: 250,
        emitted: 181,
        skipped: [{ reason: "no one quest checks, takes or is coded in the item", count: 69 }],
      },
    ]);
    expect(
      coverage.unresolved.filter(({ kind }) => kind === "bestiary-art").map(({ reason }) => reason),
    ).toEqual([
      "dlc/bob/data/gameplay/gui_new/icons/monsters/bestiary_dark_pixie.png: blank: its brightest 1 % reaches 13 over black",
    ]);
    // 7 of pins, 7 of Gwent players, whose `~n` the merchants resolver numbers, and 88 of
    // Velen's community monster spawns, numbered by file (docs/data-sources.md, Communities), and 19
    // of guard area spawns whose generic `lw_ga_*` tag repeats (Monsters, Encounters).
    const collisionKinds = coverage.collisions.map((collision) => collision.kind);
    expect(collisionKinds).toHaveLength(121);
    expect(
      [
        "Community",
        "Encounter",
        "GwentPlayer",
        "TreasureHuntMappin",
        "Whetstone",
        "NoticeBoard",
      ].map((kind) => collisionKinds.filter((each) => each === kind).length),
    ).toEqual([88, 19, 7, 4, 2, 1]);
    expect(coverage.collisions.flatMap((collision) => collision.ids)).toHaveLength(407);
    expect(coverage.unresolved.filter((row) => row.kind === "pin-custom-name")).toEqual([
      {
        kind: "pin-custom-name",
        reference: "dlc/bob/data/game/hub_pins/bob.w2em#224",
        reason: "string 2147483796 is not in the English table",
      },
      {
        kind: "pin-custom-name",
        reference: "game/hub_pins/novigrad.w2em#4",
        reason: "string 2147483713 is not in the English table",
      },
      {
        kind: "pin-custom-name",
        reference: "game/hub_pins/prolog_village.w2em#25",
        reason: "string 2147484470 is not in the English table",
      },
    ]);

    // 4 are the titles of quests that only another quest's `after` names; 757 are the item
    // tooltips' and the Gwent cards' words. Since 2026-12-10 also 375 names of the creatures and
    // people whose drops the loot file lists, 171 of the bestiary's entries, families, signs,
    // traits and contracts, 68 of the game's interface texts, and 68 more item and quest names.
    // Since 2026-12-14 also 21 stat names the item details and loot name (attack power versus a
    // monster kind, sign intensity, durability), from the abilities the scripts add to gear.
    expect(Object.keys(strings.strings)).toHaveLength(5971);
    expect(strings.strings).toMatchObject({
      "1079710": "Downwarren",
      "1079778": "Velen - No Man's Land",
    });

    // docs/data-sources.md, section Merchants, part Counts.
    const velenAtlas = loadAtlas(first, "velen-novigrad");
    const merchants = Schema.decodeUnknownSync(MerchantsFile)(
      readJson(join(velenAtlas.regionDir, velenAtlas.manifest.files.merchants!)),
    ).merchants;
    const tally = (values: ReadonlyArray<string>): Record<string, number> => {
      const counts: Record<string, number> = {};
      for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
      return counts;
    };
    expect(tally(merchants.map((merchant) => merchant.pinType))).toEqual({
      Shopkeeper: 73,
      Herbalist: 12,
      Innkeeper: 12,
      Blacksmith: 9,
      Armorer: 7,
      Alchemic: 5,
      Hairdresser: 5,
      Enchanter: 4,
    });
    expect(tally(merchants.map((merchant) => merchant.location._tag))).toEqual({
      ActionPoint: 115,
      EncounterArea: 8,
      Unresolved: 2,
      Cached: 2,
    });
    expect(tally(merchants.map((merchant) => merchant.availability))).toEqual({
      story: 72,
      "new-game": 55,
    });
    expect(merchants.filter((merchant) => merchant.interior !== undefined)).toHaveLength(37);
    expect(merchants.flatMap((merchant) => merchant.alternatives)).toHaveLength(168);
    expect(merchants.filter((merchant) => merchant.nameStringId !== undefined)).toHaveLength(127);
    // One community entry is one merchant: Keira's Velen phases are alternatives of one record,
    // and a quest-named phase such as `sq101_sex` never leads while a neutral one exists.
    const keira = merchants.filter((merchant) =>
      merchant.template.endsWith("secondary_npcs/keira_metz.w2ent"),
    );
    expect(keira.map((merchant) => [merchant.id, merchant.conditions])).toEqual([
      ["velen-novigrad/Alchemic/keira_metz", [{ _tag: "StoryPhase", phase: "keira_metz_default" }]],
    ]);
    expect(
      keira[0]!.alternatives.some((phase) =>
        phase.conditions.some(
          (condition) => condition._tag === "StoryPhase" && condition.phase === "sq101_sex",
        ),
      ),
    ).toBe(true);
    const square = merchants.filter(
      ({ source }) =>
        source._tag === "Encounter" && source.spawnTree?.endsWith("novigrad_main_square.spawntree"),
    );
    expect(square.flatMap(({ stock }) => stock)).toEqual(
      expect.arrayContaining([
        "_store__LW_Novigrad_Merchant_Fish",
        "_store__LW_Novigrad_Merchant_Book",
        "_store__LW_Novigrad_Merchant_Antique",
      ]),
    );
    const shippedTemplates = new Set(merchants.map(({ template }) => template)).size;
    expect(coverage.sources.filter((row) => row.family.startsWith("merchant"))).toEqual([
      {
        family: "merchant-phases",
        found: 341,
        emitted: 295,
        skipped: [
          { reason: "alternative phase without a place", count: 38 },
          { reason: "placed in another region", count: 8 },
        ],
      },
      {
        family: "merchant-phases",
        region: "velen-novigrad",
        found: 341,
        emitted: 295,
        skipped: [
          { reason: "alternative phase without a place", count: 38 },
          { reason: "placed in another region", count: 8 },
        ],
      },
      {
        family: "merchant-templates",
        found: 200,
        emitted: shippedTemplates,
        // Only Velen and Novigrad's layers are scanned here, so the other templates are not sorted
        // into reasons.
        skipped: [
          {
            reason: "not shipped, and not every region was scanned",
            count: 200 - shippedTemplates,
          },
        ],
      },
      {
        family: "merchants",
        found: 132,
        emitted: 127,
        skipped: [{ reason: "shares an action point with another source", count: 5 }],
      },
      {
        family: "merchants",
        region: "velen-novigrad",
        found: 132,
        emitted: 127,
        skipped: [{ reason: "shares an action point with another source", count: 5 }],
      },
    ]);
    expect(coverage.unresolved.filter((row) => row.kind === "merchant")).toEqual([
      {
        kind: "merchant",
        reference: "quests/secondary_npcs/community_files/keira_metz.w2comm#4",
        reason: "no-position: no phase is placed, and its file names worlds of several regions",
      },
      {
        kind: "merchant",
        reference: "velen-novigrad/Shopkeeper/q309_olivier_no_shop",
        reason: "no-position",
      },
      {
        kind: "merchant",
        reference: "velen-novigrad/Shopkeeper/toderas_village_trader_01",
        reason: "tag-not-placed: toderas_village_trader_01",
      },
    ]);

    // Only Velen and Novigrad's layers are scanned here, so only its players have pins.
    const gwent = Schema.decodeUnknownSync(GwentFile)(readJson(join(first, entry.gwent!)));
    expect([
      gwent.cards.length,
      gwent.decks.length,
      gwent.players.length,
      gwent.games.length,
    ]).toEqual([228, 56, 139, 2]);
    expect(gwent.players.filter((player) => player.features.length > 0)).toHaveLength(70);
    const sourceTags = gwent.cards.flatMap((card) => card.sources.map((source) => source._tag));
    expect(
      ["Won", "Stock", "Container", "Quest"].map(
        (tag) => sourceTags.filter((each) => each === tag).length,
      ),
    ).toEqual([47, 72, 7, 7]);
    const prodigy = gwent.players.find((player) => player.id === "cg100_01_card_prodigy");
    expect(prodigy?.features).toEqual(["velen-novigrad/GwentPlayer/cg100_01_card_prodigy"]);
    expect(prodigy?.games.map((game) => [game.deck, game.rewards])).toEqual([
      ["CardProdigy", ["vernon"]],
    ]);
    expect(coverage.unresolved.filter((row) => row.kind.startsWith("gwent-"))).toEqual([
      {
        kind: "gwent-deck",
        reference: "Nml_Medium",
        reason: "a game deals it; no deck_collection has the name",
      },
      {
        kind: "gwent-game",
        reference:
          "dlc/bob/data/quests/minor_quests/quest_files/cg700_card_game/cg700_card_game.w2quest#11",
        reason: "no scene before the game names a character",
      },
      {
        kind: "gwent-game",
        reference:
          "dlc/bob/data/quests/minor_quests/quest_files/cg700_card_game/cg700_card_game_tournament.w2quest#53",
        reason: "no scene before the game names a character",
      },
      {
        kind: "gwent-game",
        reference: "quests/minor_quests/no_mans_land/mq1028_courier.w2phase#164",
        reason: "no deck name",
      },
      {
        kind: "gwent-game",
        reference: "quests/sidequests/novigrad/sq310_dangerous_game.w2phase#535",
        reason: "no deck name",
      },
      {
        kind: "gwent-player",
        reference: "velen-novigrad/GwentPlayer/nml_boat_maker~2",
        reason: "tag-not-placed: nml_rudnik_boatmaker_night",
      },
      {
        kind: "gwent-player",
        reference: "velen-novigrad/GwentPlayer/toderas_village_trader_01",
        reason: "tag-not-placed: toderas_village_trader_01",
      },
      // Reward blocks that hand a card to a character or container are no source.
      ...[
        ["quests/bugfixing_phase.w2phase#1420", "zoltan", "q001_academic_book_container"],
        ["quests/part_3/q310_pregeels_new.w2phase#2518", "fringilla", "q310_wh_officer"],
        ["quests/part_3/q310_pregeels_new.w2phase#2521", "natalis", "q310_wh_officer"],
        ["quests/part_3/q310_pregeels_new.w2phase#2524", "isengrim", "q310_wh_officer"],
        [
          "quests/sidequests/novigrad/sq310_dangerous_game.w2phase#876",
          "isengrim",
          "sq310_zeds_mobster_1",
        ],
      ].map(([reference, card, target]) => ({
        kind: "gwent-reward",
        reference,
        reason: `the quest gives ${card} to ${target}, not the player`,
      })),
    ]);
    const playerOf = (id: string) => gwent.players.find((player) => player.id === id);
    // A merchant's game in nml_shops_and_craftsmen takes no quest a sibling phase names.
    expect(playerOf("barons_keep_armorer_01")?.games.map((game) => game.quest)).toEqual([
      undefined,
    ]);
    // The innkeeper trades at the pin's point; the card-game quest keeps its journal title.
    const barkeep = playerOf("crossroads_barkeep");
    expect(barkeep?.merchants).toEqual([
      {
        feature: "velen-novigrad/GwentPlayer/crossroads_barkeep",
        merchant: "velen-novigrad/Innkeeper/crossroads_barkeep",
      },
    ]);
    const innkeeps = gwent.quests?.find((quest) => quest.id === barkeep?.games[0]?.quest);
    expect(textOf(strings, innkeeps?.titleStringId)).toBe("Gwent: Playing Innkeeps");
    // Lines decide a tie on scenes: q602's halfling, not Shani, who shares the scene.
    expect(playerOf("q602_halfling_gwent_3")?.games.map((game) => game.opponentInferred)).toEqual([
      true,
    ]);
    expect(
      gwent.players.flatMap((player) => player.games).filter((game) => game.opponentInferred),
    ).toHaveLength(52);
    expect(
      ["isengrim", "zoltan"].map((id) => gwent.cards.find((c) => c.id === id)?.sources),
    ).toEqual([[], []]);
    // A Gwent player's first template names a string the English table lacks; only the name used is
    // marked. Four Blood and Wine readables' description keys name strings the table lacks
    // (`ff701_notice`, `mq7015_contract`, `sq701_registration_note`, `sq701_vivienne_note`).
    expect(
      coverage.unresolved.filter((row) => row.kind === "string").map(({ reference }) => reference),
    ).toEqual(["1126960", "1137949", "1206860", "1206863"]);
    // Two debug journals hunt Katakans and Werewolves under titles no table holds (Bestiary, Contracts).
    expect(coverage.unresolved.filter((row) => row.kind === "bestiary-quest")).toEqual([
      {
        kind: "bestiary-quest",
        reference: "gameplay/journal/quests/biddebugquest.journal",
        reason: "its title, string 362517, has no English text",
      },
      {
        kind: "bestiary-quest",
        reference: "gameplay/journal/quests/biddebugquest2.journal",
        reason: "its title, string 390062, has no English text",
      },
    ]);
    expect(
      coverage.unresolved
        .filter((row) => row.kind === "bestiary-weakness")
        .map(({ reason }) => reason),
    ).toEqual(Array(3).fill("Chain Proto is no item the loot file defines"));
    // The templates whose own entry wins over the kill rule's (Bestiary, The join).
    expect(coverage.unresolved.filter((row) => row.kind === "monster-template")).toHaveLength(27);
    expect(coverage.unresolved.filter((row) => row.kind === "item-icon")).toHaveLength(75);

    const legend = Schema.decodeUnknownSync(LegendFile)(readJson(join(first, entry.legend)));
    expect(legend.pinTypes).toHaveLength(35);
    expect(
      legend.pinTypes.filter((row) => row.nameStringId === undefined).map((row) => row.pinType),
    ).toEqual(["HollowTree", "Teleport"]);
    expect(
      legend.pinTypes
        .filter((row) => row.descriptionStringId === undefined)
        .map((row) => row.pinType),
    ).toEqual(["Beehive", "GwentPlayer", "Teleport"]);
    const row = (type: string) => legend.pinTypes.find((each) => each.pinType === type);
    expect([
      textOf(strings, row("Beehive")?.nameStringId),
      textOf(strings, row("HollowTree")?.descriptionStringId),
      textOf(strings, row("RoadSign")?.descriptionStringId),
    ]).toEqual(["Honeycomb", "Might contain useful items.", expect.any(String)]);
    expect(
      coverage.sources
        .filter((row) => row.family.startsWith("collectibles-"))
        .map(({ family, region, found, emitted, skipped }) => [
          family,
          region,
          found,
          emitted,
          skipped,
        ]),
    ).toEqual([
      [
        "collectibles-Beehive",
        undefined,
        125,
        123,
        [{ reason: "layer group hidden at start", count: 2 }],
      ],
      [
        "collectibles-Beehive",
        "velen-novigrad",
        125,
        123,
        [{ reason: "layer group hidden at start", count: 2 }],
      ],
      [
        "collectibles-HollowTree",
        undefined,
        217,
        215,
        [{ reason: "layer group hidden at start", count: 2 }],
      ],
      [
        "collectibles-HollowTree",
        "velen-novigrad",
        217,
        215,
        [{ reason: "layer group hidden at start", count: 2 }],
      ],
    ]);

    // The counts of docs/data-sources.md, sections Loot definitions, Container loot and Herbs.
    expect(
      coverage.sources.filter((row) =>
        ["loot-tables", "items", "herbs", "containers"].includes(row.family),
      ),
    ).toEqual([
      {
        family: "containers",
        found: 10699,
        emitted: 10192,
        skipped: [
          { reason: "no-loot-param", count: 113 },
          { reason: "repeats a container of the same class and GUID", count: 1 },
          { reason: "repeats its template within 0.1 m", count: 375 },
          { reason: "unknown-loot-name", count: 18 },
        ],
      },
      {
        family: "containers",
        region: "velen-novigrad",
        found: 10699,
        emitted: 10192,
        skipped: [
          { reason: "no-loot-param", count: 113 },
          { reason: "repeats a container of the same class and GUID", count: 1 },
          { reason: "repeats its template within 0.1 m", count: 375 },
          { reason: "unknown-loot-name", count: 18 },
        ],
      },
      {
        family: "herbs",
        found: 16764,
        emitted: 16606,
        skipped: [
          { reason: "layer group hidden at start", count: 46 },
          { reason: "no-position", count: 3 },
          { reason: "repeats a herb of its kind within 0.1 m", count: 109 },
        ],
      },
      {
        family: "herbs",
        region: "velen-novigrad",
        found: 16764,
        emitted: 16606,
        skipped: [
          { reason: "layer group hidden at start", count: 46 },
          { reason: "no-position", count: 3 },
          { reason: "repeats a herb of its kind within 0.1 m", count: 109 },
        ],
      },
      {
        family: "items",
        found: 4949,
        emitted: 2738,
        skipped: [
          { reason: "defined again in a later file", count: 16 },
          { reason: "in no loot table", count: 2195 },
        ],
      },
      {
        family: "loot-tables",
        found: 2341,
        emitted: 2327,
        skipped: [{ reason: "defined again in a later file", count: 14 }],
      },
    ]);
    const velenEntry = entry.regions.find((region) => region.id === "velen-novigrad")!;
    const velenManifest = Schema.decodeUnknownSync(RegionManifest)(
      readJson(join(first, velenEntry.manifest)),
    );
    const velenDir = dirname(join(first, velenEntry.manifest));
    const containers = Schema.decodeUnknownSync(ContainersFile)(
      readJson(join(velenDir, velenManifest.files.containers ?? "")),
    );
    const herbs = Schema.decodeUnknownSync(HerbsFile)(
      readJson(join(velenDir, velenManifest.files.herbs ?? "")),
    );
    const loot = Schema.decodeUnknownSync(LootFile)(readJson(join(first, entry.loot ?? "")));
    const count = (values: ReadonlyArray<string>) =>
      Object.fromEntries(
        [...new Set(values)]
          .toSorted()
          .map((value) => [value, values.filter((v) => v === value).length]),
      );
    expect(
      count(containers.containers.flatMap((row) => row.notable?.map((rule) => rule._tag) ?? [])),
    ).toEqual({
      GuaranteedTreasure: 194,
      PinnedByGame: 144,
      TreasureHunt: 34,
    });
    expect(containers.containers.filter((row) => row.notable !== undefined)).toHaveLength(292);
    // One-entry unique tables without a chance always give their item (Container loot, Randomness).
    // The item ID Aerondight is named Maugrim (`item_name_maugrim`): two Velen chests hold it here and
    // a third in Skellige. Blood and Wine's sword, `Aerondight EP2`, is in no loot table.
    const holding = (item: string) =>
      containers.containers.filter((row) =>
        row.notable?.some(
          (rule) =>
            rule._tag === "GuaranteedTreasure" && rule.entries.some((entry) => entry.item === item),
        ),
      );
    expect(
      ["Moonblade", "Harvall", "Aerondight"].map((item) => [
        item,
        holding(item).length,
        holding(item).every((row) => row.badges?.includes("relic") === true),
      ]),
    ).toEqual([
      ["Moonblade", 2, true],
      ["Harvall", 4, true],
      ["Aerondight", 2, true],
    ]);
    // A camp pin takes the camp's chest over nearer junk, and the visible chest over its hidden copy.
    const campChest = (tag: string) => {
      const owner = containers.containers.find((row) =>
        row.pins?.some((pin) => pin === `velen-novigrad/BanditCampfire/${tag}`),
      );
      return owner === undefined
        ? undefined
        : containers.templates[owner.template]?.path.split("/").pop();
    };
    expect(
      ["nml_mp_bm2", "nml_mp_de2", "ep1_poi09_mp", "ep1_poi09_mp_bugfix"].map(campChest),
    ).toEqual([
      "old_chest_muddy_container__militarycamp_bandits__everywhere.w2ent",
      "chest_wooden_container__treasure__q3__novigrad.w2ent",
      "ep1_poi_09_cont.w2ent",
      "ep1_poi_09_cont.w2ent",
    ]);
    // Every hollow tree and beehive pin gets the loot of its container, a nest pin its nest's, and no
    // container makes a second pin.
    const pinned = containers.containers.flatMap((row) => row.pins ?? []);
    expect(new Set(pinned).size).toBe(pinned.length);
    expect(count(pinned.map((id) => id.split("/")[1] ?? ""))).toEqual({
      BanditCampfire: 33,
      Beehive: 123,
      BossAndTreasure: 33,
      Contraband: 4,
      HollowTree: 215,
      MonsterNest: 27,
      PlayerStash: 2,
      RescuingTown: 3,
      SpoilsOfWar: 3,
      TreasureHuntMappin: 39,
    });
    expect([herbs.kinds.length, herbs.points.x.length, herbs.inside.length]).toEqual([
      31, 16606, 661,
    ]);
    // Since 2026-12-11 also 331 people's drops, 23 fixed container inventories and 10 tables of
    // quest-placed items, every entry of which is given on its own.
    expect([loot.tables.length, loot.items.length]).toEqual([2327, 2738]);
    expect(
      count(loot.tables.flatMap((table) => table.entries.map((entry) => entry.odds._tag))),
    ).toEqual({
      Guaranteed: 1942,
      Pool: 6780,
      Stated: 5438,
      Unstated: 1087,
    });
    expect(
      [
        "RoadSign",
        "Whetstone",
        "BanditCamp",
        "BanditCampfire",
        "DungeonCrawl",
        "PlayerStashDiscoverable",
        "Entrance",
      ].map((type) => pinTypeName(type, strings, legend)),
    ).toEqual([
      "Signpost",
      "Grindstone",
      "Person(s) in Distress",
      "Bandit Camp",
      "Monster Den",
      "Stash",
      "Entrance",
    ]);
    expect(legend.categories.map((row) => [row.id, textOf(strings, row.nameStringId)])).toEqual([
      ["general", "General"],
      ["exploration", "Exploration"],
      ["buffs", "Buffs"],
      ["other", undefined],
      ["hidden", undefined],
    ]);
    expect(coverage.unresolved.filter((row) => row.kind === "pin-type")).toEqual([]);

    expect(coverage.sources.filter((row) => row.family === "pin-symbols")).toEqual([
      { family: "pin-symbols", found: 136, emitted: 136, skipped: [] },
    ]);
    expect(coverage.unresolved.filter((row) => row.kind.startsWith("pin-symbol"))).toEqual([]);

    const pins = Schema.decodeUnknownSync(PinSymbolsFile)(readJson(join(first, entry.pinSymbols!)));
    expect(pins.source).toMatchObject({
      bundle: "r4gui.bundle",
      depotPath: "gameplay/gui_new/swf/worldmap/panel_worldmap.redswf",
      recordIndex: 0,
    });
    const ids = pins.symbols.map((symbol) => symbol.id);
    // The movie's 136 frames and the atlas's hollow tree, beehive, corpse and Gwent player.
    expect(ids.length).toBe(140);
    // Each symbol's pictures at the map's and the legend's scale, one file per pixel ratio.
    for (const symbol of pins.symbols) {
      for (const file of [...symbol.map.files, ...symbol.legend.files]) {
        expect(file).toMatch(new RegExp(`^data/pins/${symbol.id}-(?:map|legend)\\.`));
      }
    }
    // The layers the pictures are drawn from: the extractor's model of the movie.
    const game = openGame(root!);
    const movie = loadMovie(game, PIN_MOVIE);
    const fonts = readFonts(game);
    const { symbols } = pinSymbols(movie.movie, PIN_SPRITE_CLASS, {
      textures: movie.textures,
      ...(fonts === undefined ? {} : { fonts }),
    });
    game.close();
    expect(
      [
        ...symbols.map((symbol) => symbol.id),
        "Beehive",
        "Corpse",
        "GwentPlayer",
        "HollowTree",
      ].toSorted(),
    ).toEqual(ids);
    const layers = symbols.flatMap((symbol) => symbol.layers);
    const drawn = layers.flatMap((layer) =>
      layer._tag === "Clip" || layer._tag === "Filter" ? layer.layers : [layer],
    );
    const painted = drawn.flatMap((layer) => (layer._tag === "Image" ? [] : [layer]));
    expect([
      painted.filter((layer) => layer._tag === "Fill").length,
      painted.filter((layer) => layer._tag === "Stroke").length,
      layers.filter((layer) => layer._tag === "Clip").length,
    ]).toEqual([805, 77, 37]);
    const kinds = (id: string) =>
      symbols
        .find((symbol) => symbol.id === id)!
        .layers.map((layer) =>
          layer._tag === "Filter"
            ? `Filter(${layer.layers.map((inner) => inner._tag).join("+")})`
            : layer._tag,
        )
        .join(" ");
    expect(
      [
        "Enemy",
        "EnemyDead",
        "HorseRacingNPC",
        "QuestObjective",
        "QuestObjectiveOther",
        "QuestReturn",
        "QuestAvailableBaW",
      ].map(kinds),
    ).toEqual([
      "Image",
      "Stroke Image",
      "Image",
      "Image",
      "Image",
      "Filter(Fill)",
      "Filter(Fill) Fill",
    ]);
    const filtered = symbols.filter((symbol) =>
      symbol.layers.some((layer) => layer._tag === "Filter"),
    );
    expect(filtered.map((symbol) => symbol.id)).toEqual(["QuestAvailableBaW", "QuestReturn"]);
    // The game's one GlowFilter: RGBA 254, 134, 75, 255, blur 7 × 7, strength 634/256, 2 passes, outer.
    const glow = filtered[0]!;
    expect(glow.viewBox).toEqual([-172, -299, 343, 587]);
    expect(glow.layers[0]?._tag === "Filter" ? glow.layers[0].filters : []).toEqual([
      {
        type: "glow",
        colour: "#fe864b",
        alpha: 1,
        blurX: 7,
        blurY: 7,
        passes: 2,
        strength: 634 / 256,
        angle: 0,
        distance: 0,
        knockout: false,
      },
    ]);
    const images = drawn.flatMap((layer) => (layer._tag === "Image" ? [layer] : []));
    expect([images.length, new Set(images.map((image) => image.bitmap)).size]).toEqual([5, 4]);
    expect(images.map((image) => [image.width, image.height])).toEqual([
      [32, 32],
      [32, 32],
      [32, 32],
      [128, 128],
      [128, 128],
    ]);
    const questReturn = symbols.find((symbol) => symbol.id === "QuestReturn")!;
    expect(questReturn.viewBox).toEqual([-97, -149, 194, 301]);
    expect(questReturn.layers[0]).toMatchObject({
      _tag: "Filter",
      filters: [
        {
          type: "dropShadow",
          colour: "#333333",
          alpha: 1,
          blurX: 2,
          blurY: 2,
          passes: 1,
          strength: 20,
          distance: 0,
          knockout: false,
        },
      ],
    });
    expect(
      symbols.filter((symbol) => symbol.layers.some((layer) => layer._tag === "Clip")).length,
    ).toBe(20);
    expect(
      Math.max(...layers.map((layer) => (layer._tag === "Clip" ? layer.clips.length : 0))),
    ).toBe(2);
    expect(painted).toHaveLength(882);
    const strokes = painted.flatMap((layer) =>
      layer._tag === "Stroke" ? [`${layer.cap}/${layer.join}/${layer.miterLimit ?? ""}`] : [],
    );
    expect([
      strokes.filter((key) => key === "round/round/").length,
      strokes.filter((key) => key === "butt/miter/10").length,
    ]).toEqual([58, 19]);
    expect(
      symbols.every(
        ({ viewBox: [x, y, width, height] }) =>
          x <= 0 && y <= 0 && x + width >= 0 && y + height >= 0,
      ),
    ).toBe(true);
    // The symbol of the largest `viewBox[side]` among `symbols`, and that value.
    const largest = (among: typeof symbols, side: 2 | 3) => {
      const top = among.reduce((a, b) => (b.viewBox[side] > a.viewBox[side] ? b : a));
      return [top.id, top.viewBox[side]];
    };
    expect([
      Math.min(...symbols.map((symbol) => symbol.viewBox[2])),
      Math.min(...symbols.map((symbol) => symbol.viewBox[3])),
    ]).toEqual([72, 111]);
    expect(largest(symbols, 2)).toEqual(["Enchanter", 473]);
    // With its glow's reach; the tallest outline, which docs/data-sources.md measures, is 459.
    expect(largest(symbols, 3)).toEqual(["QuestAvailableBaW", 587]);
    expect(
      largest(
        symbols.filter((symbol) => !filtered.includes(symbol)),
        3,
      ),
    ).toEqual(["Player", 459]);
    const same = (a: string, b: string) =>
      JSON.stringify(symbols.find((s) => s.id === a)!.layers) ===
      JSON.stringify(symbols.find((s) => s.id === b)!.layers);
    expect([
      same("SideQuest", "StoryQuest"),
      same("HorseRace", "NonQuestHorseRace"),
      same("PlayerStash", "PlayerStashDiscoverable"),
      same("QuestBelgard", "QuestVermentino"),
      same("Entrance", "RoadSign"),
    ]).toEqual([true, true, true, true, false]);

    // Every element of the table was found in build 5.0.0.1145604; the stage checks each size.
    // Where the sources and sizes differ from the prototype's table, see the comment
    // above UI_ELEMENTS.
    expect(coverage.sources.filter((row) => row.family === "ui-elements")).toEqual([
      {
        family: "ui-elements",
        found: UI_ELEMENTS.length,
        emitted: UI_ELEMENTS.length,
        skipped: [],
      },
    ]);
    expect(coverage.unresolved.filter((row) => row.kind === "ui-elements")).toEqual([]);
    const ui = Schema.decodeUnknownSync(UiElementsFile)(readJson(join(first, entry.uiElements!)));
    expect(ui.sources.map((source) => [source.bundle, source.depotPath])).toEqual([
      ["r4gui.bundle", UI_MOVIES.worldmap],
      ["r4gui.bundle", UI_MOVIES.overlay],
      ["r4gui.bundle", UI_MOVIES.common],
      ["r4gui.bundle", UI_MOVIES.journal],
      ["r4gui.bundle", UI_MOVIES.deckBuilder],
    ]);
    expect(ui.frames.map((frame) => [frame.name, frame.slice, frame.fill])).toEqual(
      UI_ELEMENTS.filter((each) => each.kind === "frame")
        .toSorted(Order.mapInput(Order.String, (each: UiElementEntry) => each.name))
        .map((each) => [each.name, each.slice, each.fill ?? false]),
    );
    expect(ui.bitmaps.map((bitmap) => [bitmap.name, bitmap.width, bitmap.height])).toEqual([
      ["vignette", 512, 256],
    ]);

    expect(coverage.sources.filter((row) => row.family.startsWith("interior"))).toEqual([
      {
        family: "interior-entrances",
        found: 29,
        emitted: 28,
        skipped: [{ reason: "farther-than-15-m", count: 1 }],
      },
      {
        family: "interior-entrances",
        region: "velen-novigrad",
        found: 29,
        emitted: 28,
        skipped: [{ reason: "farther-than-15-m", count: 1 }],
      },
      {
        family: "interior-picture-fits",
        found: 177,
        emitted: 46,
        skipped: [
          { reason: "building-refused", count: 2 },
          { reason: "fits", count: 62 },
          { reason: "no-roofs", count: 2 },
          { reason: "roofs-flat", count: 1 },
          { reason: "roofs-worse", count: 42 },
          { reason: "small-gain", count: 22 },
        ],
      },
      {
        family: "interior-textures",
        found: 1025,
        emitted: 413,
        expected: 1025,
        skipped: [{ reason: "not-used-by-an-extracted-region", count: 612 }],
      },
      {
        family: "interiors",
        found: 1036,
        emitted: 926,
        skipped: [
          { reason: "missing-texture", count: 100 },
          { reason: "no-texture-name", count: 10 },
        ],
      },
      {
        family: "interiors",
        region: "velen-novigrad",
        found: 1036,
        emitted: 926,
        skipped: [
          { reason: "missing-texture", count: 100 },
          { reason: "no-texture-name", count: 10 },
        ],
      },
    ]);
    const unresolvedKinds = coverage.unresolved.map((row) => row.kind);
    // The kinds are checked one at a time; this catches a kind no check expects.
    expect([...new Set(unresolvedKinds)].toSorted()).toEqual([
      "bestiary-art",
      "bestiary-quest",
      "bestiary-weakness",
      "container-loot-table",
      "gwent-deck",
      "gwent-game",
      "gwent-player",
      "gwent-reward",
      "interior-duplicate-guid",
      "interior-picture-fit",
      "interior-scale",
      "interior-texture",
      "item-icon",
      "item-name",
      "items-plus",
      "loot-item",
      "merchant",
      "monster-template",
      "pin-custom-name",
      "quest",
      "quest-outside-map",
      "quest-pin",
      "quest-start",
      "string",
    ]);
    expect(
      [
        "interior-duplicate-guid",
        "interior-scale",
        "interior-texture",
        "quest-outside-map",
        "quest-pin",
        "quest-start",
      ].map((kind) => unresolvedKinds.filter((each) => each === kind).length),
    ).toEqual([1, 1, 26, 15, 114, 59]);
    // One row per picture the fit refused: 2 + 1 + 2 + 42 + 22 in the picture-fits row above.
    expect(unresolvedKinds.filter((kind) => kind === "interior-picture-fit")).toHaveLength(69);
    expect(
      ["container-loot-table", "item-name", "items-plus", "loot-item"].map(
        (kind) => unresolvedKinds.filter((each) => each === kind).length,
      ),
    ).toEqual([6, 4, 45, 13]);

    const velen = entry.regions.find((region) => region.id === "velen-novigrad")!;
    const regionDir = dirname(join(first, velen.manifest));
    const manifest = Schema.decodeUnknownSync(RegionManifest)(
      readJson(join(first, velen.manifest)),
    );
    const interiors = Schema.decodeUnknownSync(InteriorIndex)(
      readJson(join(regionDir, manifest.files.interiors!)),
    );
    const allFloors = interiors.interiors.flatMap((interior) => interior.floors);
    expect([
      interiors.interiors.length,
      interiors.interiors.filter((interior) => interior.kind === "entity").length,
    ]).toEqual([797, 272]);
    expect([
      allFloors.length,
      allFloors.filter(isMapped).length,
      new Set(allFloors.filter(isMapped).map((floor) => floor.image.path)).size,
    ]).toEqual([1036, 926, 413]);
    // Every area stores a guid, as docs/data-sources.md says of all 2,077 components,
    // so no floor ID ends in ".".
    expect(allFloors.filter((floor) => floor.id.endsWith(".")).map((floor) => floor.id)).toEqual(
      [],
    );

    // The Crow's Perch werewolf lair: the worked example of the data sources document.
    const lair = interiors.interiors.find(
      (interior) => interior.id === "E58C00C1-4ACF4FBD-C97987B0-85FED6F7",
    )!;
    const [den] = lair.floors;
    expect([
      lair.kind,
      lair.floors.length,
      den!.id,
      den!.name,
      den!.yaw,
      den!.metresPerPixel,
    ]).toEqual([
      "entity",
      1,
      "E58C00C1-4ACF4FBD-C97987B0-85FED6F7.61A9E9EF-452F6EE7-5855D2A4-7F117EF2",
      "novigrad_cp10_werewolf_lair",
      0,
      0.091552734375,
    ]);
    expect([den!.image?.width, den!.image?.height]).toEqual([992, 992]);
    expect(den!.centre.x).toBeCloseTo(-375.8627, 3);
    expect(den!.centre.y).toBeCloseTo(542.0022, 3);
    expect(den!.minZ).toBeCloseTo(-19.5133, 3);
    expect(den!.maxZ).toBeCloseTo(9.3368, 3);
    expect(
      lair.entrances.map((entrance) => [entrance.featureId, entrance.link, entrance.distance]),
    ).toEqual([["velen-novigrad/Entrance/cave_entrance_01", "inside", 0]]);
    if (!isMapped(den!)) throw new Error("the lair has no picture");
    const tip = worldToFloor(den, lair.entrances[0]!.position);
    expect(tip.u).toBeCloseTo(397.897, 1);
    expect(tip.v).toBeCloseTo(171.151, 1);

    // One house is stored twice under one GUID: once through its template, once inline.
    const twins = interiors.interiors.filter((interior) =>
      interior.id.startsWith("C7304414-4EE7BA0B-CE3F1FAC-2C89166D"),
    );
    expect(
      twins.map((interior) => [
        interior.id,
        interior.evidence.footprint,
        interior.source.recordIndex,
      ]),
    ).toEqual([
      ["C7304414-4EE7BA0B-CE3F1FAC-2C89166D~1", "computed", 27],
      ["C7304414-4EE7BA0B-CE3F1FAC-2C89166D~2", "stored", 34],
    ]);
    const computed = twins[0]!.floors;
    expect(computed.map((floor) => [floor.name, floor.image?.width])).toEqual([
      ["poor_woodenroof_med_interior_1", 108],
      ["poor_woodenroof_med_interior_2", 140],
    ]);
    expect(computed[0]!.minZ).toBeCloseTo(37.6518, 3);
    expect(computed[0]!.maxZ).toBeCloseTo(42.6189, 3);
    expect(computed[0]!.yaw).toBeCloseTo(77.752243, 4);
    expect(computed[1]!.centre.x).toBeCloseTo(1421.9694, 3);
    expect(computed[1]!.centre.y).toBeCloseTo(-166.6361, 3);
  });

  const SQ107 = "5C8108FD-45D9966D-21960981-F9AFBBD2";
  const near = (
    actual: { readonly x: number; readonly y: number; readonly z: number } | undefined,
    x: number,
    y: number,
    z: number,
  ): void => {
    expect(actual?.x).toBeCloseTo(x, 3);
    expect(actual?.y).toBeCloseTo(y, 3);
    expect(actual?.z).toBeCloseTo(z, 3);
  };

  test("objectives in play order", { timeout: 900_000 }, () => {
    const game = openGame(root!);
    const sources = readQuestSources(game, discoverRegions(game));
    const english = readStringTable(game.stringTable("en"));
    const listed = sources.journals.filter(
      (journal) => journal.area !== undefined && journal.phases.flat().length > 0,
    );
    const titleOf = (journal: (typeof listed)[number]) =>
      english.strings.get(journal.titleStringId ?? -1) ?? "";
    // Each line in play order, and whether the graph reaches it.
    const linesOf = (journal: (typeof listed)[number]) => {
      const objectives = journal.phases.flat();
      const steps = sources.objectiveSteps?.get(journal.guid);
      const { ranks } = playOrderOf(
        steps,
        objectives.map(({ guid }) => guid),
      );
      const lines = objectives
        .map(({ guid, titleStringId }, order) => ({
          text: english.strings.get(titleStringId ?? -1)?.trim() ?? "",
          reached: steps?.has(guid) ?? false,
          rank: ranks?.[order] ?? order,
        }))
        .filter(({ text }) => text !== "")
        .toSorted((a, b) => a.rank - b.rank);
      return { lines, ordered: ranks !== undefined };
    };
    const played = (title: string): ReadonlyArray<string> =>
      linesOf(listed.find((journal) => titleOf(journal) === title)!).lines.map(({ text }) => text);
    // The first three lines of one text each, as the journal shows them unrevealed.
    const shown = (title: string) => [...new Set(played(title))].slice(0, 3);
    const contracts = listed.filter((journal) => journal.type === "contract").map(titleOf);
    expect(contracts).toHaveLength(35);
    const late = /^(Kill|Defeat|Take a trophy|Collect|Chase down and kill|Find the .* and kill)/;
    expect(contracts.filter((title) => late.test(played(title)[0] ?? ""))).toEqual([]);
    const rewarded = contracts.filter((title) =>
      played(title).some((text) => /reward/i.test(text)),
    );
    expect(rewarded).toHaveLength(26);
    // Among the steps the graph reaches, the reward is last but in these (docs/data-sources.md,
    // Objective play order).
    const reachedLines = (title: string) =>
      linesOf(listed.find((journal) => titleOf(journal) === title)!)
        .lines.filter(({ reached }) => reached)
        .map(({ text }) => text);
    expect(
      rewarded
        .filter((title) => !/reward/i.test(reachedLines(title).at(-1) ?? "reward"))
        .toSorted(),
    ).toEqual(
      [
        // The reward waits on a fact set after the fight, which the walk does not follow.
        "Contract: Devil by the Well",
        // A step the player can meet at any time, or on another branch.
        "Contract: Deadly Delights",
        "Contract: The Creature from Oxenfurt Forest",
        // An optional step, or one told after the reward.
        "Contract: Bovine Blues",
        "Contract: Here Comes the Groom",
        // A step at the reward's own depth, which the journal lists after the reward.
        "Contract: Missing Miners",
        "Contract: Muire D'yaeblen",
        "Contract: Phantom of the Trade Route",
      ].toSorted(),
    );
    // Ratchets on the order the journal shows, steps the graph never reaches last: a better walk
    // lowers them, a worse one fails.
    expect(
      rewarded.filter((title) => !/reward/i.test(played(title).at(-1)!)).length,
    ).toBeLessThanOrEqual(15);
    const kill = /^(Kill|Defeat|Take a trophy|Chase down and kill)/;
    const investigation = /Witcher Senses|^(Follow|Talk|Find|Examine)/;
    const killFirst = contracts.filter((title) => {
      const lines = played(title);
      const first = lines.findIndex((text) => kill.test(text));
      return (
        first >= 0 &&
        lines.findLastIndex((text) => investigation.test(text) && !kill.test(text)) > first
      );
    });
    expect(killFirst.length).toBeLessThanOrEqual(18);
    const guessedEarly = listed.filter((journal) => {
      const { lines, ordered } = linesOf(journal);
      const texts = [...new Set(lines.map(({ text }) => text))];
      const first = texts.slice(0, 3).map((text) => lines.find((line) => line.text === text)!);
      return ordered && texts.length > 3 && first.some(({ reached }) => !reached);
    });
    expect(guessedEarly.length).toBeLessThanOrEqual(3);
    expect(shown("Contract: An Elusive Thief").filter((text) => kill.test(text))).toEqual([]);
    expect(shown("Family Matters")).not.toContainEqual(expect.stringMatching(/lubberkin/));
    const jenny = played("Contract: Jenny o' the Woods");
    expect(jenny.indexOf("Kill the monster.")).toBeGreaterThan(
      jenny.indexOf("Find the lovers' meeting spot."),
    );
    expect(jenny[0]).toBe("Talk to the ealdorman of Midcopse.");
    expect(played("Contract: Devil by the Well")[0]).toBe("Ask Odolan about the contract.");
    expect(played("Contract: Woodland Beast")[0]).toMatch(/^Talk to the commander/);
    expect(played("Pyres of Novigrad")[0]).toBe("Visit Triss in her house.");
    game.close();
  });

  test("a quest without a level sorts by its chain across regions", { timeout: 900_000 }, () => {
    const game = openGame(root!);
    const regions = discoverRegions(game);
    const sources = readQuestSources(game, regions);
    const english = readStringTable(game.stringTable("en"));
    const hidden = hiddenLayerGroups(game);
    const chained = (id: string) => {
      const { index } = resolveQuests(
        regions.find((region) => region.id === id)!,
        {
          sources,
          places: createTagIndex(),
          features: [],
          floorAt: undefined,
          givers: {
            layerPoints: createMerchantCollector(game, sources.givers, hidden).actionPoints(),
            hidden,
          },
          containers: { placements: [], loot: readLootIndex(game) },
        },
        english,
      );
      return index.quests
        .filter((quest) => quest.level === undefined)
        .map((quest) => [english.strings.get(Number(quest.titleStringId)), quest.chainLevel]);
    };
    expect(chained("white-orchard")).toContainEqual(["Lilac and Gooseberries", 3]);
    expect(chained("kaer-morhen")).toEqual(
      expect.arrayContaining([
        ["Kaer Morhen", 3],
        ["Disturbance", expect.any(Number)],
      ]),
    );
    game.close();
  });

  test("quests of Velen and Novigrad", { timeout: 900_000 }, () => {
    const game = openGame(root!);
    const regions = discoverRegions(game);
    const region = regions.find((candidate) => candidate.id === "velen-novigrad")!;
    const sources = readQuestSources(game, regions);
    const objectives = sources.journals.flatMap((journal) => journal.phases.flat());
    expect(sources.journals).toHaveLength(416);
    expect(sources.journals.filter((journal) => journal.area === undefined)).toHaveLength(26);
    expect(objectives).toHaveLength(3380);
    expect(new Set(objectives.map((entry) => entry.guid)).size).toBe(3374);
    expect(objectives.flatMap((entry) => entry.pins)).toHaveLength(4715);
    expect([1, 9, 2, 11].map((area) => sources.areas.get(area))).toEqual([
      "velen-novigrad",
      "velen-novigrad",
      "skellige",
      "toussaint",
    ]);

    const places = createTagIndex();
    const hidden = hiddenLayerGroups(game);
    const givers = createMerchantCollector(game, sources.givers, hidden);
    const placements = createLootPlacementCollector(game, hidden);
    scanLayers(game, region.worldDirs, [places.visitor, givers.visitor, placements.visitor]);
    const english = readStringTable(game.stringTable("en"));
    const { index, rows, unresolved } = resolveQuests(
      region,
      {
        sources,
        places,
        features: [],
        floorAt: undefined,
        givers: { layerPoints: givers.actionPoints(), hidden },
        containers: { placements: placements.containers(), loot: readLootIndex(game) },
      },
      english,
    );
    const sorted = rows.map((row) => ({
      ...row,
      skipped: [...(row.skipped ?? [])].sort((a, b) =>
        a.reason < b.reason ? -1 : a.reason > b.reason ? 1 : 0,
      ),
    }));
    expect(sorted).toEqual([
      { family: "quests", region: "velen-novigrad", found: 185, emitted: 185, skipped: [] },
      {
        family: "quest-objectives",
        region: "velen-novigrad",
        found: 1473,
        emitted: 1460,
        skipped: [{ reason: "no-text", count: 13 }],
      },
      {
        family: "quest-pins",
        region: "velen-novigrad",
        found: 2108,
        // The research measured 1604 and 121, but its regex dropped the
        // `…;dlc\bob\data\levels\bob\bob` layer names: Palmerin (3 pins) and Milton (2)
        // of q701ahook come from communities that also name Toussaint.
        emitted: 1599,
        skipped: [
          { reason: "mobile-no-position", count: 247 },
          { reason: "mobile-other-world", count: 126 },
          { reason: "no-tag", count: 2 },
          { reason: "not-found", count: 96 },
          { reason: "objective-not-listed", count: 22 },
          { reason: "other-region", count: 16 },
        ],
      },
      {
        family: "quest-starts-placed",
        region: "velen-novigrad",
        found: 185,
        emitted: 110,
        skipped: [
          { reason: "main, no earlier quest found", count: 9 },
          { reason: "main, starts after another quest", count: 32 },
          { reason: "no start found", count: 34 },
        ],
      },
      {
        family: "quest-play-order",
        region: "velen-novigrad",
        found: 185,
        emitted: 122,
        skipped: [
          { reason: "journal-order", count: 3 },
          { reason: "partly-journal-order", count: 60 },
        ],
      },
      {
        family: "quest-objective-play-order",
        region: "velen-novigrad",
        found: 1460,
        emitted: 1251,
        skipped: [{ reason: "not-reached-by-graph", count: 209 }],
      },
    ]);
    const tags = new Map<string, number>();
    for (const quest of index.quests)
      for (const entry of quest.objectives)
        for (const location of entry.locations)
          tags.set(location._tag, (tags.get(location._tag) ?? 0) + 1);
    expect(Object.fromEntries(tags)).toEqual({
      ConditionalTarget: 654,
      MobileTarget: 526,
      Point: 374,
      SearchArea: 467,
      Unresolved: 217,
    });
    // 36 spawned givers had no position before the community-phase join.
    expect(unresolved.filter(({ kind }) => kind === "quest-start")).toHaveLength(4);
    expect(sources.levels.size).toBe(355);
    expect(index.quests.filter((quest) => quest.level !== undefined)).toHaveLength(168);
    expect(index.quests.filter((quest) => quest.descriptionStringIds !== undefined)).toHaveLength(
      184,
    );
    const familyMatters = index.quests.find(
      (quest) => english.strings.get(Number(quest.titleStringId)) === "Family Matters",
    );
    expect([familyMatters?.level, familyMatters?.descriptionStringIds?.length]).toEqual([6, 9]);
    const positions = index.quests.flatMap((quest) => [
      ...markersOf(
        quest.id,
        "start",
        quest.starts.map(({ location }) => location),
      ),
      ...quest.objectives.flatMap(({ id, locations }) => markersOf(quest.id, id, locations)),
    ]);
    expect(positions.filter(({ position: { x, y, z } }) => x === 0 && y === 0 && z === 0)).toEqual(
      [],
    );
    expect(
      index.quests.filter((quest) => quest.objectives.some((entry) => entry.branch !== undefined)),
    ).toHaveLength(0);

    const quest = index.quests.find((candidate) => candidate.id === SQ107)!;
    expect({
      type: quest.type,
      expansion: quest.expansion,
      title: quest.titleStringId,
      journal: quest.journal.depotPath,
    }).toEqual({
      type: "secondary",
      expansion: "base",
      title: "521042",
      journal: "dlc/dlc7/journal/quests/sq107pigs.journal",
    });
    expect(quest.objectives.map((entry) => entry.textStringId)).toEqual([
      "521043",
      "521044",
      "521601",
      "526785",
      "533215",
      "524097",
      "524127",
      "524128",
      "524470",
      "533342",
      "529315",
      "531257",
      "531306",
      "533240",
      "1073487",
    ]);
    expect(quest.objectives.map((entry) => entry.stage)).toEqual([
      0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2,
    ]);
    expect(quest.objectives[0]!.id).toBe(`${SQ107}/E3990709-4717D71E-E7E323BF-E028BD9D`);
    expect(quest.objectives[5]!.count).toBe(9);
    const at = (order: number): ReadonlyArray<QuestLocation> => quest.objectives[order]!.locations;

    const [hut] = at(2);
    expect(hut?._tag === "Point" && { tag: hut.tag, ...hut.evidence, bundle: "" }).toEqual({
      tag: "sq107_pin_vault",
      join: "layer-entity",
      bundle: "",
      depotPath: "dlc/dlc7/levels/novigrad/sq107/vault/mappins/sq107_vault_location.w2l",
      index: 1,
    });
    near(hut?._tag === "Point" ? hut.position : undefined, 1547.8201, -31.4197, 11.1537);

    const [windmill, ...pigs] = at(5);
    expect(windmill?._tag === "SearchArea" && windmill.radius).toBe(15);
    near(windmill?._tag === "SearchArea" ? windmill.centre : undefined, 1253.4077, 84.836, 30.9993);
    expect(pigs.map((pig) => pig._tag === "MobileTarget" && pig.knownPositions.length)).toEqual([
      1, 1, 1, 1, 1, 1, 1, 1, 1,
    ]);

    const [herd] = at(0);
    expect(herd?._tag === "MobileTarget" && herd.entityTag).toBe("sq107_pig");
    expect(herd?._tag === "MobileTarget" && herd.knownPositions.length).toBe(16);
    near(
      herd?._tag === "MobileTarget" ? herd.knownPositions[0] : undefined,
      1216.4509,
      31.5135,
      36.3942,
    );
    expect(
      herd?._tag === "MobileTarget" && [...new Set(herd.evidence.map((entry) => entry.depotPath))],
    ).toEqual([
      "dlc/dlc7/data/spawnsets/sq107_pigs_house01.w2comm",
      "dlc/dlc7/data/spawnsets/sq107_pigs_house02.w2comm",
      "dlc/dlc7/data/spawnsets/sq107_pigs_house03.w2comm",
      "dlc/dlc7/data/spawnsets/sq107_temple_pigs.w2comm",
    ]);

    const [fool] = at(1);
    expect(fool?._tag === "MobileTarget" && fool.knownPositions.length).toBe(2);
    near(
      fool?._tag === "MobileTarget" ? fool.knownPositions[0] : undefined,
      1240.8069,
      96.6763,
      28.8824,
    );
    near(
      fool?._tag === "MobileTarget" ? fool.knownPositions[1] : undefined,
      1447.72,
      -96.4271,
      4.9466,
    );

    expect(at(3).map((wolf) => wolf._tag === "MobileTarget" && wolf.knownPositions.length)).toEqual(
      [1, 1, 1],
    );
    expect(at(4)).toMatchObject([
      { _tag: "MobileTarget", entityTag: "sq107_harassers", knownPositions: [] },
    ]);
    for (const order of [6, 8, 9])
      expect(at(order)).toEqual([{ _tag: "Unresolved", reason: "no-map-pin" }]);

    const [reward] = at(10);
    near(reward?._tag === "Point" ? reward.position : undefined, 1234.6592, 47.9304, 33.1604);
    const [clues] = at(11);
    expect(clues?._tag === "SearchArea" && clues.radius).toBe(38);
    near(clues?._tag === "SearchArea" ? clues.centre : undefined, 1461.0352, -89.8829, 7.6641);
    expect(at(12).map((location) => location._tag)).toEqual(["MobileTarget", "SearchArea"]);
    const [, circle] = at(12);
    expect(circle?._tag === "SearchArea" && circle.radius).toBe(5);
    near(circle?._tag === "SearchArea" ? circle.centre : undefined, 1443.6134, -94.6772, 4.9466);
    const [gate] = at(13);
    near(gate?._tag === "Point" ? gate.position : undefined, 1494.2748, -81.5791, 7.5671);
    const [vaultPig] = at(14);
    near(
      vaultPig?._tag === "MobileTarget" ? vaultPig.knownPositions[0] : undefined,
      1464.0315,
      -87.595,
      7.6641,
    );

    // The research's counts: 330 marker blocks, 266 attributed, 20 ambiguous, 44 with no
    // journal reference. Test and review graphs hold 4 of the attributed; the playing-graph
    // and quest-code rules attribute 9 more, now that a journal without an area is no candidate.
    expect(sources.starts.markers).toHaveLength(271);
    expect(
      sources.starts.markers.filter((marker) => marker.attribution !== undefined),
    ).toHaveLength(9);
    expect(
      sources.starts.unattributed.filter((marker) => marker.reason === "ambiguous"),
    ).toHaveLength(18);
    expect(
      sources.starts.unattributed.filter((marker) => marker.reason === "no-journal-reference"),
    ).toHaveLength(37);
    // Before spawned givers, readables, trigger areas and conversations: 67 and 38.
    expect(index.quests.filter((candidate) => candidate.starts.length > 0)).toHaveLength(111);
    const placed = (location: QuestLocation): boolean =>
      location._tag === "Point" ||
      location._tag === "SearchArea" ||
      (location._tag === "MobileTarget" && location.knownPositions.length > 0);
    expect(
      index.quests.filter((candidate) => candidate.starts.some((start) => placed(start.location))),
    ).toHaveLength(110);
    expect(index.quests.filter((candidate) => candidate.after !== undefined)).toHaveLength(41);
    // The phase blocks of the story's structure lead on only through the graphs they play.
    const titled = (title: string) =>
      index.quests.find(
        (candidate) => english.strings.get(Number(candidate.titleStringId)) === title,
      )!;
    expect(
      [
        "Pyres of Novigrad",
        "Brothers In Arms: Velen",
        "Bald Mountain",
        "Bloody Baron",
        "A Towerful of Mice",
      ].map((title) =>
        titled(title).after?.map((each) => english.strings.get(Number(each.titleStringId))),
      ),
    ).toEqual([
      ["Imperial Audience"],
      ["Ugly Baby"],
      ["Blood on the Battlefield"],
      ["The Nilfgaardian Connection"],
      ["An Invitation from Keira Metz"],
    ]);
    // A Towerful of Mice has a start clue too; it no longer hides the quest before it.
    expect(titled("A Towerful of Mice").starts).toHaveLength(1);
    expect(titled("High Stakes").after).toBeUndefined();

    // The roaster's community gives no phase for his marker's graph, so he stands where
    // the community's first phase puts him.
    const [roaster] = quest.starts;
    expect(roaster).toMatchObject({
      marker: "quest-available",
      graph: { depotPath: "dlc/dlc7/data/sq107_pigs.w2phase", index: 402 },
      location: { _tag: "Point", tag: "sq107_roaster", evidence: { join: "community-phase" } },
      phase: { name: "Default", rule: "community-default" },
    });
    near(
      roaster?.location._tag === "Point" ? roaster.location.position : undefined,
      1239.0701,
      101.5868,
      27.855,
    );
    const envoys = index.quests.find(
      (candidate) => candidate.id === "629E3452-444A67F6-70C1C197-BF6E22EF",
    )!;
    const board = envoys.starts.find(
      (start) =>
        start.marker === "notice-board" &&
        start.location._tag === "Point" &&
        start.location.tag === "poppystone_notice_board",
    );
    expect(board?.location._tag === "Point" && board.location.evidence).toMatchObject({
      join: "layer-entity",
      depotPath: "levels/novigrad/gameplay/villages/poppystone/noticeboard.w2l",
      index: 1,
    });
    near(
      board?.location._tag === "Point" ? board.location.position : undefined,
      929.9149,
      590.3373,
      29.7326,
    );
    game.close();
  });
});
