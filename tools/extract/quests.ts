import { posix } from "node:path";
import { Order, Schema } from "effect";
import {
  type DirectLocation,
  type Expansion,
  type Feature,
  type FloorId,
  ObjectiveId,
  type Quest,
  type QuestEvidence,
  QuestId,
  QuestIndex,
  type QuestLocation,
  type QuestObjective,
  type QuestStart,
  type QuestType,
  type RegionId,
  type RegionManifest,
  StringId,
  WorldMetres,
  WorldPosition,
} from "../../src/data/schema.ts";
import { writeHashed } from "../hash.ts";
import { type Cr2wChunk, type Resource, parseResource } from "./cr2w.ts";
import { CorruptInput } from "./errors.ts";
import type { Game } from "./game.ts";
import { byKey, stableJson } from "./json.ts";
import type { LayerEntity, LayerVisitor } from "./layers.ts";
import type { StringTable } from "./locales.ts";
import { chainLevels } from "../../src/quests/chain-levels.ts";
import { readQuestLevels } from "./quest-levels.ts";
import { guaranteedEntries } from "./containers.ts";
import type { LootIndex } from "./loot.ts";
import type { LootPlacement } from "./loot-placements.ts";
import {
  type CommunityMerchant,
  type MerchantSources,
  type MerchantTemplate,
  readCommunityMerchants,
  resolveMerchants,
} from "./merchants.ts";
import { readQuestGraphs } from "./quest-graph.ts";
import {
  type GraphRef,
  type QuestWalk,
  type StartMarker,
  type StartScan,
  type StoryPhaseRef,
  byFileChunk,
  questCode,
  readPhaseSetters,
  preferBooks,
  playingQuests,
  readStartMarkers,
  readActivationSteps,
  readObjectiveSteps,
  readStartWalks,
  storyPhaseBefore,
} from "./quest-starts.ts";
import { AREAS_FILE, type RegionSource, readAreas } from "./regions.ts";
import type { SourceCount, UnresolvedRow } from "./report.ts";
import type { ExtractContext } from "./run.ts";
import { type StoredFields, chunkFields, rootFields } from "./stored-fields.ts";

/** One `CJournalQuestMapPin`. */
export interface JournalPin {
  /** `mapPinID`. */
  readonly tag: string | undefined;
  /** 0 when not stored. */
  readonly radius: number;
  /** true when not stored. */
  readonly enabledAtStartup: boolean;
}

/** One `CJournalQuestObjective`. */
export interface JournalObjective {
  readonly guid: string;
  readonly titleStringId: number | undefined;
  readonly count: number | undefined;
  readonly mutuallyExclusive: boolean;
  /** The stored world minus one; undefined when not stored. */
  readonly area: number | undefined;
  readonly pins: ReadonlyArray<JournalPin>;
}

/** One `CJournalQuest` and the journal file that holds it. */
export interface JournalQuest {
  readonly guid: string;
  readonly bundle: string;
  readonly depotPath: string;
  /** The editor name the quest level tables are keyed by; "" when not stored. */
  readonly baseName: string;
  readonly titleStringId: number | undefined;
  /** The `description` of each `CJournalQuestDescriptionEntry`, sorted by `order` as the journal sorts them. */
  readonly descriptionStringIds: ReadonlyArray<number>;
  readonly type: QuestType;
  readonly expansion: Expansion;
  /** The stored world; undefined when not stored. */
  readonly area: number | undefined;
  readonly phases: ReadonlyArray<ReadonlyArray<JournalObjective>>;
}

/** An entity placed in a layer that carries a tag. */
export interface TaggedPlace {
  readonly position: WorldPosition;
  readonly bundle: string;
  readonly depotPath: string;
  readonly chunk: number;
  /** The circle round its trigger area, for an entity with one (`triggerAreaOf`). */
  readonly area?: { readonly centre: WorldPosition; readonly radius: number };
}

/** The tagged entities of the layers its visitor is handed. */
export interface TagIndex {
  readonly visitor: LayerVisitor;
  /** Sorted by depotPath, then chunk. */
  find(tag: string): ReadonlyArray<TaggedPlace>;
}

/** One element of a community's `communityTable`. */
export interface CommunitySpawn {
  readonly bundle: string;
  readonly depotPath: string;
  /** Index in `communityTable`. */
  readonly entry: number;
  /** World folders the file names, sorted. */
  readonly worlds: ReadonlyArray<string>;
  /** Stored `cachedMapPinPosition` values, in phase order. */
  readonly positions: ReadonlyArray<WorldPosition>;
  /** The indexes in `entities` of the entities that carry the tag. */
  readonly entities: ReadonlyArray<number>;
}

/** One `SQuestMapPinInfo` record of a `.w2qm` file. */
export interface CookedQuestPin {
  readonly tag: string;
  readonly bundle: string;
  readonly depotPath: string;
  /** Index in `mappinsInfo`. */
  readonly index: number;
  readonly positions: ReadonlyArray<WorldPosition>;
}

/** What the quest stage reads once for every region. */
export interface QuestSources {
  /** Sorted by guid. */
  readonly journals: ReadonlyArray<JournalQuest>;
  /** Area number to region. */
  readonly areas: ReadonlyMap<number, RegionId>;
  /** Spawn tag to entries, sorted by depotPath, then entry. */
  readonly spawns: ReadonlyMap<string, ReadonlyArray<CommunitySpawn>>;
  /** The records of each region's `questPinFiles`, by the file's depot path, in record order. */
  readonly questPins: ReadonlyMap<string, ReadonlyArray<CookedQuestPin>>;
  /** The start markers of the quest graphs. */
  readonly starts: StartScan;
  /** The suggested level by journal `baseName` (`readQuestLevels`). */
  readonly levels: ReadonlyMap<string, number>;
  /** What the blocks before each quest's first activation say, by quest GUID. */
  readonly walks: ReadonlyMap<string, QuestWalk>;
  /** The fewest graph connections from a start block to each quest's activation, by quest GUID. */
  readonly steps?: ReadonlyMap<string, number>;
  /** Per quest GUID, the fewest graph connections to each objective's activation, by objective GUID. */
  readonly objectiveSteps?: ReadonlyMap<string, ReadonlyMap<string, number>>;
  /** The story phase activated before a block for a spawned quest giver, by `startKey`. */
  readonly phases: ReadonlyMap<string, StoryPhaseRef>;
  /** The community entities of the quest givers as merchant sources, for the merchants resolver. */
  readonly givers: MerchantSources;
  /** Each graph file another file plays, to its players' quests (`playingQuests`). */
  readonly playing?: ReadonlyMap<string, ReadonlySet<string>>;
}

/** What the quest stage of one detail region joins the journals with. */
export interface QuestStageInput {
  readonly sources: QuestSources;
  readonly places: TagIndex;
  readonly features: ReadonlyArray<Feature>;
  /** The floor at a position, by the indoor pins' rule (`locateOnPicture`). */
  readonly floorAt: ((position: WorldPosition) => FloorId | undefined) | undefined;
  /** The action points of the layers the givers' communities name (`MerchantCollector.actionPoints`) and the hidden layer groups. */
  readonly givers?: {
    readonly layerPoints: ReadonlyMap<string, ReadonlyArray<TaggedPlace>>;
    readonly hidden: ReadonlyArray<string>;
  };
  /** The region's placed containers and the loot tables, for readable starts. */
  readonly containers?: {
    readonly placements: ReadonlyArray<LootPlacement>;
    readonly loot: LootIndex;
  };
}

/** The quest index of one region, with its coverage rows and unresolved references. */
export interface ResolvedQuests {
  readonly index: QuestIndex;
  readonly rows: ReadonlyArray<SourceCount>;
  readonly unresolved: ReadonlyArray<UnresolvedRow>;
}

/** The class of chunk 0 of a `.w2qm` file. */
export const QUEST_PINS_CLASS = "CQuestMapPinsResource";

/** The journal's label before a quest's level (`journalQuestMenu.ws` line 622). */
export const LEVEL_LABEL_KEY = "panel_item_required_level";

const QUEST_TYPES: ReadonlyMap<string, QuestType> = new Map([
  ["Story", "main"],
  ["Chapter", "main"],
  ["Side", "secondary"],
  ["MonsterHunt", "contract"],
  ["TreasureHunt", "treasure-hunt"],
]);

const EXPANSIONS: ReadonlyMap<string, Expansion> = new Map([
  ["EJCT_Vanilla", "base"],
  ["EJCT_EP1", "hearts-of-stone"],
  ["EJCT_EP2", "blood-and-wine"],
]);

/** Toussaint is not in `game/world.w2am`; `commonMapManager.ws` lines 619–652 give it area 11. */
const BOB_AREA = 11;
// docs/data-sources.md, Where a quest starts: a predecessor of more quests than this is a content gate.
const MAX_FOLLOWERS = 3;
const BOB_AREA_NAME = "AN_Bob";

const decodePosition = Schema.decodeSync(WorldPosition);
const decodeMetres = Schema.decodeSync(WorldMetres);
const decodeQuestId = Schema.decodeSync(QuestId);
const decodeObjectiveId = Schema.decodeSync(ObjectiveId);
const decodeStringId = Schema.decodeSync(StringId);
const encodeQuestIndex = Schema.encodeSync(QuestIndex);

const byPosition = Order.Struct({ x: Order.Number, y: Order.Number, z: Order.Number });
const byGuid = Order.mapInput(Order.String, (quest: JournalQuest) => quest.guid);
const bySpawn = Order.Struct({ depotPath: Order.String, entry: Order.Number });

const samePosition = (a: WorldPosition, b: WorldPosition): boolean =>
  a.x === b.x && a.y === b.y && a.z === b.z;

/** The distinct positions of `items`, sorted by X, Y, Z, each with the first item at it. */
function distinctPositions<T>(
  items: ReadonlyArray<T>,
  positionOf: (item: T) => WorldPosition,
): ReadonlyArray<readonly [WorldPosition, T]> {
  const distinct: Array<readonly [WorldPosition, T]> = [];
  for (const item of items) {
    const position = positionOf(item);
    if (!distinct.some(([other]) => samePosition(other, position))) {
      distinct.push([position, item]);
    }
  }
  return distinct.toSorted(Order.mapInput(byPosition, ([position]) => position));
}

/** Appends `value` to the list of `key`, starting the list when there is none. */
function addTo<T>(lists: Map<string, Array<T>>, key: string, value: T): void {
  const list = lists.get(key);
  if (list === undefined) {
    lists.set(key, [value]);
  } else {
    list.push(value);
  }
}

/** An empty tag index; its visitor records tags with a stored position. */
const TRIGGER_AREA = "CTriggerAreaComponent";

/**
 * The circle in X and Y round the stored `worldPoints` of `entity`'s trigger area, centred on
 * their bounding box at the entity's height; `undefined` without an area of three points.
 */
export function triggerAreaOf(entity: LayerEntity): TaggedPlace["area"] {
  const area = entity.components.find((chunk) => chunk.className === TRIGGER_AREA);
  const points =
    area === undefined ? [] : chunkFields({ file: entity.layer }, area).vectors("worldPoints");
  if (points.length < 3) return undefined;
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  // Computed, not stored: kept to the centimetre.
  const cm = (metres: number) => Math.round(metres * 100) / 100;
  const x = cm((Math.min(...xs) + Math.max(...xs)) / 2);
  const y = cm((Math.min(...ys) + Math.max(...ys)) / 2);
  const z = decodePosition(entity.transform.position).z;
  const radius = Math.max(...points.map((point) => Math.hypot(point.x - x, point.y - y)));
  return { centre: decodePosition({ x, y, z }), radius: Math.ceil(radius * 100) / 100 };
}

export function createTagIndex(): TagIndex {
  const places = new Map<string, Array<TaggedPlace>>();
  return {
    visitor: (entities) => {
      for (const entity of entities) {
        if (entity.tags.length === 0 || !entity.transform.positionStored) {
          continue;
        }
        const area = triggerAreaOf(entity);
        const place: TaggedPlace = {
          position: decodePosition(entity.transform.position),
          bundle: entity.bundle,
          depotPath: entity.layer,
          chunk: entity.chunk,
          ...(area === undefined ? {} : { area }),
        };
        for (const tag of new Set(entity.tags)) {
          addTo(places, tag, place);
        }
      }
    },
    find: (tag) => (places.get(tag) ?? []).toSorted(byFileChunk),
  };
}

/** A stored `Vector` with a stored, finite X, its Y and Z 0 when not stored. */
function storedPosition(vector: StoredFields | undefined): WorldPosition | undefined {
  const x = vector?.finite("X");
  return vector === undefined || x === undefined
    ? undefined
    : decodePosition({ x, y: vector.finite("Y") ?? 0, z: vector.finite("Z") ?? 0 });
}

/** The chunks of `resource` that `parent`'s `children` point at whose class is `className`, in array order. */
function childrenOf(
  resource: Resource,
  parent: Cr2wChunk,
  className: string,
): ReadonlyArray<Cr2wChunk> {
  return chunkFields(resource, parent)
    .chunks("children")
    .flatMap((index) => {
      const chunk = resource.chunks[index];
      if (chunk === undefined) {
        throw new CorruptInput({
          file: resource.file,
          offset: 0,
          reason: `chunk ${parent.index}: children points at chunk ${index}, which the file does not have`,
        });
      }
      return chunk.className === className ? [chunk] : [];
    });
}

/** `fields`' `title.stringId`. */
const titleOf = (fields: StoredFields): number | undefined =>
  fields.struct("title")?.number("stringId");

/** The value `table` gives the stored `field`, `fallback` when not stored; corrupt input for a value outside it. */
function lookup<T>(
  resource: Resource,
  where: Cr2wChunk,
  fields: StoredFields,
  field: string,
  table: ReadonlyMap<string, T>,
  fallback: T,
): T {
  const stored = fields.string(field);
  if (stored === undefined) {
    return fallback;
  }
  const value = table.get(stored);
  if (value === undefined) {
    throw new CorruptInput({
      file: resource.file,
      offset: 0,
      reason: `chunk ${where.index}: ${field} ${stored} is not one of ${[...table.keys()].join(", ")}`,
    });
  }
  return value;
}

/** The quest `resource` holds, or `undefined` when it is another kind of journal. */
function readJournal(resource: Resource, bundle: string): JournalQuest | undefined {
  const root = resource.chunks[0];
  if (root?.className !== "CJournalResource") {
    return undefined;
  }
  const entry = chunkFields(resource, root).chunk("entry");
  const chunk = entry === undefined ? undefined : resource.chunks[entry];
  if (chunk?.className !== "CJournalQuest") {
    return undefined;
  }
  const quest = chunkFields(resource, chunk);
  const objective = (objectiveChunk: Cr2wChunk): JournalObjective => {
    const fields = chunkFields(resource, objectiveChunk);
    const world = fields.finite("world");
    const count = fields.finite("count");
    if (count !== undefined && !(Number.isInteger(count) && count >= 0)) {
      throw new CorruptInput({
        file: resource.file,
        offset: 0,
        reason: `chunk ${objectiveChunk.index}: count ${count} is not a whole number`,
      });
    }
    return {
      guid: fields.required("guid", fields.string),
      titleStringId: titleOf(fields),
      count,
      mutuallyExclusive: fields.boolean("mutuallyExclusive") ?? false,
      area: world === undefined ? undefined : world - 1,
      pins: childrenOf(resource, objectiveChunk, "CJournalQuestMapPin").map(
        (pinChunk): JournalPin => {
          const pin = chunkFields(resource, pinChunk);
          return {
            tag: pin.string("mapPinID"),
            radius: pin.finite("radius") ?? 0,
            enabledAtStartup: pin.boolean("enabledAtStartup") ?? true,
          };
        },
      ),
    };
  };
  // journalQuestMenu.ws GetDescription: the entries by `order`, then as stored.
  const descriptions = childrenOf(resource, chunk, "CJournalQuestDescriptionGroup")
    .flatMap((group) => childrenOf(resource, group, "CJournalQuestDescriptionEntry"))
    .map((entry) => chunkFields(resource, entry))
    .map((fields) => ({
      order: fields.finite("order") ?? 0,
      stringId: fields.struct("description")?.number("stringId"),
    }))
    .toSorted(Order.mapInput(Order.Number, ({ order }) => order))
    .flatMap(({ stringId }) => (stringId === undefined || stringId === 0 ? [] : [stringId]));
  return {
    guid: quest.required("guid", quest.string),
    bundle,
    depotPath: resource.file,
    baseName: quest.string("baseName") ?? "",
    titleStringId: titleOf(quest),
    descriptionStringIds: descriptions,
    type: lookup(resource, chunk, quest, "type", QUEST_TYPES, "main"),
    expansion: lookup(resource, chunk, quest, "contentType", EXPANSIONS, "base"),
    area: quest.finite("world"),
    phases: childrenOf(resource, chunk, "CJournalQuestPhase").map((phase) =>
      childrenOf(resource, phase, "CJournalQuestObjective").map(objective),
    ),
  };
}

/** The area numbers of `game/world.w2am` and Toussaint's, each to the region that lists its area name. */
function readQuestAreas(
  game: Game,
  regions: ReadonlyArray<RegionSource>,
): ReadonlyMap<number, RegionId> {
  const regionOf = (areaName: string): RegionId | undefined =>
    regions.find((region) => region.areaNames.includes(areaName))?.id;
  const areas = new Map<number, RegionId>();
  for (const record of readAreas(game)) {
    const region = regionOf(record.areaName);
    if (record.source === AREAS_FILE && region !== undefined && !areas.has(record.areaType)) {
      areas.set(record.areaType, region);
    }
  }
  const toussaint = regionOf(BOB_AREA_NAME);
  if (toussaint !== undefined) {
    areas.set(BOB_AREA, toussaint);
  }
  return areas;
}

/**
 * The world folder a timetable action's layer name names, as a list of none
 * or one: in
 * `<layer>;<world path>`, such as `…;levels\novigrad\novigrad` or
 * `…;dlc\bob\data\levels\bob\bob`, the folder that holds the world, as
 * `discoverRegions` takes it from a world file's path. A layer name without a
 * `;` names no world (442 of the actions in build 5.0.0.1145604).
 */
function worldFoldersOf(layerName: string): ReadonlyArray<string> {
  const separator = layerName.indexOf(";");
  if (separator === -1) {
    return [];
  }
  const folder = layerName
    .slice(separator + 1)
    .split(/[\\/]/)
    .at(-2);
  return folder === undefined || folder === "" ? [] : [folder];
}

/** The spawn entries of every `CCommunity` file, by spawn tag. */
function readSpawns(game: Game): ReadonlyMap<string, ReadonlyArray<CommunitySpawn>> {
  const spawns = new Map<string, Array<CommunitySpawn>>();
  for (const { bundle, entry } of game.list(".w2comm")) {
    const resource = parseResource(game.read(entry.path), entry.path);
    const root = resource.chunks[0];
    if (root?.className !== "CCommunity") {
      continue;
    }
    const community = chunkFields(resource, root);
    const worlds = [
      ...new Set(
        community.records("storyPhaseTimetable").flatMap((timetable) =>
          timetable.records("actionCategies").flatMap((category) =>
            category.records("actions").flatMap((action) => {
              const name = action.struct("layerName")?.string("layerName");
              return name === undefined ? [] : worldFoldersOf(name);
            }),
          ),
        ),
      ),
    ].toSorted(Order.String);
    for (const [index, element] of community.records("communityTable").entries()) {
      const positions = element.records("storyPhases").flatMap((phase) => {
        const position = storedPosition(phase.struct("cachedMapPinPosition"));
        return position === undefined ? [] : [position];
      });
      const carriers = new Map<string, Array<number>>();
      for (const [entity, record] of element.records("entities").entries()) {
        for (const tag of new Set(record.strings("entitySpawnTags") ?? []))
          addTo(carriers, tag, entity);
      }
      for (const [tag, entities] of carriers) {
        addTo(spawns, tag, {
          bundle,
          depotPath: entry.path,
          entry: index,
          worlds,
          positions,
          entities,
        });
      }
    }
  }
  return new Map([...spawns].map(([tag, list]) => [tag, list.toSorted(bySpawn)]));
}

/** The records of each `.w2qm` file that `regions` name. */
function readQuestPins(
  game: Game,
  regions: ReadonlyArray<RegionSource>,
): ReadonlyMap<string, ReadonlyArray<CookedQuestPin>> {
  const files = new Set(regions.flatMap((region) => region.questPinFiles));
  return new Map(
    [...files].map((path) => {
      const { bundle, bytes } = game.load(path);
      const records = rootFields(parseResource(bytes, path), QUEST_PINS_CLASS)
        .records("mappinsInfo")
        .map((record, index): CookedQuestPin => ({
          tag: record.required("tag", record.string),
          bundle,
          depotPath: path,
          index,
          positions: record.vectors("positions").map((point) => decodePosition(point)),
        }));
      return [path, records] as const;
    }),
  );
}

/**
 * The quest journals, area numbers, community spawns, cooked quest pins and
 * start markers of `game`, read once for every region of `regions`. A journal
 * file that holds no `CJournalQuest` is passed over; a value of the wrong
 * type, a quest type or content type outside the known ones and a child that
 * is not a chunk of the file are corrupt input for that file.
 */
export function readQuestSources(game: Game, regions: ReadonlyArray<RegionSource>): QuestSources {
  const journals = game.list(".journal").flatMap(({ bundle, entry }) => {
    const quest = readJournal(parseResource(game.read(entry.path), entry.path), bundle);
    return quest === undefined ? [] : [quest];
  });
  const guids = new Set(journals.map((journal) => journal.guid));
  const codes = new Map(
    journals.map((journal) => [
      journal.guid,
      [
        ...new Set(
          [journal.baseName, posix.basename(journal.depotPath)].flatMap(
            (name) => questCode(name) ?? [],
          ),
        ),
      ],
    ]),
  );
  const graphs = readQuestGraphs(game);
  const spawns = readSpawns(game);
  const located = new Set(
    journals.flatMap((journal) => (journal.area === undefined ? [] : [journal.guid])),
  );
  const starts = readStartMarkers(game, guids, graphs, codes, located);
  const walks = readStartWalks(graphs, guids, codes);
  const setters = readPhaseSetters(graphs);
  const phases = new Map<string, StoryPhaseRef>();
  const tags = new Set<string>();
  const givenAt = (block: GraphRef, tag: string): void => {
    const spawned = spawns.get(tag);
    if (spawned === undefined) return;
    tags.add(tag);
    const phase = storyPhaseBefore(
      graphs,
      setters,
      block,
      new Set(spawned.map((s) => s.depotPath)),
    );
    if (phase !== undefined) phases.set(startKey(block, tag), phase);
  };
  for (const marker of starts.markers) {
    if (marker.marker === "quest-available") givenAt(marker, marker.tag);
  }
  for (const walk of walks.values()) {
    for (const clue of walk.clues) {
      if (clue.kind === "conversation") for (const tag of clue.tags) givenAt(clue.block, tag);
    }
  }
  return {
    journals: journals.toSorted(byGuid),
    areas: readQuestAreas(game, regions),
    spawns,
    questPins: readQuestPins(game, regions),
    starts,
    levels: readQuestLevels(game),
    walks,
    steps: readActivationSteps(graphs, guids),
    objectiveSteps: readObjectiveSteps(graphs, guids, objectiveOwners(journals)),
    phases,
    givers: readGivers(game, spawns, tags),
    playing: playingQuests(graphs, guids),
  };
}

/** Each objective GUID that one journal alone holds, to that journal's GUID. */
function objectiveOwners(journals: ReadonlyArray<JournalQuest>): ReadonlyMap<string, string> {
  const owners = new Map<string, string | undefined>();
  for (const journal of journals) {
    for (const objective of journal.phases.flat()) {
      owners.set(objective.guid, owners.has(objective.guid) ? undefined : journal.guid);
    }
  }
  return new Map(
    [...owners].flatMap(([guid, owner]) => (owner === undefined ? [] : [[guid, owner]])),
  );
}

/** The key of the story phase of the giver `tag` at `block`. */
export const startKey = (block: Pick<GraphRef, "depotPath" | "chunk">, tag: string): string =>
  `${block.depotPath}#${block.chunk}\u0000${tag}`;

/**
 * The community entities that carry one of `tags`, as merchant sources whose
 * templates stand in for merchant templates, so the merchants resolver places
 * them (docs/data-sources.md, Quests, part Where a quest starts).
 */
function readGivers(
  game: Game,
  spawns: ReadonlyMap<string, ReadonlyArray<CommunitySpawn>>,
  tags: ReadonlySet<string>,
): MerchantSources {
  const carriers = new Set(
    [...tags].flatMap((tag) =>
      (spawns.get(tag) ?? []).flatMap((spawn) =>
        spawn.entities.map((entity) => `${spawn.depotPath}#${spawn.entry}#${entity}`),
      ),
    ),
  );
  const files = new Set(
    [...tags].flatMap((tag) => (spawns.get(tag) ?? []).map((s) => s.depotPath)),
  );
  const templates = new Map<string, MerchantTemplate>();
  for (const path of files) {
    const resource = parseResource(game.read(path), path);
    const root = resource.chunks[0];
    if (root?.className !== "CCommunity") continue;
    for (const [index, element] of chunkFields(resource, root)
      .records("communityTable")
      .entries()) {
      for (const [entity, record] of element.records("entities").entries()) {
        const template = record.importPath("entityTemplate");
        if (template !== undefined && carriers.has(`${path}#${index}#${entity}`)) {
          templates.set(template, giverTemplate(template));
        }
      }
    }
  }
  const communities = readCommunityMerchants(game, (template) => templates.has(template)).filter(
    ({ source }) => carriers.has(`${source.depotPath}#${source.entry}#${source.entity}`),
  );
  return {
    templates,
    trees: new Set(),
    communities,
    inScenes: new Set(),
    inQuestGraphs: new Set(),
  };
}

/** A quest giver's template in the shape of a merchant's; only its path is read. */
const giverTemplate = (path: string): MerchantTemplate => ({
  path,
  pinType: "",
  pinTypes: [""],
  craftsman: [],
  stock: [],
  funds: "Avg",
  displayName: undefined,
});

/** Counts of found, emitted and skipped by reason, for one family. */
class Tally {
  found = 0;
  emitted = 0;
  readonly #skipped = new Map<string, number>();

  skip(reason: string, count = 1): void {
    if (count > 0) {
      this.#skipped.set(reason, (this.#skipped.get(reason) ?? 0) + count);
    }
  }

  /** The row of `family`, with the reasons skipped sorted and none whose count is 0. */
  row(family: string, region: RegionId | undefined): SourceCount {
    return {
      family,
      ...(region === undefined ? {} : { region }),
      found: this.found,
      emitted: this.emitted,
      skipped: [...this.#skipped].toSorted(byKey).map(([reason, count]) => ({ reason, count })),
    };
  }
}

/**
 * Each objective's place in play order (docs/data-sources.md, Objective play order): by the
 * graph's depths, then the objectives the graph never reaches in journal order: a guess placed
 * late cannot pull a late step forward. `ranks` is undefined when the graph reaches none.
 */
export function playOrderOf(
  steps: ReadonlyMap<string, number> | undefined,
  guids: ReadonlyArray<string>,
): {
  readonly reached: number;
  readonly ranks: ReadonlyArray<number> | undefined;
  readonly unreached: ReadonlyArray<boolean>;
} {
  const depths = guids.map((guid) => steps?.get(guid));
  const reached = depths.filter((depth) => depth !== undefined).length;
  const keys = depths.map((depth, order) => ({ key: depth ?? Infinity, order }));
  // With none reached the journal's order stands whole, so no objective is singled out.
  const unreached = depths.map((depth) => reached > 0 && depth === undefined);
  if (reached === 0) return { reached, ranks: undefined, unreached };
  const ranks = Array.from({ length: guids.length }, () => 0);
  keys
    .toSorted((a, b) => a.key - b.key || a.order - b.order)
    .forEach(({ order }, rank) => {
      ranks[order] = rank;
    });
  return { reached, ranks, unreached };
}

/** One tally per quest family. */
class QuestTallies {
  readonly quests = new Tally();
  readonly objectives = new Tally();
  readonly pins = new Tally();

  /** Counts `quest`, its objectives and its pins as found, and all of them as skipped for `reason`. */
  skipQuest(quest: JournalQuest, reason: string): void {
    const objectives = quest.phases.flat();
    const pins = pinCount(objectives);
    this.quests.found++;
    this.objectives.found += objectives.length;
    this.pins.found += pins;
    this.quests.skip(reason);
    this.objectives.skip(reason, objectives.length);
    this.pins.skip(reason, pins);
  }

  /** The rows of the families `quests`, `quest-objectives` and `quest-pins`, in that order. */
  rows(region: RegionId | undefined): ReadonlyArray<SourceCount> {
    return [
      this.quests.row("quests", region),
      this.objectives.row("quest-objectives", region),
      this.pins.row("quest-pins", region),
    ];
  }
}

const pinCount = (objectives: ReadonlyArray<JournalObjective>): number =>
  objectives.reduce((sum, entry) => sum + entry.pins.length, 0);

/** Why a pin gave no location the map can show; `undefined` when it gave one. */
type PinSkip =
  | "no-tag"
  | "other-region"
  | "not-found"
  | "mobile-other-world"
  | "mobile-no-position"
  | undefined;

/** The locations of a pin and why it counts as skipped, if it does. */
interface Located {
  readonly locations: ReadonlyArray<DirectLocation>;
  readonly skip: PinSkip;
}

/**
 * The quest index of `region`: its quests, each with its listed objectives and
 * their locations, joined by the rules of `docs/data-sources.md`, section
 * Quests, part The join to the world, and the starts its start markers give;
 * with the three coverage rows of the region and the references left unresolved.
 */
export function resolveQuests(
  region: RegionSource,
  input: QuestStageInput,
  english: StringTable,
): ResolvedQuests {
  const { sources, places, features, floorAt } = input;
  const tallies = new QuestTallies();
  const { quests, objectives, pins } = tallies;
  const questOrder = new Tally();
  const objectiveOrder = new Tally();
  const unresolved: Array<UnresolvedRow> = [];
  const listed = (id: number | undefined): id is number =>
    id !== undefined && english.strings.has(id);

  const regionPins = new Map<string, Array<CookedQuestPin>>();
  for (const file of region.questPinFiles) {
    for (const record of sources.questPins.get(file) ?? []) {
      addTo(regionPins, record.tag, record);
    }
  }
  const featureAt = (position: WorldPosition) => {
    const near = features.filter(
      (feature) =>
        Math.abs(feature.position.x - position.x) <= 0.01 &&
        Math.abs(feature.position.y - position.y) <= 0.01 &&
        Math.abs(feature.position.z - position.z) <= 0.01,
    );
    return near.length === 1 ? near[0]?.id : undefined;
  };
  const floorOf = (position: WorldPosition): { readonly floorId?: FloorId } => {
    const floorId = floorAt?.(position);
    return floorId === undefined ? {} : { floorId };
  };
  const placed = (
    tag: string,
    radius: number,
    position: WorldPosition,
    evidence: QuestEvidence,
  ): DirectLocation => {
    if (radius > 0) {
      return {
        _tag: "SearchArea",
        tag,
        centre: position,
        radius: decodeMetres(radius),
        ...floorOf(position),
        evidence,
      };
    }
    const featureId = featureAt(position);
    return {
      _tag: "Point",
      tag,
      position,
      ...(featureId === undefined ? {} : { featureId }),
      ...floorOf(position),
      evidence,
    };
  };

  /** The pin table from its third row on: the locations of `tag` in the world, and why it counts as skipped, if it does. */
  const locateTag = (tag: string, radius: number): Located => {
    const found = places.find(tag);
    if (found.length > 0) {
      return {
        locations: distinctPositions(found, (place) => place.position).map(([position, place]) =>
          placed(tag, radius, position, {
            join: "layer-entity",
            bundle: place.bundle,
            depotPath: place.depotPath,
            index: place.chunk,
          }),
        ),
        skip: undefined,
      };
    }
    const cooked = (regionPins.get(tag) ?? []).flatMap((record) =>
      record.positions.map((position) => ({ position, record })),
    );
    if (cooked.length > 0) {
      return {
        locations: distinctPositions(cooked, (entry) => entry.position).map(
          ([position, { record }]) =>
            placed(tag, radius, position, {
              join: "cooked-quest-pin",
              bundle: record.bundle,
              depotPath: record.depotPath,
              index: record.index,
            }),
        ),
        skip: undefined,
      };
    }
    const spawns = sources.spawns.get(tag) ?? [];
    if (spawns.length > 0) {
      const known = distinctPositions(
        spawns
          .filter((spawn) => spawn.worlds.every((world) => region.worldDirs.includes(world)))
          .flatMap((spawn) => spawn.positions),
        (position) => position,
      ).map(([position]) => position);
      return {
        locations: [
          {
            _tag: "MobileTarget",
            entityTag: tag,
            knownPositions: known,
            evidence: spawns.map((spawn) => ({
              join: "community",
              bundle: spawn.bundle,
              depotPath: spawn.depotPath,
              index: spawn.entry,
            })),
          },
        ],
        skip:
          known.length > 0
            ? undefined
            : spawns.some((spawn) => spawn.positions.length > 0)
              ? "mobile-other-world"
              : "mobile-no-position",
      };
    }
    return { locations: [{ _tag: "Unresolved", tag, reason: "not-found" }], skip: "not-found" };
  };

  /** The locations of `pin` and why it counts as skipped, if it does. */
  const locate = (pin: JournalPin, objective: JournalObjective): Located => {
    const { tag, radius } = pin;
    if (tag === undefined) {
      return { locations: [{ _tag: "Unresolved", reason: "no-tag" }], skip: "no-tag" };
    }
    if (objective.area !== undefined && sources.areas.get(objective.area) !== region.id) {
      return {
        locations: [{ _tag: "Unresolved", tag, reason: "other-region" }],
        skip: "other-region",
      };
    }
    return locateTag(tag, radius);
  };

  const markersOf = new Map<string, Array<StartMarker>>();
  for (const marker of sources.starts.markers) {
    addTo(markersOf, marker.quest, marker);
  }
  const graphOfRef = (block: GraphRef) => ({
    bundle: block.bundle,
    depotPath: block.depotPath,
    index: block.chunk,
  });

  /**
   * A spawned quest giver placed by the merchants resolver: the community
   * story phase the quest graph activates before `block`, or failing that the
   * merchants' default phase (docs/data-sources.md, Quests, part Where a quest
   * starts). `undefined` when the tag is no community spawn tag or no phase
   * places it in this region.
   */
  const placeGiver = (
    tag: string,
    block: GraphRef,
  ): Pick<QuestStart, "location" | "phase"> | undefined => {
    const spawns = sources.spawns.get(tag) ?? [];
    const carried = new Set(
      spawns.flatMap((spawn) =>
        spawn.entities.map((e) => `${spawn.depotPath}#${spawn.entry}#${e}`),
      ),
    );
    const candidates = sources.givers.communities.filter(({ source }) =>
      carried.has(`${source.depotPath}#${source.entry}#${source.entity}`),
    );
    if (candidates.length === 0) return undefined;
    const resolve = (communities: ReadonlyArray<CommunityMerchant>) => {
      if (communities.length === 0) return undefined;
      const [merchant] = resolveMerchants(
        region,
        {
          sources: { ...sources.givers, communities },
          encounters: [],
          places,
          layerPoints: input.givers?.layerPoints ?? new Map(),
          interiors: undefined,
          hidden: input.givers?.hidden ?? [],
        },
        { useString: () => undefined, useKey: () => undefined },
      ).file.merchants;
      const { location } = merchant ?? {};
      return merchant === undefined || location === undefined
        ? undefined
        : location._tag === "ActionPoint" || location._tag === "Cached"
          ? { merchant, position: location.position }
          : undefined;
    };
    const setter = sources.phases.get(startKey(block, tag));
    const named = (phase: CommunityMerchant["phases"][number], exact: boolean): boolean =>
      setter !== undefined &&
      phase.names.some((name) =>
        exact ? name === setter.phase : name.toLowerCase() === setter.phase.toLowerCase(),
      );
    const ofSetter = (exact: boolean) =>
      candidates
        .filter(({ source }) => source.depotPath === setter?.community)
        .map((community) => ({
          ...community,
          phases: community.phases.filter((phase) => named(phase, exact)),
        }))
        .filter((community) => community.phases.length > 0);
    const bySetter =
      setter === undefined ? undefined : (resolve(ofSetter(true)) ?? resolve(ofSetter(false)));
    const placed = bySetter ?? resolve(candidates);
    if (placed === undefined) return undefined;
    const { merchant, position } = placed;
    const phaseName =
      bySetter !== undefined && setter !== undefined
        ? setter.phase
        : (merchant.conditions.find((condition) => condition._tag === "StoryPhase")?.phase ?? "");
    const { source } = merchant;
    return {
      location: {
        _tag: "Point",
        tag,
        position,
        ...floorOf(position),
        evidence: {
          join: "community-phase",
          bundle: source.bundle,
          depotPath: source.depotPath,
          index: source._tag === "Community" ? source.entry : source.chunk,
        },
      },
      phase: {
        name: phaseName,
        rule: bySetter !== undefined ? "graph-setter" : "community-default",
        ...(bySetter !== undefined && setter !== undefined
          ? { setter: graphOfRef(setter.setter) }
          : {}),
      },
    };
  };

  /**
   * The starts of the quest `guid`: its markers in order, the first of each
   * marker kind and tag, each located as a point pin enabled at startup, a
   * spawned quest giver by `placeGiver` where it places one; a marker gives
   * one start per location.
   */
  const startsOf = (guid: string): ReadonlyArray<QuestStart> => {
    const seen = new Set<string>();
    return (markersOf.get(guid) ?? []).flatMap((marker) => {
      const key = `${marker.marker}:${marker.tag}`;
      if (seen.has(key)) {
        return [];
      }
      seen.add(key);
      const graph = graphOfRef(marker);
      const marked = {
        ...(marker.pin === undefined ? {} : { pin: marker.pin }),
        ...(marker.attribution === undefined ? {} : { attribution: marker.attribution }),
      };
      const giver =
        marker.marker === "quest-available" ? placeGiver(marker.tag, marker) : undefined;
      if (giver !== undefined) {
        return [{ marker: marker.marker, graph, ...giver, ...marked }];
      }
      const { locations, skip } = locateTag(marker.tag, 0);
      if (skip !== undefined) {
        unresolved.push({ kind: "quest-start", reference: `${guid}#${marker.tag}`, reason: skip });
      }
      return locations.map((location): QuestStart => ({
        marker: marker.marker,
        graph,
        location,
        ...marked,
      }));
    });
  };

  const placedStart = (location: QuestLocation): boolean =>
    location._tag === "Point" ||
    location._tag === "SearchArea" ||
    (location._tag === "MobileTarget" && location.knownPositions.length > 0) ||
    (location._tag === "ConditionalTarget" && placedStart(location.target));

  /** The containers of the region that always hold `item`, as points, each item read once. */
  const holders = new Map<string, ReadonlyArray<DirectLocation>>();
  const containersWith = (item: string): ReadonlyArray<DirectLocation> => {
    const known = holders.get(item);
    if (known !== undefined) return known;
    const found = holdersOf(item);
    holders.set(item, found);
    return found;
  };
  const holdersOf = (item: string): ReadonlyArray<DirectLocation> => {
    const { placements = [], loot } = input.containers ?? {};
    if (loot === undefined) return [];
    const holding = placements.filter((placement) =>
      guaranteedEntries(placement.template, placement.pick ?? placement.template.pick, loot).some(
        (entry) => entry.item === item,
      ),
    );
    return distinctPositions(holding, (placement) => placement.position).map(
      ([position, placement]) =>
        placed(item, 0, position, {
          join: "container",
          bundle: placement.bundle,
          depotPath: placement.layer,
          index: placement.chunk,
        }),
    );
  };

  /**
   * The starts the blocks before the quest's first activation give
   * (`QuestWalk`), for a quest that is not a main quest and has no marker
   * placed in the region: a readable at the containers that always hold it, a
   * trigger area at its placed entity, a conversation at its actor, the first
   * of each kind and tag.
   */
  const clueStartsOf = (journal: JournalQuest, markers: ReadonlyArray<QuestStart>) => {
    if (journal.type === "main" || markers.some((start) => placedStart(start.location))) return [];
    const seen = new Set<string>();
    const clues = sources.walks.get(journal.guid)?.clues ?? [];
    return preferBooks(clues, (item) => containersWith(item).length > 0).flatMap(
      (clue): ReadonlyArray<QuestStart> => {
        const graph = graphOfRef(clue.block);
        const names =
          clue.kind === "readable"
            ? [clue.item]
            : clue.kind === "trigger-area"
              ? [clue.tag]
              : clue.tags;
        return names.flatMap((name): ReadonlyArray<QuestStart> => {
          const key = `${clue.kind}:${name}`;
          if (seen.has(key)) return [];
          seen.add(key);
          if (clue.kind === "readable") {
            return containersWith(name).map((location) => ({ marker: clue.kind, graph, location }));
          }
          const giver = clue.kind === "conversation" ? placeGiver(name, clue.block) : undefined;
          if (giver !== undefined) return [{ marker: clue.kind, graph, ...giver }];
          const found = places.find(name);
          return distinctPositions(found, (place) => place.position).map(([position, place]) => {
            // A trigger area is drawn as the circle round it: the quest starts anywhere inside.
            const area = clue.kind === "trigger-area" ? place.area : undefined;
            return {
              marker: clue.kind,
              graph,
              location: placed(name, area?.radius ?? 0, area?.centre ?? position, {
                join: "layer-entity",
                bundle: place.bundle,
                depotPath: place.depotPath,
                index: place.chunk,
              }),
            };
          });
        });
      },
    );
  };

  const journalsByGuid = new Map(sources.journals.map((journal) => [journal.guid, journal]));
  const followers = new Map<string, number>();
  for (const walk of sources.walks.values()) {
    for (const { quest } of walk.after) followers.set(quest, (followers.get(quest) ?? 0) + 1);
  }
  /**
   * The quests whose success the graph shows before this one, with a title
   * the tables have; a quest that is not a main quest leaves out a content
   * gate, a predecessor of more than `MAX_FOLLOWERS` quests.
   */
  const afterOf = (journal: JournalQuest) =>
    (sources.walks.get(journal.guid)?.after ?? []).flatMap(({ quest }) => {
      const title = journalsByGuid.get(quest)?.titleStringId;
      const gate = journal.type !== "main" && (followers.get(quest) ?? 0) > MAX_FOLLOWERS;
      const text = listed(title) ? english.strings.get(title)?.trim() : undefined;
      // Two journals of one title, such as "Wine Wars: Belgaard", are one quest to the reader.
      const own = listed(journal.titleStringId)
        ? english.strings.get(journal.titleStringId)?.trim()
        : undefined;
      return !gate && listed(title) && text !== "" && text !== own
        ? [{ quest: decodeQuestId(quest), titleStringId: decodeStringId(String(title)) }]
        : [];
    });

  // The journals of its own title whose success the graph shows before this one: its earlier parts.
  const earlierParts = (journal: JournalQuest): ReadonlySet<string> => {
    const own = listed(journal.titleStringId)
      ? english.strings.get(journal.titleStringId)?.trim()
      : undefined;
    return new Set(
      (sources.walks.get(journal.guid)?.after ?? []).flatMap(({ quest }) => {
        const title = journalsByGuid.get(quest)?.titleStringId;
        const text = listed(title) ? english.strings.get(title)?.trim() : undefined;
        return own !== undefined && text === own ? [quest] : [];
      }),
    );
  };

  // The level a quest without one sorts by, through its chain in every region (docs/data-sources.md,
  // Chain level).
  const chained = chainLevels(
    sources.journals
      .filter((journal) => listed(journal.titleStringId))
      .map((journal) => ({
        id: journal.guid,
        level: sources.levels.get(journal.baseName),
        after: [...afterOf(journal).map(({ quest }) => String(quest)), ...earlierParts(journal)],
      })),
  );

  const listedQuests: Array<Quest> = [];
  for (const journal of sources.journals) {
    if (journal.area === undefined || sources.areas.get(journal.area) !== region.id) {
      continue;
    }
    const all = journal.phases.flat();
    quests.found++;
    objectives.found += all.length;
    pins.found += pinCount(all);
    if (!listed(journal.titleStringId)) {
      quests.skip("no-title");
      objectives.skip("quest-no-title", all.length);
      pins.skip("objective-not-listed", pinCount(all));
      unresolved.push({ kind: "quest", reference: journal.depotPath, reason: "no-title" });
      continue;
    }
    quests.emitted++;
    const questObjectives: Array<QuestObjective> = [];
    const objectiveGuids: Array<string> = [];
    let stage = 0;
    for (const phase of journal.phases) {
      let branch = 0;
      let phaseListed = false;
      for (const objective of phase) {
        if (!listed(objective.titleStringId)) {
          objectives.skip("no-text");
          pins.skip("objective-not-listed", objective.pins.length);
          continue;
        }
        objectives.emitted++;
        phaseListed = true;
        const id = decodeObjectiveId(`${journal.guid}/${objective.guid}`);
        const locations: Array<QuestLocation> =
          objective.pins.length === 0 ? [{ _tag: "Unresolved", reason: "no-map-pin" }] : [];
        for (const pin of objective.pins) {
          const { locations: direct, skip } = locate(pin, objective);
          if (skip === undefined) {
            pins.emitted++;
          } else {
            pins.skip(skip);
          }
          for (const location of direct) {
            if (location._tag === "Unresolved") {
              unresolved.push({
                kind: "quest-pin",
                reference: `${id}#${location.tag ?? ""}`,
                reason: location.reason,
              });
            }
            locations.push(
              pin.enabledAtStartup
                ? location
                : { _tag: "ConditionalTarget", condition: "disabled-at-start", target: location },
            );
          }
        }
        objectiveGuids.push(objective.guid);
        questObjectives.push({
          id,
          order: questObjectives.length,
          stage,
          ...(objective.mutuallyExclusive ? { branch: ++branch } : {}),
          textStringId: decodeStringId(String(objective.titleStringId)),
          ...(objective.count === undefined ? {} : { count: objective.count }),
          locations,
        });
      }
      if (phaseListed) {
        stage++;
      }
    }
    const played = playOrderOf(sources.objectiveSteps?.get(journal.guid), objectiveGuids);
    objectiveOrder.found += questObjectives.length;
    objectiveOrder.emitted += played.reached;
    if (played.reached < questObjectives.length) {
      objectiveOrder.skip("not-reached-by-graph", questObjectives.length - played.reached);
    }
    questOrder.found++;
    if (questObjectives.length === 0) questOrder.skip("no-objectives");
    else if (played.reached === questObjectives.length) questOrder.emitted++;
    else questOrder.skip(played.reached === 0 ? "journal-order" : "partly-journal-order");
    const orderedObjectives =
      played.ranks === undefined
        ? questObjectives
        : questObjectives.map((objective, index) => ({
            ...objective,
            playOrder: played.ranks?.[index] ?? index,
            ...(played.unreached[index] === true ? { orderUnknown: true as const } : {}),
          }));
    const markerStarts = startsOf(journal.guid);
    const starts = [...markerStarts, ...clueStartsOf(journal, markerStarts)];
    const after = afterOf(journal);
    const [firstAfter, ...moreAfter] = after;
    const level = sources.levels.get(journal.baseName);
    const chainLevel = level === undefined ? chained.get(journal.guid) : undefined;
    const [firstDescription, ...moreDescriptions] = journal.descriptionStringIds
      .filter(listed)
      .map((id) => decodeStringId(String(id)));
    listedQuests.push({
      id: decodeQuestId(journal.guid),
      type: journal.type,
      titleStringId: decodeStringId(String(journal.titleStringId)),
      expansion: journal.expansion,
      journal: { bundle: journal.bundle, depotPath: journal.depotPath },
      starts,
      objectives: orderedObjectives,
      ...(firstAfter === undefined ? {} : { after: [firstAfter, ...moreAfter] }),
      ...(level === undefined ? {} : { level }),
      ...(chainLevel === undefined ? {} : { chainLevel }),
      ...(firstDescription === undefined
        ? {}
        : { descriptionStringIds: [firstDescription, ...moreDescriptions] }),
    });
  }

  // Same-titled quests are parts, in story order: an earlier part's success leads to a later one,
  // else the graph activates the earlier part sooner after its start block.
  const byTitle = new Map<string, Array<Quest>>();
  for (const quest of listedQuests) {
    const text = english.strings.get(Number(quest.titleStringId))?.trim() ?? quest.titleStringId;
    byTitle.set(text, [...(byTitle.get(text) ?? []), quest]);
  }
  const parts = new Map<string, number>();
  for (const group of byTitle.values()) {
    if (group.length < 2) continue;
    const step = (quest: Quest) => sources.steps?.get(quest.id) ?? Number.MAX_SAFE_INTEGER;
    const earlier = (quest: Quest) => {
      const journal = journalsByGuid.get(quest.id);
      return journal === undefined ? new Set<string>() : earlierParts(journal);
    };
    const ordered = group.toSorted(
      (a, b) =>
        (earlier(b).has(a.id) ? -1 : earlier(a).has(b.id) ? 1 : 0) ||
        step(a) - step(b) ||
        Order.String(a.id, b.id),
    );
    ordered.forEach((quest, index) => parts.set(quest.id, index + 1));
  }
  const numbered = listedQuests.map((quest) => {
    const part = parts.get(quest.id);
    return part === undefined ? quest : { ...quest, part };
  });

  // Which listed quests the map can show a start for, and why the others have none.
  const starts = new Tally();
  for (const quest of listedQuests) {
    starts.found++;
    if (quest.starts.some(({ location }) => placedStart(location))) starts.emitted++;
    else if (quest.type !== "main") starts.skip("no start found");
    else
      starts.skip(
        quest.after === undefined
          ? "main, no earlier quest found"
          : "main, starts after another quest",
      );
  }
  return {
    index: { region: region.id, quests: numbered },
    rows: [
      ...tallies.rows(region.id),
      starts.row("quest-starts-placed", region.id),
      questOrder.row("quest-play-order", region.id),
      objectiveOrder.row("quest-objective-play-order", region.id),
    ],
    unresolved,
  };
}

// An off-map location stays in the index; its coverage row makes it visible in the report.
export function outsideMap(
  index: QuestIndex,
  bounds: RegionManifest["bounds"],
): ReadonlyArray<UnresolvedRow> {
  const outside = ({ x, y }: WorldPosition): boolean =>
    x < bounds.minX || x > bounds.maxX || y < bounds.minY || y > bounds.maxY;
  const placed = (location: QuestLocation): { tag: string; positions: Array<WorldPosition> } => {
    switch (location._tag) {
      case "Point":
        return { tag: location.tag, positions: [location.position] };
      case "SearchArea":
        return { tag: location.tag, positions: [location.centre] };
      case "MobileTarget":
        return { tag: location.entityTag, positions: [...location.knownPositions] };
      case "Unresolved":
        return { tag: location.tag ?? "", positions: [] };
      case "ConditionalTarget":
        return placed(location.target);
    }
  };
  const rows = (owner: string, locations: ReadonlyArray<QuestLocation>) =>
    locations.flatMap((location): ReadonlyArray<UnresolvedRow> => {
      const { tag, positions } = placed(location);
      return positions.some(outside)
        ? [{ kind: "quest-outside-map", reference: `${owner}#${tag}`, reason: "outside-bounds" }]
        : [];
    });
  return index.quests.flatMap((quest) => [
    ...rows(
      quest.id,
      quest.starts.map(({ location }) => location),
    ),
    ...quest.objectives.flatMap((objective) => rows(objective.id, objective.locations)),
  ]);
}

/**
 * The quest stage of a detail region: `resolveQuests` with the run's English
 * table, the titles, objective texts and descriptions marked for the strings
 * file, the level label when a quest has a level, the `quest-levels` row, the rows
 * and unresolved references added to the coverage, the locations outside
 * `bounds` reported by `outsideMap`, and the index written as
 * `quests.<hash>.json` into `regionDir`. Returns the file name and the number of quests.
 */
export function buildQuests(
  context: ExtractContext,
  region: RegionSource,
  regionDir: string,
  input: QuestStageInput,
  bounds: RegionManifest["bounds"],
): { readonly file: string; readonly quests: number } {
  const resolved = resolveQuests(region, input, context.english);
  const { rows, unresolved } = resolved;
  for (const quest of resolved.index.quests) {
    context.useString(Number(quest.titleStringId));
    for (const objective of quest.objectives) {
      context.useString(Number(objective.textStringId));
    }
    for (const id of quest.descriptionStringIds ?? []) {
      context.useString(Number(id));
    }
    // A predecessor can be a quest that no detail region lists.
    for (const { titleStringId } of quest.after ?? []) {
      context.useString(Number(titleStringId));
    }
  }
  const levelled = resolved.index.quests.filter((quest) => quest.level !== undefined).length;
  context.coverage.source({
    family: "quest-levels",
    region: region.id,
    found: resolved.index.quests.length,
    emitted: levelled,
    skipped: [
      { reason: "no level above 1 in the tables", count: resolved.index.quests.length - levelled },
    ],
  });
  const levelLabel = levelled === 0 ? undefined : context.useKey(LEVEL_LABEL_KEY);
  const index: QuestIndex =
    levelLabel === undefined
      ? resolved.index
      : { ...resolved.index, levelLabelStringId: levelLabel };
  for (const row of rows) {
    context.coverage.source(row);
  }
  for (const row of [...unresolved, ...outsideMap(index, bounds)]) {
    context.coverage.unresolved(row);
  }
  return {
    file: writeHashed(regionDir, "quests", "json", stableJson(encodeQuestIndex(index))),
    quests: index.quests.length,
  };
}

/** The quest rows of a region outside the detail regions: everything skipped as `region-not-extracted`. */
export function skipQuests(
  context: ExtractContext,
  region: RegionSource,
  sources: QuestSources,
): void {
  const tallies = new QuestTallies();
  for (const quest of sources.journals) {
    if (quest.area !== undefined && sources.areas.get(quest.area) === region.id) {
      tallies.skipQuest(quest, "region-not-extracted");
    }
  }
  for (const row of tallies.rows(region.id)) {
    context.coverage.source(row);
  }
}

/**
 * The quest rows, without a region, of the quests no region takes: those that
 * store no world (`no-world`) and those whose area no region lists
 * (`unknown-area`), with one unresolved reference per quest; and the row of
 * the start markers, with one unresolved reference per marker given no quest.
 */
export function reportQuestsWithoutRegion(context: ExtractContext, sources: QuestSources): void {
  const starts = new Tally();
  starts.found = sources.starts.markers.length + sources.starts.unattributed.length;
  starts.emitted = sources.starts.markers.length;
  for (const marker of sources.starts.unattributed) {
    starts.skip(marker.reason);
    context.coverage.unresolved({
      kind: "quest-start",
      reference: `${marker.depotPath}#${marker.chunk}`,
      reason: marker.reason,
    });
  }
  context.coverage.source(starts.row("quest-starts", undefined));
  const tallies = new QuestTallies();
  for (const quest of sources.journals) {
    const reason =
      quest.area === undefined
        ? "no-world"
        : sources.areas.has(quest.area)
          ? undefined
          : "unknown-area";
    if (reason !== undefined) {
      tallies.skipQuest(quest, reason);
      context.coverage.unresolved({ kind: "quest", reference: quest.depotPath, reason });
    }
  }
  for (const row of tallies.rows(undefined)) {
    context.coverage.source(row);
  }
}
