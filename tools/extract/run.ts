import { lstatSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { Array as Arr, Order, Record, Schema } from "effect";
import {
  AtlasEntry,
  BestiaryId,
  CoverageReport,
  type FeatureId,
  type FloorId,
  type Feature,
  type LootGiver,
  LootTableId,
  type MerchantId,
  type MerchantSource,
  RegionManifest,
  type MonsterSpawn,
  type RegionId,
  StringId,
  StringsFile,
  type WorldHub,
} from "../../src/data/schema.ts";
import { writeHashed } from "../hash.ts";
import { overlaps } from "../paths.ts";
import { buildRegionTiles } from "../tiles/stage.ts";
import {
  buildBestiary,
  entriesByTemplate,
  readBestiary,
  shipsCreature,
  writeBestiary,
} from "./bestiary.ts";
import { writeBestiaryArt } from "./bestiary-art.ts";
import { createMonsterJoin, readKillRules } from "./bestiary-rule.ts";
import { createCollectibleCollector, hiddenLayerGroups } from "./collectibles.ts";
import { type RegionContainers, buildContainers } from "./containers.ts";
import { scanMonsterTemplates } from "./monster-templates.ts";
import { ForeignOutput, GameNotFound, UnknownRegion, UnsafeOutput } from "./errors.ts";
import { buildFeatures, writeFeatures } from "./features.ts";
import { type Game, gamePaths, openGame } from "./game.ts";
import {
  GWENT_PLAYER,
  buildGwent,
  buildGwentPlayers,
  pairMerchants,
  groupPlayers,
  readGwentCatalogue,
  readGwentGames,
  readPlayerSources,
  withCardItems,
} from "./gwent.ts";
import {
  type RegionInteriors,
  buildInteriors,
  createInteriorCollector,
  interiorTextures,
} from "./interiors.ts";
import { type RegionHerbs, buildHerbs } from "./herbs.ts";
import { scanLayers } from "./layers.ts";
import { picturePass } from "./picture-pass.ts";
import { buildLegend, sharedDisplayNames } from "./legend.ts";
import { CONTAINER_LIKE, createLootPlacementCollector } from "./loot-placements.ts";
import { buildItemDetails, craftedItems } from "./item-details.ts";
import { buildItemCatalog, catalogItemsOf } from "./item-catalog.ts";
import { writeItemIcons } from "./item-icons.ts";
import { writeGwentPictures } from "./gwent-art.ts";
import { type ItemDraft, type LootIndex, buildLoot, readLootIndex, usedItemsOf } from "./loot.ts";
import { lootGivers } from "./loot-givers.ts";
import { readAccountRewards, readNewGamePlusSwaps, readStartingKnowledge } from "./script-lists.ts";
import {
  lootableEntry,
  scanTemplates,
  withTemplateTables,
  withoutUnplaced,
} from "./template-scan.ts";
import { mayBelongToQuest, readQuestItems } from "./quest-items.ts";
import { type QuestGiveScan, givesByTag, questGiversOf, readQuestGives } from "./quest-givers.ts";
import {
  joinQuestPlacements,
  questPlacedRow,
  withPlacedContainers,
  withPlacedTables,
} from "./quest-placed.ts";
import { readRewardItems } from "./quest-rewards.ts";
import { type StringTable, keyHash } from "./locales.ts";
import {
  ENGLISH_TABLE,
  SHIPPED_TABLES,
  discoverTables,
  localeStrings,
  readLocaleTable,
} from "./locale-tables.ts";
import { byKey, stableJson } from "./json.ts";
import { gameUiIds } from "./game-ui.ts";
import { catalogueFile, catalogueLeaves, readGameUiMap, readJson } from "../i18n/catalogue.ts";
import type { FitVerdict } from "./picture-fit.ts";
import type { RoomVerdict } from "./room-fit.ts";
import {
  type EncounterMerchant,
  buildMerchants,
  createMerchantCollector,
  readCommunityMerchants,
  readMerchantSources,
  reportMerchantTemplates,
} from "./merchants.ts";
import {
  type Placement,
  buildMonsters,
  entryRegions,
  createMonsterCollector,
  mapWorldDir,
} from "./monsters.ts";
import { baseOils, carriedItems } from "./monster-traits.ts";
import { buildPinSymbols } from "./pin-symbols.ts";
import { buildCompletion } from "./completion.ts";
import { buildSearch, type WrittenRegion } from "./search.ts";
import {
  buildQuests,
  createTagIndex,
  type QuestSources,
  readQuestSources,
  reportQuestsWithoutRegion,
  skipQuests,
} from "./quests.ts";
import { discoverRegions, readAreas } from "./regions.ts";
import { type CoverageCollector, createCoverage } from "./report.ts";
import { spawnTreesFor } from "./spawn-tree.ts";
import { type TextureCache, openTextureCache } from "./textures.ts";
import { buildUiElements } from "./ui-elements.ts";
import { buildWorldView } from "./world-view.ts";

/** What to extract: the installed game, the folder to write into, and the regions given detailed stages (all discovered regions when omitted). */
export interface ExtractOptions {
  readonly gameRoot: string;
  readonly out: string;
  readonly detailRegions?: ReadonlyArray<string>;
  // The Toussaint room fit, which places nothing in build 5.0.0.1145604 and costs about 54 s.
  readonly roomFit?: boolean;
}

// One line per picture a fit left as stored, by verdict (docs/data-sources.md, Interiors, Picture fit).
const PICTURE_REFUSALS: { readonly [V in FitVerdict]?: string } = {
  "small-gain":
    "small-gain: the best correction gains too little overlap with the trigger outlines",
  "no-roofs": "no-roofs: no floor of the picture has roofs to confirm the correction",
  "roofs-worse": "roofs-worse: the roofs agree less with the correction",
  "roofs-flat": "roofs-flat: the roofs agree no more with the correction",
  "building-refused": "building-refused: the roofs refused another picture of its building",
};
const ROOM_REFUSALS: { readonly [V in RoomVerdict]?: string } = {
  disagree: "disagree: the trigger fit and the furniture fit lie too far apart",
  "low-overlap": "low-overlap: a fit overlaps its reference too little",
  "small-gain": "small-gain: the trigger fit gains too little over the stored placement",
  "no-roofs": "no-roofs: no floor of the picture has roofs to confirm the fit",
  "roofs-worse": "roofs-worse: the roofs agree less with the fit",
  "roofs-flat": "roofs-flat: the roofs agree no more with the fit",
  "building-refused": "building-refused: its building would be left at two scales",
};

/** What every stage of one run shares. */
export interface ExtractContext {
  readonly game: Game;
  readonly textures: TextureCache;
  readonly english: StringTable;
  /** The absolute path of `<out>/data`. */
  readonly dataDir: string;
  readonly coverage: CoverageCollector;
  /**
   * `id` as a `StringId`, marked for the strings file, when the English table
   * has it; otherwise `undefined`, and the ID is reported as unresolved once.
   */
  useString(id: number): StringId | undefined;
  /** `useString` of the ID the English table's key index holds for `key`; `undefined`, unreported, when it has none. */
  useKey(key: string): StringId | undefined;
}

const DATA = "data";
const ATLAS_FILE = "atlas.json";
const NOT_IN_TABLE = "not in the English table";
const NO_LOCALE_TAG = "no locale tag for this table name";
const SHIPPED_NOT_FOUND = "a shipped table the game does not have";

/** The file in `<out>/data` that marks the output as written by the extractor, which a later run may then replace. */
export const EXPORT_MARKER = ".atlas-export";
// One fixed line: no date, path or build, so two runs write the same bytes.
const MARKER_TEXT = "This folder is written by the atlas extractor and replaced on every run.\n";

const decodeStringId = Schema.decodeSync(StringId);
const decodeBestiaryId = Schema.decodeSync(BestiaryId);
const encodeManifest = Schema.encodeSync(RegionManifest);
const encodeStrings = Schema.encodeSync(StringsFile);
const encodeCoverage = Schema.encodeSync(CoverageReport);
const encodeAtlas = Schema.encodeSync(AtlasEntry);

/**
 * True when `out` holds output the extractor did not write: an `atlas.json`,
 * or a `data` that is not an empty folder, while `data` has no marker.
 */
function isForeign(out: string): boolean {
  const dataDir = join(out, DATA);
  if (statSync(join(dataDir, EXPORT_MARKER), { throwIfNoEntry: false })?.isFile() === true) {
    return false;
  }
  const data = statSync(dataDir, { throwIfNoEntry: false });
  const dataUsed = data !== undefined && (!data.isDirectory() || readdirSync(dataDir).length > 0);
  return dataUsed || lstatSync(join(out, ATLAS_FILE), { throwIfNoEntry: false }) !== undefined;
}

/**
 * Extracts the atlas from the game at `gameRoot` into `out`: one features file
 * and one manifest per region under `<out>/data/regions/<id>`, with the tiles,
 * the interiors, the floor pictures and the quests of each region in
 * `detailRegions` (every region of the game when omitted); the pin type legend;
 * the pin symbols, the interface elements and the world view; the English
 * strings referenced by the manifests and the legend; the coverage report; and
 * `<out>/atlas.json` last. The game and the texture cache are closed whether
 * the run succeeds or not.
 *
 * Nothing is deleted or written until the game, its texture cache and its
 * English table are open, its regions are found and every name in
 * `detailRegions` is one of them; a run that fails before that leaves the
 * previous output as it was. Then `<out>/atlas.json` and `<out>/data` are
 * deleted and `<out>/data/.atlas-export` is written first, so a run that stops
 * later leaves no `atlas.json`. Nothing else in `out` is touched.
 *
 * Rejects, in this order and before anything is opened: with `UnsafeOutput`
 * when `out` is the game root or inside it, or the game root is `<out>/data`
 * or inside it, as written or where links and junctions lead; with
 * `GameNotFound` when the game root has no bundles folder; with
 * `ForeignOutput` when `out` holds an `atlas.json` or a non-empty `data`
 * without the marker. Then with what the readers throw, and with
 * `UnknownRegion` for the first name in `detailRegions` that is not a region
 * of this game.
 */
export async function runExtract(options: ExtractOptions): Promise<AtlasEntry> {
  const gameRoot = resolve(options.gameRoot);
  const out = resolve(options.out);
  if (overlaps(gameRoot, out, join(out, DATA))) {
    throw new UnsafeOutput({ out, gameRoot });
  }
  if (statSync(gamePaths(gameRoot).bundles, { throwIfNoEntry: false })?.isDirectory() !== true) {
    throw new GameNotFound({ gameRoot });
  }
  if (isForeign(out)) {
    throw new ForeignOutput({ out });
  }

  const game = openGame(gameRoot);
  try {
    const textures = openTextureCache(game.textureCache);
    try {
      return await extractOpened(
        game,
        textures,
        out,
        options.detailRegions,
        options.roomFit ?? false,
      );
    } finally {
      textures.close();
    }
  } finally {
    game.close();
  }
}

/**
 * The loot stage with the items it lists, and the item catalogue: their icons, the tooltips and
 * the quests of quest items, with the `quest-items` coverage row. Texts only the catalogue's
 * items need are marked through `itemContext`.
 */
async function buildItems(
  context: ExtractContext,
  itemContext: ExtractContext,
  allLoot: LootIndex,
  usedTables: ReadonlySet<string>,
  containerTables: ReadonlySet<string>,
  journals: QuestSources["journals"],
  gives: QuestGiveScan,
  placedGivers: ReadonlyMap<string, LootGiver>,
  bestiary: ReadonlyMap<string, ReadonlyArray<BestiaryId>>,
): Promise<{ readonly file: string; readonly catalog: string }> {
  const { index: loot, dropped } = withoutUnplaced(allLoot, usedTables);
  const ngPlus = readNewGamePlusSwaps(context.game);
  const shown = usedItemsOf(loot, usedTables, ngPlus);
  const mapped = usedItemsOf(
    loot,
    new Set([...usedTables].filter((name) => loot.tables.get(name)?.placed !== true)),
    ngPlus,
  );
  const catalog = catalogItemsOf(context, loot, shown);
  const drafts = (names: Iterable<string>): ReadonlyArray<ItemDraft> =>
    [...names].flatMap((name) => loot.items.get(name) ?? []);
  const icons = await writeItemIcons(
    context,
    drafts(new Set([...catalog.items, ...craftedItems(loot, catalog.items)])),
  );
  const details = buildItemDetails(context, loot, catalog.items, icons, (name) =>
    shown.has(name) ? context : itemContext,
  );
  const questItems = drafts(catalog.items).filter(mayBelongToQuest);
  const rewardItems = readRewardItems(context.game);
  const quests = readQuestItems(context.game, questItems, journals, rewardItems);
  const givers = questGiversOf(gives, catalog.items);
  context.coverage.source({
    family: "quest-givers",
    found: givers.found,
    emitted: givers.named,
    skipped: [
      { reason: "a debug, test, QA or demo file", count: givers.debug },
      // Only those under the quest folders count, as a quest the atlas cannot name.
      ...[...givers.unnamedByFolder].toSorted(byKey).map(([folder, count]) => ({
        reason: `no quest the atlas knows plays the file, in ${folder}/`,
        count,
      })),
    ],
  });
  context.coverage.source({
    family: "quest-giver-scenes",
    found: givers.scenes,
    emitted: givers.scenes - givers.unreadScenes.length,
    skipped: [
      { reason: "events laid out as the reader does not know", count: givers.unreadScenes.length },
    ],
  });
  for (const scene of givers.unreadScenes) {
    context.coverage.unresolved({
      kind: "quest-giver-scene",
      reference: scene,
      reason: "events laid out as the reader does not know",
    });
  }
  const shownQuestItems = questItems.filter((item) => shown.has(item.name));
  const shownWithQuest = shownQuestItems.filter((item) => quests.quests.has(item.name)).length;
  context.coverage.source({
    family: "quest-items",
    found: shownQuestItems.length,
    emitted: shownWithQuest,
    skipped: [
      {
        reason: "no one quest checks, takes or is coded in the item",
        count: shownQuestItems.length - shownWithQuest,
      },
    ],
  });
  const titles = new Map(journals.map((journal) => [journal.guid, journal.titleStringId]));
  const templates = loot.templates;
  const { file } = buildLoot(context, loot, usedTables, {
    icons,
    details,
    quests: quests.quests,
    titles,
    // A quest-placed table is in a container yet given by its quest.
    givers: new Map([
      ...lootGivers(context, loot, containerTables, journals, {
        votes: templates?.votes ?? new Map(),
        people: templates?.people ?? new Map(),
        herbs: usedTables,
        bestiary,
      }),
      ...placedGivers,
    ]),
    ngPlus,
  });
  reportTemplates(context, loot, templates, dropped);
  return {
    file,
    catalog: buildItemCatalog(
      context,
      itemContext,
      loot,
      {
        items: catalog.items,
        shown,
        icons,
        browse: details.browse,
        quests: quests.quests,
        rewards: quests.rewards,
        titles,
        known: readStartingKnowledge(context.game),
        account: readAccountRewards(context.game),
        unlootable: templates?.unlootable ?? new Set(),
        givers,
        placedOnly: new Set([...shown].filter((name) => !mapped.has(name))),
      },
      catalog.skipped,
    ),
  };
}

/** The `templates` coverage row: what the template pass read and what it made tables of. */
function reportTemplates(
  context: ExtractContext,
  loot: LootIndex,
  templates: LootIndex["templates"],
  dropped: number,
): void {
  if (templates === undefined) return;
  const { counts } = templates;
  const creatureTables = [...loot.tables.keys()].filter((name) => name.startsWith("_monster__"));
  context.coverage.source({
    family: "templates",
    found: counts.templates,
    emitted: counts.fixed - dropped + counts.people,
    skipped: [
      { reason: "a container template no layer places", count: dropped },
      { reason: "an actor with lootable items but no named displayName", count: counts.nameless },
      { reason: "inventory entries that name no one item", count: counts.unread },
    ],
  });
  context.coverage.source({
    family: "creature-names",
    found: creatureTables.length,
    emitted: creatureTables.filter((name) => templates.votes.has(name)).length,
    skipped: [
      {
        reason: "no template names the table: a readable form of its ID",
        count: creatureTables.filter((name) => !templates.votes.has(name)).length,
      },
    ],
  });
}

/** `runExtract` from the English table on, with the game and the texture cache open. */
async function extractOpened(
  game: Game,
  textures: TextureCache,
  out: string,
  detailRegions: ReadonlyArray<string> | undefined,
  roomFit: boolean,
): Promise<AtlasEntry> {
  const tables = discoverTables(game.root);
  const englishFiles = tables.tables.find((found) => found.table === ENGLISH_TABLE)?.files ?? [];
  const english = readLocaleTable(englishFiles, game.stringTable(ENGLISH_TABLE));
  const coverage = createCoverage();
  const dataDir = join(out, DATA);
  const marked = new Map<StringId, string>();
  // The texts the item catalogue marks; those the strings file also holds are left out at the end.
  const itemMarked = new Map<StringId, string>();
  const missing = new Set<number>();
  const itemMissing = new Set<number>();
  // An ID absent from the table is one unresolved line, even when both markers ask for it.
  const reported = new Set<number>();
  const marker =
    (into: Map<StringId, string>, absent: Set<number>) =>
    (id: number): StringId | undefined => {
      const text = english.strings.get(id);
      if (text !== undefined) {
        const stringId = decodeStringId(String(id));
        into.set(stringId, text);
        return stringId;
      }
      absent.add(id);
      if (!reported.has(id)) {
        reported.add(id);
        coverage.unresolved({ kind: "string", reference: String(id), reason: NOT_IN_TABLE });
      }
      return undefined;
    };
  // The bestiary's descriptions, which ship only in the locale's bestiary strings file.
  const bestiaryMarked = new Map<StringId, string>();
  const markString = marker(marked, missing);
  const markItemString = marker(itemMarked, itemMissing);
  const context: ExtractContext = {
    game,
    textures,
    english,
    dataDir,
    coverage,
    useString: markString,
    useKey: (key) => {
      const id = english.keys.get(keyHash(key));
      return id === undefined ? undefined : markString(id);
    },
  };
  const itemContext: ExtractContext = {
    ...context,
    useString: markItemString,
    useKey: (key) => {
      const id = english.keys.get(keyHash(key));
      return id === undefined ? undefined : markItemString(id);
    },
  };

  const regions = discoverRegions(game);
  const known: ReadonlyArray<string> = regions.map((region) => region.id);
  const detail = detailRegions ?? known;
  const unknown = detail.find((name) => !known.includes(name));
  if (unknown !== undefined) {
    throw new UnknownRegion({ region: unknown, known });
  }
  const questSources = readQuestSources(game, regions);
  const hiddenGroups = hiddenLayerGroups(game);
  const merchantSources = readMerchantSources(game);
  // The bestiary's entries and the templates the kill rule joins to them (docs/data-sources.md,
  // Bestiary); before the layer scan, whose monster collector joins as it reads.
  const bestiarySources = readBestiary(game);
  const shippedCreatures = bestiarySources.creatures.filter((creature) =>
    shipsCreature(creature, english.strings),
  );
  const shippedEntries = new Set(shippedCreatures.map(({ guid }) => guid));
  // A game without bestiary journals (a stage test's) has no kill rule to read.
  const hasBestiary = bestiarySources.creatures.length > 0;
  const killRules = hasBestiary ? readKillRules(game) : { rules: [], aliases: new Map() };
  const joinMonster = hasBestiary
    ? createMonsterJoin(
        game,
        killRules,
        bestiarySources.byJournal,
        entriesByTemplate(bestiarySources),
        (entry) => shippedEntries.has(entry),
      )
    : () => undefined;
  const monsterTemplates = scanMonsterTemplates(game, joinMonster);
  const bestiaryByTable = new Map(
    [...monsterTemplates.droppers].flatMap(([table, entries]) => {
      const kept = [...entries].toSorted(Order.String);
      return kept.length === 0 ? [] : [[table, kept.map((entry) => decodeBestiaryId(entry))]];
    }),
  );
  const monsterTrees = spawnTreesFor(game, (template) => joinMonster(template) !== undefined);
  const monsterCommunities = readCommunityMerchants(
    game,
    (template) => joinMonster(template) !== undefined,
  );
  const areas = readAreas(game);
  const gwentCatalogue = readGwentCatalogue(game);
  const gwentScan = readGwentGames(
    game,
    gwentCatalogue,
    new Set(questSources.journals.map((journal) => journal.guid)),
  );
  const gwentPlayers = groupPlayers(gwentScan.games);
  // Card items some loot tables name that only a card definition defines, then the tables of the
  // templates' own inventories (docs/data-sources.md, Fixed inventories).
  const definedLoot = withCardItems(readLootIndex(game), gwentCatalogue).index;
  const scannedLoot = withTemplateTables(
    definedLoot,
    scanTemplates(game, definedLoot, (id) => english.strings.has(id)),
  );
  const gwentSources = readPlayerSources(game, gwentPlayers);
  // Read before the layers, whose scan looks for the tags quests put items on.
  const gives = readQuestGives(
    game,
    new Set(scannedLoot.items.keys()),
    questSources.journals,
    readRewardItems(game),
    questSources.playing,
  );
  const placedTags = givesByTag(gives);
  // One pass over each detailed region's layers feeds the picture pass and the region stage.
  const scans = new Map(
    regions.map((region) => {
      const scan = {
        interiors: createInteriorCollector(game),
        places: createTagIndex(),
        collectibles: createCollectibleCollector(game, hiddenGroups),
        merchants: createMerchantCollector(game, merchantSources, hiddenGroups),
        givers: createMerchantCollector(game, questSources.givers, hiddenGroups),
        placements: createLootPlacementCollector(
          game,
          hiddenGroups,
          lootableEntry(scannedLoot),
          new Set(placedTags.keys()),
        ),
        players: createMerchantCollector(game, gwentSources, hiddenGroups),
        monsters: createMonsterCollector(
          game,
          joinMonster,
          monsterTrees,
          hiddenGroups,
          mapWorldDir(areas, region),
          monsterCommunities,
        ),
      };
      if (detail.includes(region.id)) {
        scanLayers(game, region.worldDirs, [
          scan.interiors.visitor,
          scan.places.visitor,
          scan.collectibles.visitor,
          scan.merchants.visitor,
          scan.placements.visitor,
          scan.players.visitor,
          scan.givers.visitor,
          scan.monsters.visitor,
        ]);
      }
      return [region.id, scan] as const;
    }),
  );
  const questPlacements = joinQuestPlacements(
    game,
    scannedLoot,
    placedTags,
    new Map([...scans].map(([id, scan]) => [id, scan.placements.tagged])),
  );
  const loot = withPlacedTables(scannedLoot, questPlacements);
  // Before the regions: a picture is fitted over its floors in every region.
  const pictures = picturePass(
    game,
    context.textures,
    regions,
    detail,
    new Map([...scans].map(([id, scan]) => [id, scan.interiors.sources()])),
    roomFit,
  );
  const verdicts = [...pictures.verdicts.values()];
  const verdictCount = (verdict: string) => verdicts.filter((each) => each === verdict).length;
  // Corrected pictures are those fitted or given their building's scale; found = emitted + skipped.
  const corrected = verdictCount("fitted") + verdictCount("building-scale");
  if (corrected !== pictures.fixes.size) {
    throw new Error(`${pictures.fixes.size} picture fixes for ${corrected} corrected verdicts`);
  }
  if (verdicts.length > 0) {
    context.coverage.source({
      family: "interior-picture-fits",
      found: verdicts.length,
      emitted: corrected,
      skipped: [
        "fits",
        "small-gain",
        "no-roofs",
        "roofs-worse",
        "roofs-flat",
        "building-refused",
      ].map((reason) => ({
        reason,
        count: verdictCount(reason),
      })),
    });
  }

  for (const [name, verdict] of [...pictures.verdicts].toSorted(byKey)) {
    const reason = PICTURE_REFUSALS[verdict];
    if (reason !== undefined) {
      coverage.unresolved({ kind: "interior-picture-fit", reference: name, reason });
    }
  }

  const leftOut = [...pictures.skipFloors.values()].reduce((sum, floors) => sum + floors.size, 0);
  if (pictures.twinned > 0) {
    context.coverage.source({
      family: "interior-variant-twins",
      found: pictures.twinned,
      emitted: pictures.twinned - leftOut,
      skipped: [{ reason: "another-variant-draws-the-room", count: leftOut }],
    });
  }

  const rooms = [...pictures.roomVerdicts.values()];
  if (rooms.length > 0) {
    context.coverage.source({
      family: "interior-room-fits",
      found: rooms.length,
      emitted: rooms.filter((verdict) => verdict === "fitted").length,
      skipped: [
        "fits",
        "disagree",
        "low-overlap",
        "small-gain",
        "no-roofs",
        "roofs-worse",
        "roofs-flat",
        "building-refused",
      ].map((reason) => ({
        reason,
        count: rooms.filter((verdict) => verdict === reason).length,
      })),
    });
  }
  for (const [name, verdict] of [...pictures.roomVerdicts].toSorted(byKey)) {
    const reason = ROOM_REFUSALS[verdict];
    if (reason !== undefined) {
      coverage.unresolved({ kind: "interior-room-fit", reference: name, reason });
    }
  }
  if (pictures.furnitureCollisions > 0) {
    context.coverage.unresolved({
      kind: "interior-furniture-guid",
      reference: "templates",
      reason: `${pictures.furnitureCollisions} area GUIDs are defined by two templates with different furniture; the first by depot path is used`,
    });
  }

  // Nothing has been deleted or written up to here.
  rmSync(join(out, ATLAS_FILE), { force: true });
  rmSync(dataDir, { recursive: true, force: true });
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(join(dataDir, EXPORT_MARKER), MARKER_TEXT);

  const areasEmitted = areas.filter((area) => area.worldFound).length;
  coverage.source({
    family: "areas",
    found: areas.length,
    emitted: areasEmitted,
    skipped: [{ reason: "world file not in the build", count: areas.length - areasEmitted }],
  });

  const merchantEncounters: Array<EncounterMerchant> = [];
  const merchantTemplates = new Set<string>();
  const unplacedMerchants: Array<MerchantSource> = [];
  const gwentPins = new Map<FeatureId, string>();
  const gwentMerchants = new Map<FeatureId, ReadonlyArray<MerchantId>>();
  const stockTables = new Map<string, Set<MerchantId>>();
  const containerTables = new Set<string>();
  // The tables a shipped container, herb or merchant draws from; only their items' names ship.
  const usedTables = new Set<string>();
  const pinTypes = new Set<string>();
  const floorPictures = new Set<string>();
  const entries: Array<AtlasEntry["regions"][number]> = [];
  const written: Array<WrittenRegion> = [];
  const totals = new Map<RegionId, NonNullable<WorldHub["totals"]>>();
  // Each region's spawns, for the bestiary's per-region counts.
  const regionSpawns: Array<{
    readonly region: RegionId;
    readonly spawns: ReadonlyArray<MonsterSpawn>;
  }> = [];
  // The templates every region's spawns place, and the carried items a body gives
  // (docs/data-sources.md, Monster traits).
  const monsterPlacements: Array<Placement> = [];
  const carried = carriedItems(loot);
  const decodeTable = Schema.decodeSync(LootTableId);
  // A spawn's own tables, kept as the bestiary keeps an entry's: only those the loot file holds.
  const spawnDrops = (template: string) => {
    const own = monsterTemplates.loot.get(template);
    if (own === undefined) return undefined;
    const shipped = (tables: ReadonlySet<string>) =>
      [...tables].filter((table) => loot.tables.has(table)).map((table) => decodeTable(table));
    return { tables: shipped(own.tables), certain: new Set(shipped(own.certain)) };
  };
  for (const region of regions) {
    const regionDir = join(dataDir, "regions", region.id);
    const detailed = detail.includes(region.id);

    const scan = scans.get(region.id)!;
    const { places, collectibles, placements } = scan;
    const merchantCollector = scan.merchants;
    const giverCollector = scan.givers;
    const playerCollector = scan.players;
    if (detailed) collectibles.report(coverage, region.id);
    const { features } = buildFeatures(context, region, collectibles.features());
    for (const feature of features) {
      pinTypes.add(feature.pinType);
    }
    const tiles = await buildRegionTiles(context, region, regionDir, features, detailed);
    let interiors: RegionInteriors | undefined;
    let quests: string | undefined;
    let questCount: number | undefined;
    let merchants: string | undefined;
    let herbs: RegionHerbs | undefined;
    let containers: RegionContainers | undefined;
    let monsters: string | undefined;
    let players: ReadonlyArray<Feature> = [];
    const regionContainers = withPlacedContainers(
      placements.containers(),
      placements.tagged,
      questPlacements,
    );
    if (detailed) {
      interiors = await buildInteriors(
        context,
        region,
        regionDir,
        scan.interiors.sources(),
        features,
        pictures.fixes,
        pictures.skipFloors.get(region.id),
        pictures.roomFixes.get(region.id),
      );
      for (const name of interiors?.textures ?? []) {
        floorPictures.add(name);
      }
      const builtQuests = buildQuests(
        context,
        region,
        regionDir,
        {
          sources: questSources,
          places,
          features,
          floorAt: interiors?.floorAt,
          givers: { layerPoints: giverCollector.actionPoints(), hidden: hiddenGroups },
          containers: { placements: regionContainers.containers, loot },
        },
        tiles.bounds,
      );
      quests = builtQuests.file;
      questCount = builtQuests.quests;
      const regionMerchants = buildMerchants(context, region, regionDir, {
        sources: merchantSources,
        encounters: merchantCollector.merchants(),
        layerPoints: merchantCollector.actionPoints(),
        places,
        interiors,
        hidden: hiddenGroups,
      });
      merchants = regionMerchants.file;
      unplacedMerchants.push(...regionMerchants.unplaced);
      merchantEncounters.push(...merchantCollector.merchants());
      for (const merchant of regionMerchants.merchants) {
        merchantTemplates.add(merchant.template);
        for (const table of merchant.stock) {
          usedTables.add(table);
          stockTables.set(table, (stockTables.get(table) ?? new Set()).add(merchant.id));
        }
      }
      const regionPlayers = buildGwentPlayers(context, region, {
        sources: gwentSources,
        encounters: playerCollector.merchants(),
        layerPoints: playerCollector.actionPoints(),
        places,
        interiors,
        hidden: hiddenGroups,
      });
      players = regionPlayers.features;
      for (const [feature, template] of regionPlayers.templates) gwentPins.set(feature, template);
      const paired = pairMerchants(players, regionPlayers.templates, regionMerchants.merchants);
      for (const [feature, ids] of paired) gwentMerchants.set(feature, ids);
      if (players.length > 0) pinTypes.add(GWENT_PLAYER);
      herbs = buildHerbs(
        context,
        region,
        regionDir,
        placements.herbs(),
        placements.tally.herbNoPosition,
        interiors,
        loot,
      );
      containers = buildContainers(
        context,
        region,
        regionDir,
        regionContainers.containers,
        {
          ...placements.tally,
          // An entity a quest fills was counted as one without loot.
          noLootParam:
            placements.tally.noLootParam -
            regionContainers.added.filter((each) => CONTAINER_LIKE.test(each.className)).length,
        },
        features,
        interiors,
        loot,
        placements.layerHashes,
      );
      for (const table of [...herbs.tables, ...containers.tables]) usedTables.add(table);
      for (const table of containers.tables) containerTables.add(table);
      const built = buildMonsters(context, region.id, regionDir, {
        collector: scan.monsters,
        features,
        join: joinMonster,
        floorAt: interiors?.floorAt,
        communities: monsterCommunities,
        places,
        hidden: hiddenGroups,
        worldDirs: region.worldDirs,
        carried,
        drops: spawnDrops,
      });
      monsters = built.file;
      regionSpawns.push({ region: region.id, spawns: built.spawns });
      monsterPlacements.push(...built.placements);
    } else {
      skipQuests(context, region, questSources);
    }
    const pinFloors = interiors?.pinFloors ?? new Map<FeatureId, FloorId>();
    const file = writeFeatures(
      region,
      regionDir,
      [
        ...features.map((feature) => {
          const floorId = pinFloors.get(feature.id);
          return floorId === undefined ? feature : { ...feature, floorId };
        }),
        ...players.map((player) => {
          const pairedMerchants = gwentMerchants.get(player.id);
          return pairedMerchants === undefined ? player : { ...player, pairedMerchants };
        }),
      ].toSorted(Order.mapInput(Order.String, (feature: Feature) => feature.id)),
    );
    totals.set(region.id, {
      places: features.length + players.length,
      ...(questCount === undefined ? {} : { quests: questCount }),
    });
    const manifest: RegionManifest = {
      id: region.id,
      gameWorld: region.gameWorld,
      bounds: tiles.bounds,
      layers: tiles.layers,
      controlPoints: tiles.controlPoints,
      files: {
        features: file,
        ...(interiors === undefined ? {} : { interiors: interiors.file }),
        ...(quests === undefined ? {} : { quests }),
        ...(merchants === undefined ? {} : { merchants }),
        ...(herbs === undefined ? {} : { herbs: herbs.file }),
        ...(containers === undefined
          ? {}
          : {
              containers: containers.file,
              featuredContainers: containers.featured,
              containerFloors: containers.floors,
            }),
        ...(monsters === undefined ? {} : { monsters }),
      },
      ...(herbs?.hasHerbs === true ? { hasHerbs: true as const } : {}),
    };
    const manifestFile = writeHashed(
      regionDir,
      "manifest",
      "json",
      stableJson(encodeManifest(manifest)),
    );
    written.push({ id: region.id, dir: regionDir, files: manifest.files });
    entries.push({
      id: region.id,
      manifest: `${DATA}/regions/${region.id}/${manifestFile}`,
      nameStringIds: region.nameKeys.flatMap((key) => {
        const id = context.useKey(key);
        return id === undefined ? [] : [id];
      }),
      worlds: region.worlds,
      // buildHerbs always writes tags.
      ...(herbs === undefined ? {} : { herbTags: true as const }),
    });
  }
  reportQuestsWithoutRegion(context, questSources);
  reportMerchantTemplates(
    context,
    merchantSources,
    merchantEncounters,
    merchantTemplates,
    known.every((id) => detail.includes(id)),
    unplacedMerchants,
  );
  if (detail.length > 0) {
    const interiorPictures = interiorTextures(textures).size;
    coverage.source({
      family: "interior-textures",
      found: interiorPictures,
      emitted: floorPictures.size,
      skipped: [
        {
          reason: "not-used-by-an-extracted-region",
          count: interiorPictures - floorPictures.size,
        },
      ],
    });
  }
  coverage.source({ family: "pin-types", found: pinTypes.size, emitted: pinTypes.size });
  const shared = sharedDisplayNames(
    [...merchantSources.templates.values(), ...gwentSources.templates.values()],
    (id) => english.strings.get(id),
  );
  const legend = buildLegend(
    context,
    [...pinTypes],
    [...marked.keys()].filter((id) => shared.has(Number(id))),
  );
  const pinSymbols = await buildPinSymbols(context, [...pinTypes]);
  const uiElements = await buildUiElements(context);
  const gwentPictures =
    gwentCatalogue.cards.size === 0 ? undefined : await writeGwentPictures(context, gwentCatalogue);
  const questTitles = new Map(
    questSources.journals.map((journal) => [journal.guid, journal.titleStringId]),
  );
  const gwentFile =
    gwentCatalogue.cards.size === 0
      ? undefined
      : buildGwent(
          context,
          gwentCatalogue,
          gwentScan,
          gwentPlayers,
          loot,
          {
            pins: gwentPins,
            merchants: gwentMerchants,
            stock: stockTables,
            containers: containerTables,
            complete: known.every((id) => detail.includes(id)),
          },
          { templates: gwentSources.templates, quests: questTitles },
          gwentPictures,
        );
  context.coverage.source(questPlacedRow(placedTags, questPlacements, containerTables));
  const lootFile =
    loot.tables.size === 0
      ? undefined
      : await buildItems(
          context,
          itemContext,
          loot,
          usedTables,
          containerTables,
          questSources.journals,
          gives,
          questPlacements.givers,
          bestiaryByTable,
        );
  const bestiaryArt = await writeBestiaryArt(context, shippedCreatures);
  const markDescription = marker(bestiaryMarked, new Set());
  const bestiary = writeBestiary(
    dataDir,
    buildBestiary(
      context,
      {
        sources: bestiarySources,
        english: english.strings,
        rules: killRules,
        templates: monsterTemplates,
        art: bestiaryArt,
        tables: lootFile === undefined ? new Set() : new Set(loot.tables.keys()),
        items: new Set(loot.items.keys()),
        regions: entryRegions(regionSpawns),
        placements: monsterPlacements,
        carried,
        oil: baseOils(loot),
      },
      // A blank paragraph counts as missing; buildBestiary lists it.
      (id) => ((english.strings.get(id) ?? "").trim() === "" ? undefined : markDescription(id)),
    ),
  );
  const worldView = await buildWorldView(context, areas, regions, totals);
  const search = buildSearch(context, written, lootFile?.file, gwentFile, bestiary);
  const completion = buildCompletion(context, written);

  // The game's own interface texts the app lays over a catalogue (locales plan, D8).
  const gameUiMap = readGameUiMap();
  const gameUi = gameUiIds(
    english.strings,
    new Map(catalogueLeaves(readJson(catalogueFile(ENGLISH_TABLE)))),
    gameUiMap,
  );
  for (const [, id] of gameUi.shipped) markString(id);
  for (const { key, id, reason } of gameUi.drift) {
    coverage.unresolved({ kind: "game-ui", reference: `${key} ${id}`, reason });
  }
  coverage.source({
    family: "game-ui",
    found: Object.keys(gameUiMap).length,
    emitted: gameUi.shipped.length,
    skipped: Object.entries(Arr.groupBy(gameUi.drift, ({ reason }) => reason)).map(
      ([reason, rows]) => ({ reason, count: rows.length }),
    ),
  });

  const englishItems = new Map([...itemMarked].filter(([id]) => !marked.has(id)));
  const stringsDir = join(dataDir, "strings");
  const writtenLocales = new Map<string, AtlasEntry["locales"][number]>();
  for (const found of tables.tables) {
    const table = found.table === ENGLISH_TABLE ? english : readLocaleTable(found.files, "");
    const main = localeStrings(marked, table);
    const items = localeStrings(englishItems, table);
    const descriptions = localeStrings(bestiaryMarked, table);
    const shipped = SHIPPED_TABLES.includes(found.table);
    coverage.locale({
      table: found.table,
      tag: found.tag,
      files: found.files.map((file) => relative(game.root, file).split(sep).join("/")),
      shipped,
      fallbacks: {
        strings: main.fallbacks,
        itemStrings: lootFile === undefined ? 0 : items.fallbacks,
      },
    });
    if (!shipped) continue;
    const locale = found.tag;
    const stringsFile = writeHashed(
      stringsDir,
      locale,
      "json",
      stableJson(
        encodeStrings({
          locale,
          strings: Record.fromEntries(main.strings),
          // A key whose ID falls back to English here keeps the catalogue's drafted line.
          gameUi: Object.fromEntries(
            gameUi.shipped.flatMap(([key, id]) =>
              found.table === ENGLISH_TABLE || (table.strings.get(id) ?? "") !== ""
                ? [[key, decodeStringId(String(id))]]
                : [],
            ),
          ),
        }),
      ),
    );
    const itemStringsFile =
      lootFile === undefined
        ? undefined
        : writeHashed(
            stringsDir,
            `items-${locale}`,
            "json",
            stableJson(encodeStrings({ locale, strings: Record.fromEntries(items.strings) })),
          );
    const bestiaryStringsFile = writeHashed(
      stringsDir,
      `bestiary-${locale}`,
      "json",
      stableJson(encodeStrings({ locale, strings: Record.fromEntries(descriptions.strings) })),
    );
    writtenLocales.set(found.table, {
      tag: locale,
      table: found.table,
      strings: `${DATA}/strings/${stringsFile}`,
      ...(itemStringsFile === undefined
        ? {}
        : { itemStrings: `${DATA}/strings/${itemStringsFile}` }),
      bestiaryStrings: `${DATA}/strings/${bestiaryStringsFile}`,
    });
  }
  for (const file of tables.unknown) {
    coverage.unresolved({ kind: "text-table", reference: file, reason: NO_LOCALE_TAG });
  }
  const locales = SHIPPED_TABLES.flatMap((table) => {
    const written = writtenLocales.get(table);
    if (written === undefined) {
      coverage.unresolved({ kind: "text-table", reference: table, reason: SHIPPED_NOT_FOUND });
      return [];
    }
    return [written];
  });
  coverage.source({
    family: "item-strings",
    found: itemMarked.size + itemMissing.size,
    emitted: englishItems.size,
    skipped: [
      { reason: "in the strings file", count: itemMarked.size - englishItems.size },
      { reason: NOT_IN_TABLE, count: itemMissing.size },
    ],
  });
  coverage.source({
    family: "strings",
    found: marked.size + missing.size,
    emitted: marked.size,
    skipped: [{ reason: NOT_IN_TABLE, count: missing.size }],
  });

  const coverageFile = writeHashed(
    dataDir,
    "coverage",
    "json",
    stableJson(encodeCoverage(coverage.build(game.build))),
  );

  const atlas: AtlasEntry = {
    schemaVersion: 1,
    gameBuild: game.build,
    regions: entries,
    locales,
    coverage: `${DATA}/${coverageFile}`,
    legend: `${DATA}/${legend}`,
    ...(pinSymbols === undefined ? {} : { pinSymbols: `${DATA}/${pinSymbols}` }),
    ...(uiElements === undefined ? {} : { uiElements: `${DATA}/${uiElements}` }),
    ...(lootFile === undefined
      ? {}
      : { loot: `${DATA}/${lootFile.file}`, itemCatalog: lootFile.catalog }),
    ...(worldView === undefined ? {} : { worldView: `${DATA}/${worldView}` }),
    ...(gwentFile === undefined ? {} : { gwent: `${DATA}/${gwentFile}` }),
    search: `${DATA}/${search}`,
    completion: `${DATA}/${completion.totals}`,
    completionKeys: `${DATA}/${completion.keys}`,
    bestiary: `${DATA}/${bestiary}`,
  };
  writeFileSync(join(out, ATLAS_FILE), stableJson(encodeAtlas(atlas)));
  return atlas;
}
