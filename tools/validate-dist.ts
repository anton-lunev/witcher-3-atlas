import { lstatSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, posix, relative, sep } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { Predicate, Schema } from "effect";
import sharp from "sharp";
import { completionKeys, completionTags, type GroupKeys } from "../src/data/completion.ts";
import { SceneManifest } from "../src/data/scene-schema.ts";
import {
  AtlasEntry,
  BestiaryFile,
  CompletionFile,
  CompletionKeysFile,
  ContainersFile,
  FeaturesFile,
  FloorContainers,
  GwentFile,
  HerbsFile,
  InteriorIndex,
  ItemCatalogFile,
  ItemDetailsFile,
  LegendFile,
  LootFile,
  MerchantsFile,
  MonstersFile,
  PinSymbolsFile,
  QuestIndex,
  RegionManifest,
  SearchFile,
  StringsFile,
  UiElementsFile,
  WorldViewFile,
} from "../src/data/schema.ts";
import { locales } from "../src/i18n/settings.ts";
import type { AvailableLayer } from "../src/map/region.ts";
import { isListedTile, tilePath } from "../src/map/tile-path.ts";
import { escapeHtml, PLACEHOLDER_ORIGIN, siteOrigin } from "../src/seo/page-html.ts";
import { siteUrl } from "../src/seo/shards.ts";
import { FramesFile, SiteFile } from "../src/seo/worker.ts";
import { checkBundle, precache } from "./initial-assets.ts";
import { manifestPath, manifests, panel } from "./install-assets.ts";
import { serviceWorker } from "./service-worker.ts";
import { contentHash } from "./hash.ts";
import { pageFile, type PageOptions, routePages } from "./route-pages.ts";
import { checkPublished, checkWorkerRoutes } from "./validate-seo.ts";
import { readJson } from "./read-json.ts";
import { BEACON_SRC, beaconTag, TOKEN_VARIABLE, webAnalyticsToken } from "./web-analytics.ts";

export interface DistLimits {
  readonly maxFiles: number;
  readonly maxFileBytes: number;
}

export const HOSTING_LIMITS: DistLimits = { maxFiles: 20000, maxFileBytes: 26214400 };

const GAME_FILE_EXTENSIONS = new Set([
  ".bundle",
  ".cache",
  ".store",
  ".w3strings",
  ".sav",
  ".redswf",
  ".journal",
  ".ws",
  ".exe",
  ".dll",
]);

const decodeAtlas = Schema.decodeUnknownSync(AtlasEntry);
const decodeRegion = Schema.decodeUnknownSync(RegionManifest);
const decodeScene = Schema.decodeUnknownSync(SceneManifest);
const decodeInteriors = Schema.decodeUnknownSync(InteriorIndex);
const decodeFeatures = Schema.decodeUnknownSync(FeaturesFile);
const decodeQuests = Schema.decodeUnknownSync(QuestIndex);
const decodeMerchants = Schema.decodeUnknownSync(MerchantsFile);
const decodeBestiary = Schema.decodeUnknownSync(BestiaryFile);
const decodeMonsters = Schema.decodeUnknownSync(MonstersFile);
const decodeStrings = Schema.decodeUnknownSync(StringsFile);
const decodeLegend = Schema.decodeUnknownSync(LegendFile);
const decodePinSymbols = Schema.decodeUnknownSync(PinSymbolsFile);
const decodeUiElements = Schema.decodeUnknownSync(UiElementsFile);
const decodeWorldView = Schema.decodeUnknownSync(WorldViewFile);
const decodeSearch = Schema.decodeUnknownSync(SearchFile);
// Stock names the game's own merchants name but no loot definition defines (docs/data-sources.md, Merchants).
export const UNDEFINED_STOCK: ReadonlySet<string> = new Set(["_store__LW_DLC_Enchanter"]);
// A deck a game deals that no deck_collection defines (docs/data-sources.md, Gwent).
export const UNDEFINED_DECKS: ReadonlySet<string> = new Set(["Nml_Medium"]);
const decodeLoot = Schema.decodeUnknownSync(LootFile);
const decodeHerbs = Schema.decodeUnknownSync(HerbsFile);
const decodeContainers = Schema.decodeUnknownSync(ContainersFile);
const decodeGwent = Schema.decodeUnknownSync(GwentFile);
const decodeItemDetails = Schema.decodeUnknownSync(ItemDetailsFile);
const decodeItemCatalog = Schema.decodeUnknownSync(ItemCatalogFile);
// The folders whose every file a data file names, each named by its content hash.
const ART_FOLDERS: ReadonlyArray<string> = ["data/items/", "data/gwent/", "data/bestiary/"];
const HASHED_NAME = /\.([0-9a-f]{16})\.[a-z]+$/;
// The pin type of a Gwent player (docs/data-sources.md, Gwent).
const GWENT_PLAYER = "GwentPlayer";

function listFiles(distDir: string): ReadonlyMap<string, number> {
  const files = new Map<string, number>();
  for (const entry of readdirSync(distDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const name = relative(distDir, path).replaceAll(sep, "/");
    files.set(name, statSync(path).size);
  }
  return files;
}

function checkTiles(
  files: ReadonlyMap<string, number>,
  problems: Set<string>,
  manifestDir: string,
  layer: AvailableLayer,
): void {
  const listed = new Set<string>();
  for (const level of layer.levels) {
    for (let x = level.minX; x <= level.maxX; x++) {
      for (let y = level.minY; y <= level.maxY; y++) {
        if (!isListedTile(layer, level.z, x, y)) continue;
        const name = posix.join(manifestDir, tilePath(layer.urlTemplate, level.z, x, y));
        listed.add(name);
        if (!files.has(name)) problems.add(`missing tile: ${name}`);
      }
    }
  }

  const tileFolder = posix.join(manifestDir, layer.urlTemplate.split("{z}")[0] ?? "", ".");
  const prefix = tileFolder === "." ? "" : `${tileFolder}/`;
  for (const name of files.keys()) {
    if (name.startsWith(prefix) && !listed.has(name)) problems.add(`stray tile: ${name}`);
  }
}

function checkScene(
  scene: SceneManifest,
  path: string,
  region: string,
  requireHashed: (file: string) => void,
  problems: Set<string>,
): void {
  if (scene.region !== region) problems.add(`scene of ${region} names ${scene.region}`);
  const dir = posix.dirname(path);
  const asset = (file: string) => {
    // Staging moves shared textures and trees one directory up (tools/scene/stage.ts).
    if (!/^(?:\.\.\/shared\/)?[-a-z0-9]+\.[0-9a-f]{16}\.(?:bin|webp)$/u.test(file))
      problems.add(`invalid scene asset: ${file} in ${path}`);
    else requireHashed(posix.join(dir, file));
  };
  asset(scene.overview.file);
  asset(scene.ground);
  asset(scene.surfaces);
  if (scene.trees) asset(scene.trees.file);
  for (const kind of ["roof", "facade", "prop"] as const) {
    const { count, files } = scene.materials[kind];
    if (count && !files.length) problems.add(`missing ${kind} materials in ${path}`);
    for (const file of files) asset(file);
  }
  for (const library of scene.libraries) {
    asset(library.file);
    if (library.preview !== undefined) asset(library.preview);
  }
  for (const chunk of [...scene.chunks, ...(scene.details ?? [])]) {
    asset(chunk.file);
    for (const index of chunk.libraries)
      if (index >= scene.libraries.length)
        problems.add(`unknown library ${index} for chunk ${chunk.id} in ${path}`);
  }
}

export function validateDist(
  distDir: string,
  limits: DistLimits = HOSTING_LIMITS,
  pages: PageOptions = { design: true },
): ReadonlyArray<string> {
  const directoryProblem = `build directory: could not read ${distDir.replaceAll(sep, "/")}`;
  try {
    if (statSync(distDir, { throwIfNoEntry: false })?.isDirectory() !== true) {
      return [directoryProblem];
    }
  } catch {
    return [directoryProblem];
  }

  let atlas: AtlasEntry;
  try {
    const path = join(distDir, "atlas.json");
    if (lstatSync(path, { throwIfNoEntry: false })?.isFile() !== true) {
      return ["atlas.json: missing file"];
    }
    atlas = decodeAtlas(readJson(path));
  } catch (cause) {
    if (cause instanceof SyntaxError)
      return [`atlas.json: ${cause.message.replace(/\r?\n/g, " ")}`];
    if (Schema.isSchemaError(cause)) {
      const [message = "invalid atlas entry", location = ""] = cause.message.split(/\r?\n/, 2);
      const field = location.trim();
      const detail = field.startsWith("at [") ? `${message} ${field}` : message;
      return [`atlas.json: ${detail}`];
    }
    return ["atlas.json: could not read file"];
  }

  let files: ReadonlyMap<string, number>;
  try {
    files = listFiles(distDir);
  } catch {
    return [directoryProblem];
  }

  const problems = new Set<string>();
  const requireFile = (raw: string): boolean => {
    const name = posix.normalize(raw);
    if (files.has(name)) return true;
    problems.add(`missing file: ${name}`);
    return false;
  };
  const readManifest = <A>(
    raw: string | undefined,
    decode: (json: unknown) => A,
  ): A | undefined => {
    if (raw === undefined) return undefined;
    const name = posix.normalize(raw);
    if (!requireFile(name)) return undefined;
    try {
      return decode(readJson(join(distDir, name)));
    } catch {
      problems.add(`bad manifest: ${name}`);
      return undefined;
    }
  };
  requireFile(atlas.coverage);
  readManifest(atlas.legend, decodeLegend);
  requireFile("_headers");
  // Undefined when the English strings file does not decode, which is reported once.
  let englishIds: ReadonlySet<string> | undefined;
  // The English strings file with the item catalogue's texts, which the catalogue's rows name.
  let catalogIds: ReadonlySet<string> | undefined;
  // Every locale ships the string IDs English ships, in the same two files (docs/data-sources.md, Item catalogue).
  const localeFiles = atlas.locales.map((locale) => ({
    locale,
    table: readManifest(locale.strings, decodeStrings),
    items: readManifest(locale.itemStrings, decodeStrings),
  }));
  const english = localeFiles.find(({ locale }) => locale.tag === "en");
  const listedTags = new Set<string>();
  for (const { locale } of localeFiles) {
    if (listedTags.has(locale.tag)) problems.add(`locale listed twice: ${locale.tag}`);
    listedTags.add(locale.tag);
  }
  if (english?.table !== undefined) {
    englishIds = new Set(Object.keys(english.table.strings));
    catalogIds = new Set([...englishIds, ...Object.keys(english.items?.strings ?? {})]);
  }
  const englishItemIds = new Set(Object.keys(english?.items?.strings ?? {}));
  const sameIds = (ids: ReadonlyArray<string>, expected: ReadonlySet<string>): boolean =>
    ids.length === expected.size && ids.every((id) => expected.has(id));
  for (const { locale, table, items } of localeFiles) {
    if (table === undefined) continue;
    if (table.locale !== locale.tag)
      problems.add(`strings file of ${locale.tag} names ${table.locale}`);
    if (items !== undefined && items.locale !== locale.tag) {
      problems.add(`item strings file of ${locale.tag} names ${items.locale}`);
    }
    const tableIds = new Set(Object.keys(table.strings));
    for (const id of Object.keys(items?.strings ?? {})) {
      if (tableIds.has(id))
        problems.add(`item string also in the strings file of ${locale.tag}: ${id}`);
    }
    if (englishIds === undefined || locale.tag === "en") continue;
    if (!sameIds([...tableIds], englishIds)) {
      problems.add(`strings file of ${locale.tag} does not hold the English string IDs`);
    }
    if ((locale.itemStrings === undefined) !== (english?.locale.itemStrings === undefined)) {
      problems.add(`item strings file of ${locale.tag} is listed only for one of it and English`);
    } else if (items !== undefined && !sameIds(Object.keys(items.strings), englishItemIds)) {
      problems.add(`item strings file of ${locale.tag} does not hold the English item string IDs`);
    }
  }
  if (english === undefined) problems.add("no en locale is listed");
  if (atlas.pinSymbols !== undefined) {
    const pins = readManifest(atlas.pinSymbols, decodePinSymbols);
    for (const symbol of pins?.symbols ?? []) {
      for (const file of [...symbol.map.files, ...symbol.legend.files]) requireFile(file);
    }
  }
  if (atlas.uiElements !== undefined) {
    const ui = readManifest(atlas.uiElements, decodeUiElements);
    if (ui !== undefined) {
      for (const element of [
        ...ui.frames,
        ...ui.symbols,
        ...(ui.glow === undefined ? [] : [ui.glow]),
      ]) {
        for (const file of element.files) requireFile(file);
      }
      for (const bitmap of ui.bitmaps) requireFile(bitmap.file);
    }
  }

  const world = readManifest(atlas.worldView, decodeWorldView);
  if (world !== undefined) {
    for (const art of [world.backdrop, world.edge, ...world.hubs.map((hub) => hub.rest)]) {
      for (const file of art.files) requireFile(file);
    }
    // The page draws a hub's hover with CSS, so a second picture is dead weight (docs/ui.md section 6.16).
    for (const hub of world.hubs) {
      if (hub.hover !== undefined) problems.add(`world view hover art: ${hub.hub}`);
    }
  }

  const named = new Set<string>();
  const requireHashed = (raw: string): void => {
    const name = posix.normalize(raw);
    named.add(name);
    if (!requireFile(name)) return;
    const hash = HASHED_NAME.exec(name)?.[1];
    if (hash !== contentHash(readFileSync(join(distDir, name))))
      problems.add(`content hash does not match: ${name}`);
  };
  const loot = readManifest(atlas.loot, decodeLoot);
  for (const item of loot?.items ?? []) if (item.icon !== undefined) requireHashed(item.icon);
  for (const shard of loot?.details ?? []) {
    named.add(posix.normalize(shard));
    const details = readManifest(shard, decodeItemDetails);
    for (const detail of details?.items ?? []) {
      const texts = [
        detail.typeStringId,
        detail.descriptionStringId,
        ...detail.stats.map((stat) => stat.nameStringId),
      ];
      for (const id of texts) {
        if (id !== undefined && catalogIds !== undefined && !catalogIds.has(id))
          problems.add(`unknown string: ${id} in ${shard}`);
      }
      const craft = detail.craft;
      if (craft === undefined) continue;
      for (const ref of [craft.crafted, ...craft.ingredients]) {
        if (ref.icon !== undefined) requireHashed(ref.icon);
      }
    }
  }
  const catalog = readManifest(atlas.itemCatalog, decodeItemCatalog);
  if (atlas.itemCatalog !== undefined) named.add(posix.normalize(atlas.itemCatalog));
  for (const item of catalog?.items ?? []) {
    if (item.icon !== undefined) requireHashed(item.icon);
    for (const id of [item.nameStringId, item.kindStringId]) {
      if (id !== undefined && catalogIds !== undefined && !catalogIds.has(id))
        problems.add(`unknown string: ${id} in ${atlas.itemCatalog ?? ""}`);
    }
  }
  const search = readManifest(atlas.search, decodeSearch);
  for (const item of search?.items ?? []) if (item.icon !== undefined) requireHashed(item.icon);
  for (const card of search?.cards ?? []) {
    if (card.picture !== undefined) requireHashed(card.picture);
  }
  const lootQuests = new Set<string>(loot?.quests?.map((quest) => quest.id) ?? []);
  for (const item of loot?.items ?? []) {
    if (item.questId !== undefined && !lootQuests.has(item.questId))
      problems.add(`quest without a title entry: ${item.questId} in ${atlas.loot ?? ""}`);
  }
  const tableIds = new Set<string>(loot?.tables.map((table) => table.id) ?? []);
  const requireTable = (file: string, table: string): void => {
    if (loot === undefined) problems.add(`no loot file for ${file}`);
    else if (!tableIds.has(table)) problems.add(`unknown loot table: ${table} in ${file}`);
  };
  // Every bestiary entry a spawn, search row or creature giver names, and every table an entry drops.
  const bestiary = readManifest(atlas.bestiary, decodeBestiary);
  const bestiaryIds = new Set<string>(bestiary?.entries.map(({ id }) => id) ?? []);
  const requireEntry = (file: string, id: string): void => {
    if (atlas.bestiary === undefined) problems.add(`no bestiary file for ${file}`);
    else if (bestiary !== undefined && !bestiaryIds.has(id))
      problems.add(`unknown bestiary entry: ${id} in ${file}`);
  };
  // The items the traits name open their view, so the loot file or the catalogue names each one
  // (docs/data-sources.md, Monster traits).
  const knownItems = new Set<string>([
    ...(loot?.items.map(({ id }) => id) ?? []),
    ...(catalog?.items.map(({ id }) => id) ?? []),
  ]);
  const requireItem = (file: string, item: string): void => {
    if (!knownItems.has(item)) problems.add(`unknown item: ${item} in ${file}`);
  };
  const entryById = new Map(bestiary?.entries.map((entry) => [entry.id, entry]));
  for (const entry of bestiary?.entries ?? []) {
    for (const item of [...(entry.oils ?? []), ...(entry.carries ?? [])]) {
      requireItem(atlas.bestiary ?? "", item);
    }
    for (const table of entry.drops) requireTable(atlas.bestiary ?? "", table);
    const drops = new Set(entry.drops);
    for (const table of entry.uncertainDrops ?? []) {
      if (!drops.has(table)) {
        problems.add(`uncertain drop not in drops: ${table} of ${entry.id} in ${atlas.bestiary}`);
      }
    }
  }
  for (const table of loot?.tables ?? []) {
    if (table.giver?._tag !== "Creature") continue;
    for (const id of table.giver.bestiary ?? []) requireEntry(atlas.loot ?? "", id);
  }
  for (const row of search?.monsters ?? []) {
    requireEntry(atlas.search ?? "", row.entry);
    if (row.icon !== undefined) requireHashed(row.icon);
  }
  // The bestiary's art, names in the strings file, descriptions in each locale's bestiary strings
  // with the English IDs (docs/data-sources.md, Bestiary).
  if (atlas.bestiary !== undefined && bestiary !== undefined) {
    const file = atlas.bestiary;
    for (const { icon, picture } of bestiary.entries) {
      if (icon !== undefined) requireHashed(icon);
      if (picture !== undefined) requireHashed(picture);
    }
    const names = [
      ...bestiary.families.map(({ nameStringId }) => nameStringId),
      ...bestiary.entries.flatMap(({ nameStringId, weaknesses }) => [
        nameStringId,
        ...weaknesses.map((weakness) =>
          weakness._tag === "Sign" ? weakness.labelStringId : undefined,
        ),
      ]),
      ...bestiary.quests.map(({ titleStringId }) => titleStringId),
      ...(bestiary.labels?.effects ?? []).map(({ nameStringId }) => nameStringId),
      ...(bestiary.labels?.health ?? []).map(({ nameStringId }) => nameStringId),
    ];
    for (const id of names) {
      if (id !== undefined && englishIds !== undefined && !englishIds.has(id))
        problems.add(`unknown string: ${id} in ${file}`);
    }
    const paragraphs = new Set<string>(
      bestiary.entries.flatMap(({ descriptions }) => descriptions.map(({ stringId }) => stringId)),
    );
    for (const locale of atlas.locales) {
      if (locale.bestiaryStrings === undefined) {
        problems.add(`no bestiary strings for ${locale.tag}`);
        continue;
      }
      const texts = readManifest(locale.bestiaryStrings, decodeStrings);
      if (texts === undefined) continue;
      if (!sameIds(Object.keys(texts.strings), paragraphs))
        problems.add(`bestiary strings of ${locale.tag} do not hold the bestiary's paragraphs`);
    }
  }
  // A quest-placed table is a container's and its quest's; docs/data-sources.md, Quest-placed items.
  const lootTables = new Map(loot?.tables.map((table) => [table.id, table]) ?? []);
  const placedNamed = new Set<string>();

  const completion = readManifest(atlas.completion, Schema.decodeUnknownSync(CompletionFile));
  const completionKeysFile = readManifest(
    atlas.completionKeys,
    Schema.decodeUnknownSync(CompletionKeysFile),
  );
  if ((atlas.completion === undefined) !== (atlas.completionKeys === undefined))
    problems.add("completion totals and keys must ship together");
  const expectedCompletion = new Map<string, ReadonlyArray<GroupKeys>>();
  const expectedTags = new Map<string, string>();

  const playerPins = new Set<string>();
  const featurePairs = new Map<string, ReadonlyArray<string>>();
  const merchantIds = new Set<string>();
  // A file that does not decode is reported once; the Gwent checks then skip what it would list.
  let regionsRead = true;
  for (const region of atlas.regions) {
    if (region.scene !== undefined) {
      const path = region.scene;
      if (!/^scenes\/[-a-z0-9]+\/scene\.[0-9a-f]{16}\.json$/u.test(path))
        problems.add(`invalid scene path: ${path}`);
      else {
        requireHashed(path);
        const scene = readManifest(path, decodeScene);
        if (scene) checkScene(scene, path, region.id, requireHashed, problems);
      }
    }
    const manifest = readManifest(region.manifest, decodeRegion);
    if (manifest === undefined) {
      regionsRead = false;
      continue;
    }
    const manifestDir = posix.dirname(region.manifest);
    const {
      features,
      interiors,
      quests,
      merchants,
      herbs,
      containers,
      featuredContainers,
      containerFloors,
      monsters,
    } = manifest.files;
    const featuresFile = readManifest(posix.join(manifestDir, features), decodeFeatures);
    if (featuresFile === undefined) regionsRead = false;
    for (const feature of featuresFile?.features ?? []) {
      if (feature.pinType === GWENT_PLAYER) playerPins.add(feature.id);
      if (feature.pairedMerchants !== undefined) {
        featurePairs.set(feature.id, feature.pairedMerchants);
      }
    }
    if (containerFloors !== undefined) {
      readManifest(
        posix.join(manifestDir, containerFloors),
        Schema.decodeUnknownSync(FloorContainers),
      );
    } else if (containers !== undefined) {
      problems.add(`containers require a containerFloors file in ${region.manifest}`);
    }
    let herbTags = false;
    let hasHerbs = false;
    if (herbs !== undefined) {
      const name = posix.join(manifestDir, herbs);
      const herbsFile = readManifest(name, decodeHerbs);
      herbTags = herbsFile?.tags !== undefined;
      hasHerbs = (herbsFile?.kinds.length ?? 0) > 0;
      for (const kind of herbsFile?.kinds ?? []) {
        for (const table of kind.tables) requireTable(name, table);
      }
    }
    // A save tracks herbs only where they carry IdTags; atlas.json says so before any herbs file loads.
    if ((region.herbTags === true) !== herbTags) problems.add(`herbTags: ${region.id}`);
    if ((manifest.hasHerbs === true) !== hasHerbs) problems.add(`hasHerbs: ${region.id}`);
    const containerCounts: Array<number | undefined> = [];
    let featuredFile: ContainersFile | undefined;
    for (const file of [containers, featuredContainers]) {
      if (file === undefined) continue;
      const name = posix.join(manifestDir, file);
      const read = readManifest(name, decodeContainers);
      if (file === featuredContainers) featuredFile = read;
      containerCounts.push(file === featuredContainers ? read?.total : read?.containers.length);
      for (const template of read?.templates ?? []) {
        for (const { table } of template.params.flatMap((param) => param.tables)) {
          requireTable(name, table);
        }
        const nameId = template.nameStringId;
        if (nameId !== undefined && englishIds !== undefined && !englishIds.has(nameId)) {
          problems.add(`unknown string: ${nameId} in ${name}`);
        }
      }
      for (const table of (read?.containers ?? []).flatMap((container) => container.placed ?? [])) {
        requireTable(name, table);
        placedNamed.add(table);
        const found = lootTables.get(table);
        if (found !== undefined && (found.placed !== true || found.giver?._tag !== "Quest"))
          problems.add(`placed table without placed: true and a quest giver: ${table} in ${name}`);
      }
    }
    const [fullCount, featuredTotal] = containerCounts;
    if (
      featuredContainers !== undefined &&
      containers !== undefined &&
      fullCount !== featuredTotal
    ) {
      problems.add(
        `the featured containers' total is not the full file's count in ${region.manifest}`,
      );
    }
    const questIndex =
      quests === undefined
        ? undefined
        : readManifest(posix.join(manifestDir, quests), decodeQuests);
    // `orderUnknown` marks a guessed place after the objectives the graph did order.
    for (const quest of questIndex?.quests ?? []) {
      const ordered = quest.objectives.filter(({ orderUnknown }) => orderUnknown !== true);
      const lastOrdered = Math.max(-1, ...ordered.map(({ playOrder }) => playOrder ?? Infinity));
      for (const objective of quest.objectives) {
        if (objective.orderUnknown !== true) continue;
        if (ordered.length === 0 || (objective.playOrder ?? -1) <= lastOrdered)
          problems.add(
            `objective with an unknown order not after the ordered ones: ${objective.id}`,
          );
      }
    }
    // The start page's card shows these totals in place of the region's files.
    for (const hub of world?.hubs ?? []) {
      if (hub.region !== region.id || hub.totals === undefined) continue;
      if (featuresFile !== undefined && hub.totals.places !== featuresFile.features.length)
        problems.add(`world view places total: ${hub.hub}`);
      // A quest index that does not decode is reported already.
      const questTotal =
        quests === undefined ? undefined : (questIndex?.quests.length ?? hub.totals.quests);
      if (hub.totals.quests !== questTotal) problems.add(`world view quests total: ${hub.hub}`);
    }
    if (monsters !== undefined) {
      const file = posix.join(manifestDir, monsters);
      const pinTypes = new Map(featuresFile?.features.map(({ id, pinType }) => [id, pinType]));
      for (const spawn of readManifest(file, decodeMonsters)?.spawns ?? []) {
        for (const { entry } of spawn.entries) requireEntry(file, entry);
        // A spawn's traits are some of its entry's: the entry aggregates every template it places.
        for (const traits of spawn.entries) {
          const entry = entryById.get(traits.entry);
          if (entry === undefined) continue;
          const at = `${spawn.id} in ${file}`;
          for (const item of traits.carries ?? []) {
            requireItem(file, item);
            if (!(entry.carries ?? []).includes(item))
              problems.add(`carried item not in its entry: ${item} of ${at}`);
          }
          if (
            traits.healthType !== undefined &&
            !(entry.healthTypes ?? []).some(({ type }) => type === traits.healthType)
          )
            problems.add(`health type not in its entry: ${at}`);
          if (traits.flies === true && entry.flies !== true)
            problems.add(`flier its entry does not list: ${at}`);
          for (const { type, value, valueMax } of traits.resistances ?? []) {
            const range = entry.resistances?.find((each) => each.type === type);
            if (range === undefined || value < range.min || (valueMax ?? value) > range.max)
              problems.add(`resistance outside its entry's range: ${type} of ${at}`);
          }
          for (const table of traits.drops ?? [])
            if (!entry.drops.includes(table))
              problems.add(`drop table not in its entry: ${table} of ${at}`);
          for (const table of traits.uncertainDrops ?? [])
            if (!(traits.drops ?? []).includes(table))
              problems.add(`uncertain drop table not in the spawn's drops: ${table} of ${at}`);
        }
        if (spawn.nest !== undefined && featuresFile !== undefined && !pinTypes.has(spawn.nest))
          problems.add(`unknown nest pin: ${spawn.nest} in ${file}`);
        for (const pin of spawn.guards ?? [])
          if (featuresFile !== undefined && pinTypes.get(pin) !== "BossAndTreasure")
            problems.add(`unknown guarded treasure pin: ${pin} in ${file}`);
      }
    }
    let merchantsFile: MerchantsFile | undefined;
    if (merchants !== undefined) {
      const file = posix.join(manifestDir, merchants);
      merchantsFile = readManifest(file, decodeMerchants);
      if (merchantsFile === undefined) regionsRead = false;
      for (const merchant of merchantsFile?.merchants ?? []) {
        merchantIds.add(merchant.id);
        for (const table of merchant.stock) {
          if (!UNDEFINED_STOCK.has(table)) requireTable(file, table);
        }
      }
    }
    if (featuresFile !== undefined) {
      const sources = {
        features: featuresFile.features,
        featured: featuredFile,
        quests: questIndex,
        merchants: merchantsFile,
      };
      const groups = completionKeys(sources);
      if (groups.length > 0) {
        expectedCompletion.set(region.id, groups);
        expectedTags.set(region.id, JSON.stringify(completionTags(sources)));
      }
    }
    if (interiors !== undefined) {
      const index = readManifest(posix.join(manifestDir, interiors), decodeInteriors);
      for (const interior of index?.interiors ?? []) {
        for (const floor of interior.floors) {
          if (floor.image !== undefined) requireFile(posix.join(manifestDir, floor.image.path));
        }
      }
    }
    for (const layer of manifest.layers) {
      if (layer._tag === "Available") checkTiles(files, problems, manifestDir, layer);
    }
  }
  if (regionsRead) {
    for (const table of loot?.tables ?? []) {
      if (table.placed === true && !placedNamed.has(table.id))
        problems.add(`placed table no container names: ${table.id} in ${atlas.loot ?? ""}`);
    }
  }

  // The start page counts with these files in place of the region files (docs/ui.md section 6.16).
  if (regionsRead && completion !== undefined && completionKeysFile !== undefined) {
    const shipped = (
      file: string,
      rows: ReadonlyArray<{ region: string; groups: ReadonlyArray<unknown> }>,
    ) => {
      const byRegion = new Map<string, string>();
      for (const { region, groups } of rows) {
        if (byRegion.has(region)) problems.add(`${file}: duplicate region ${region}`);
        byRegion.set(region, JSON.stringify(groups));
      }
      return byRegion;
    };
    const totals = shipped("completion totals", completion.regions);
    const keys = shipped("completion keys", completionKeysFile.regions);
    for (const region of new Set([
      ...expectedCompletion.keys(),
      ...totals.keys(),
      ...keys.keys(),
    ])) {
      const groups = expectedCompletion.get(region) ?? [];
      const expectedTotals = JSON.stringify(
        groups.map(({ group, keys: members }) => ({ group, total: members.length })),
      );
      if (totals.get(region) !== expectedTotals) problems.add(`completion totals: ${region}`);
      if (keys.get(region) !== JSON.stringify(groups)) problems.add(`completion keys: ${region}`);
    }
    // Pin tags are optional: extracts before 2026-12-11 have none.
    for (const { region, tags } of completionKeysFile.regions) {
      if (tags !== undefined && JSON.stringify(tags) !== expectedTags.get(region)) {
        problems.add(`completion tags: ${region}`);
      }
    }
  }

  // Every card source and player pin names something the other files ship.
  const checkGwent = (gwent: GwentFile | undefined): void => {
    if (gwent === undefined || atlas.gwent === undefined) return;
    const players = new Set<string>(gwent.players.map((player) => player.id));
    for (const card of gwent.cards) {
      if (card.picture !== undefined) {
        requireHashed(card.picture.small);
        requireHashed(card.picture.large);
      }
      for (const source of card.sources) {
        if (source._tag === "Stock" || source._tag === "Container") {
          requireTable(atlas.gwent, source.table);
        }
        if (source._tag === "Stock") {
          for (const id of source.merchants) {
            if (regionsRead && !merchantIds.has(id))
              problems.add(`unknown merchant: ${id} in ${atlas.gwent}`);
          }
        }
        if (source._tag === "Won" && !players.has(source.player)) {
          problems.add(`unknown Gwent player: ${source.player} in ${atlas.gwent}`);
        }
      }
    }
    const cards = new Set<string>(gwent.cards.map((card) => card.id));
    const decks = new Set<string>(gwent.decks.map((deck) => deck.id));
    const owned = new Set<string>();
    const gwentPairs = new Map<string, Array<string>>();
    for (const player of gwent.players) {
      for (const id of player.features) {
        owned.add(id);
        if (regionsRead && !playerPins.has(id))
          problems.add(`unknown Gwent player pin: ${id} in ${atlas.gwent}`);
      }
      for (const { feature, merchant } of player.merchants ?? []) {
        const list = gwentPairs.get(feature);
        if (list === undefined) gwentPairs.set(feature, [merchant]);
        else list.push(merchant);
        if (!player.features.includes(feature))
          problems.add(
            `Gwent merchant pair on a pin of another player: ${feature} in ${atlas.gwent}`,
          );
        if (regionsRead && !merchantIds.has(merchant))
          problems.add(`unknown merchant: ${merchant} in ${atlas.gwent}`);
      }
    }
    if (regionsRead) {
      for (const [feature, merchants] of featurePairs) {
        if (!playerPins.has(feature)) {
          problems.add(`pairedMerchants on non-GwentPlayer feature: ${feature}`);
        }
        const expected = (gwentPairs.get(feature) ?? []).toSorted();
        const actual = [...merchants].toSorted();
        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
          problems.add(`pairedMerchants mismatch: ${feature}`);
        }
      }
      for (const [feature, merchants] of gwentPairs) {
        if (playerPins.has(feature) && !featurePairs.has(feature) && merchants.length > 0) {
          problems.add(`missing pairedMerchants on feature: ${feature}`);
        }
      }
    }
    for (const game of [...gwent.players.flatMap((player) => player.games), ...gwent.games]) {
      if (!decks.has(game.deck) && !UNDEFINED_DECKS.has(game.deck))
        problems.add(`unknown Gwent deck: ${game.deck} in ${atlas.gwent}`);
      for (const card of game.rewards) {
        if (!cards.has(card)) problems.add(`unknown Gwent card: ${card} in ${atlas.gwent}`);
      }
    }
    for (const id of playerPins) {
      if (!owned.has(id)) problems.add(`Gwent player pin without a player: ${id}`);
    }
  };

  const gwentFile = readManifest(atlas.gwent, decodeGwent);
  if (atlas.gwent === undefined && playerPins.size > 0)
    problems.add("Gwent player pins without a Gwent file");
  checkGwent(gwentFile);

  for (const name of files.keys()) {
    if (ART_FOLDERS.some((folder) => name.startsWith(folder)) && !named.has(name))
      problems.add(`file no data file names: ${name}`);
  }
  // A prerendered build names its own pages (tools/prerender.ts); a plain one copies the shell.
  if (files.has("pages/site.json")) {
    for (const problem of checkPublished(distDir, files, atlas)) problems.add(problem);
  } else {
    for (const name of [
      "index.html",
      ...routePages(
        atlas.regions.map(({ id }) => id),
        pages,
      ),
    ]) {
      if (!files.has(name)) problems.add(`missing page: ${name}`);
    }
  }
  if (!pages.design && files.has("design.html")) problems.add("design page in a deployed build");
  for (const [name, size] of files) {
    if (size > limits.maxFileBytes) problems.add(`too large: ${name} (${size} bytes)`);
    const extension = posix.extname(name).toLowerCase();
    if (GAME_FILE_EXTENSIONS.has(extension) || extension.startsWith(".w2")) {
      problems.add(`game file: ${name}`);
    }
  }
  if (files.size > limits.maxFiles) {
    problems.add(`too many files: ${files.size}, the limit is ${limits.maxFiles}`);
  }

  return [...problems].sort();
}

export function checkWorkerName(name: string): string | undefined {
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name)) {
    return "worker name: use 1 to 63 lowercase letters, digits or hyphens, with a letter or digit at each end";
  }
  return undefined;
}

export function checkWorkerConfig(configFile: string): string | undefined {
  let config: unknown;
  try {
    config = readJson(configFile);
  } catch {
    return "worker name: could not read the Wrangler configuration as JSON";
  }
  if (!Predicate.isObject(config) || typeof config["name"] !== "string") {
    return "worker name: set an explicit string name in the Wrangler configuration";
  }
  return checkWorkerName(config["name"]);
}

export function checkSiteOrigin(distDir: string, deploy: boolean): string | undefined {
  if (!deploy) return undefined;
  const problem = "site origin: set ATLAS_SITE_ORIGIN to the deployed https origin";
  try {
    const site = readJson(join(distDir, siteUrl("")));
    if (!Predicate.isObject(site) || typeof site["origin"] !== "string") return problem;
    const url = new URL(siteOrigin(site["origin"]));
    const host = url.hostname.replace(/\.$/u, "");
    return url.protocol === "https:" && host !== new URL(PLACEHOLDER_ORIGIN).hostname
      ? undefined
      : problem;
  } catch {
    return problem;
  }
}

export interface AnalyticsCheck {
  readonly problems: ReadonlyArray<string>;
  readonly warnings: ReadonlyArray<string>;
}

export function checkWebAnalytics(
  distDir: string,
  token: string | undefined,
  deploy: boolean,
): AnalyticsCheck {
  if (token === undefined && !deploy) return { problems: [], warnings: [] };

  const tag = token === undefined ? undefined : beaconTag(token);
  const wrong: Array<string> = [];
  const problems: Array<string> = [];
  let carried = false;
  const check = (name: string, html: string) => {
    const first = html.indexOf(BEACON_SRC);
    if (first !== -1) carried = true;
    if (tag !== undefined && (!html.includes(tag) || first !== html.lastIndexOf(BEACON_SRC)))
      wrong.push(name);
  };

  checkDocuments(distDir, problems, check, () => tag === undefined && carried);
  if (wrong.length > 0) {
    const shown = wrong.slice(0, 5).join(", ");
    problems.push(
      `web analytics: ${wrong.length} pages lack one beacon with ${TOKEN_VARIABLE}: ${shown}${wrong.length > 5 ? ", …" : ""}`,
    );
  }
  return {
    problems,
    warnings:
      tag === undefined && !carried
        ? [`web analytics: no page carries the beacon; set ${TOKEN_VARIABLE} to count visits`]
        : [],
  };
}

function checkDocuments(
  distDir: string,
  problems: string[],
  check: (name: string, html: string) => void,
  done = () => false,
) {
  const decodeFrames = Schema.decodeUnknownSync(FramesFile);
  for (const entry of readdirSync(distDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || (!entry.name.endsWith(".html") && entry.name !== "frames.json"))
      continue;
    const path = join(entry.parentPath, entry.name);
    const name = relative(distDir, path).replaceAll(sep, "/");
    try {
      if (name.endsWith(".html")) check(name, readFileSync(path, "utf8"));
      else if (/^pages\/[^/]+\/frames\.json$/u.test(name)) {
        const frames = decodeFrames(readJson(path));
        for (const [region, html] of Object.entries(frames.regions))
          check(`${name} ${region}`, html);
        check(`${name} fallback`, frames.fallback);
        check(`${name} notFound`, frames.notFound);
      }
    } catch {
      problems.push(`unreadable: ${name}`);
    }
    if (done()) break;
  }
}

export async function checkPwa(dist: string) {
  const problems: string[] = [];
  let config: SiteFile | undefined;
  try {
    config = Schema.decodeUnknownSync(SiteFile)(readJson(join(dist, "pages/site.json")));
  } catch {
    problems.push("unreadable: pages/site.json");
  }
  const apps = await manifests(config?.site.englishPrefix);
  const requireFile = (path: string) => {
    if (!statSync(join(dist, path), { throwIfNoEntry: false })?.isFile())
      problems.push(`missing: ${path}`);
  };
  for (const lang of locales) {
    const app = apps[lang];
    const file = manifestPath(lang);
    try {
      if (!isDeepStrictEqual(readJson(join(dist, file)), app))
        problems.push(`invalid manifest: ${file}`);
    } catch {
      problems.push(`unreadable: ${file}`);
    }
  }
  for (const icon of [...apps.en.icons, { src: "/apple-touch-icon.png", sizes: "180x180" }]) {
    try {
      const image = await sharp(join(dist, icon.src)).metadata();
      if (image.format !== "png" || `${image.width}x${image.height}` !== icon.sizes)
        problems.push(`expected ${icon.sizes} PNG: ${icon.src}`);
    } catch {
      problems.push(`unreadable: ${icon.src}`);
    }
  }
  requireFile("favicon.svg");
  requireFile("favicon.ico");
  checkDocuments(dist, problems, (name, html) => {
    const head = html.split("</head>", 1)[0] ?? "";
    const lang = /^(?:pages\/)?ru[./]/u.test(name) ? "ru" : "en";
    if (!head.includes(`<html lang="${lang}">`)) problems.push(`page language: ${name}`);
    const links = head.match(/<link\b[^>]*>/gu) ?? [];
    const metas = head.match(/<meta\b[^>]*>/gu) ?? [];
    const requireTag = (label: string, tags: string[], key: string, value: string) => {
      const matches = tags.filter((tag) => tag.includes(key));
      if (matches.length !== 1 || !matches[0]?.includes(value)) problems.push(`${label}: ${name}`);
    };
    const icons = links.filter((tag) => tag.includes('rel="icon"'));
    if (icons.length !== 2) problems.push(`icon links: ${name}`);
    requireTag("favicon", icons, 'href="/favicon.ico"', 'rel="icon"');
    requireTag("SVG icon", icons, 'href="/favicon.svg"', 'type="image/svg+xml"');
    requireTag("apple-touch-icon", links, 'rel="apple-touch-icon"', 'href="/apple-touch-icon.png"');
    requireTag("manifest link", links, 'rel="manifest"', `href="${manifestPath(lang)}"`);
    requireTag("theme-color", metas, 'name="theme-color"', `content="${panel}"`);
    requireTag(
      "apple-mobile-web-app-title",
      metas,
      'name="apple-mobile-web-app-title"',
      `content="${escapeHtml(apps[lang].short_name)}"`,
    );
  });
  if (!config) return problems;
  try {
    const { site, build } = config;
    const script = readFileSync(join(dist, "sw.js"), "utf8");
    const expected = precache(dist, site.englishPrefix);
    if (script !== serviceWorker(build, expected))
      problems.push("sw.js: unexpected script, build or precache list");
    for (const path of expected) requireFile(path.startsWith("/assets/") ? path : pageFile(path));
  } catch {
    problems.push("unreadable service worker or build manifest");
  }
  return problems;
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    options: { deploy: { type: "boolean", default: false } },
    allowPositionals: true,
  });
  const dist = positionals[0] ?? "dist";
  const problems = [...validateDist(dist, HOSTING_LIMITS, { design: !values.deploy })];
  // `pnpm run build` prerenders; a dist without its pages is not the deployable one.
  if (lstatSync(join(dist, "pages/site.json"), { throwIfNoEntry: false }) === undefined)
    problems.push("not prerendered: run pnpm run build");
  else {
    problems.push(...checkBundle(dist));
    problems.push(...(await checkPwa(dist)));
    const routes = checkWorkerRoutes(dist, "wrangler.json");
    if (routes !== undefined) problems.push(routes);
    const origin = checkSiteOrigin(dist, values.deploy);
    if (origin !== undefined) problems.push(origin);
    const analytics = checkWebAnalytics(dist, webAnalyticsToken(process.env), values.deploy);
    problems.push(...analytics.problems);
    for (const warning of analytics.warnings) console.warn(warning);
  }
  const workerProblem = values.deploy ? checkWorkerConfig("wrangler.json") : undefined;
  if (workerProblem !== undefined) problems.push(workerProblem);
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exitCode = 1;
}
