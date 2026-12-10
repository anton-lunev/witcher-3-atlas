import { Order, Schema } from "effect";
import {
  type DirectLocation,
  type Expansion,
  type Feature,
  type FloorId,
  type InteriorIndex,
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
import { locateFloor } from "../../src/interiors/model.ts";
import { writeHashed } from "../hash.ts";
import { type Cr2wChunk, type Resource, parseResource } from "./cr2w.ts";
import { CorruptInput } from "./errors.ts";
import type { Game } from "./game.ts";
import { byKey, stableJson } from "./json.ts";
import type { LayerVisitor } from "./layers.ts";
import type { StringTable } from "./locales.ts";
import { readQuestLevels } from "./quest-levels.ts";
import { type StartMarker, type StartScan, byFileChunk, readStartMarkers } from "./quest-starts.ts";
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
}

/** What the quest stage of one detail region joins the journals with. */
export interface QuestStageInput {
  readonly sources: QuestSources;
  readonly places: TagIndex;
  readonly features: ReadonlyArray<Feature>;
  readonly interiors: InteriorIndex | undefined;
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

/** The floor of `interiors` that holds `position`, as the app picks it. */
export function floorAt(interiors: InteriorIndex, position: WorldPosition): FloorId | undefined {
  return locateFloor(interiors, position)?.id;
}

/** An empty tag index; its visitor records tags with a stored position. */
export function createTagIndex(): TagIndex {
  const places = new Map<string, Array<TaggedPlace>>();
  return {
    visitor: (entities) => {
      for (const entity of entities) {
        if (entity.tags.length === 0 || !entity.transform.positionStored) {
          continue;
        }
        const place: TaggedPlace = {
          position: decodePosition(entity.transform.position),
          bundle: entity.bundle,
          depotPath: entity.layer,
          chunk: entity.chunk,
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
      const spawn: CommunitySpawn = {
        bundle,
        depotPath: entry.path,
        entry: index,
        worlds,
        positions: element.records("storyPhases").flatMap((phase) => {
          const position = storedPosition(phase.struct("cachedMapPinPosition"));
          return position === undefined ? [] : [position];
        }),
      };
      const tags = new Set(
        element.records("entities").flatMap((entity) => entity.strings("entitySpawnTags") ?? []),
      );
      for (const tag of tags) {
        addTo(spawns, tag, spawn);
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
  return {
    journals: journals.toSorted(byGuid),
    areas: readQuestAreas(game, regions),
    spawns: readSpawns(game),
    questPins: readQuestPins(game, regions),
    starts: readStartMarkers(game, new Set(journals.map((journal) => journal.guid))),
    levels: readQuestLevels(game),
  };
}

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
  const { sources, places, features, interiors } = input;
  const tallies = new QuestTallies();
  const { quests, objectives, pins } = tallies;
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
    const floorId = interiors === undefined ? undefined : floorAt(interiors, position);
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
  /**
   * The starts of the quest `guid`: its markers in order, the first of each
   * marker kind and tag, each located as a point pin enabled at startup; a
   * marker gives one start per location.
   */
  const startsOf = (guid: string): ReadonlyArray<QuestStart> => {
    const seen = new Set<string>();
    return (markersOf.get(guid) ?? []).flatMap((marker) => {
      const key = `${marker.marker}:${marker.tag}`;
      if (seen.has(key)) {
        return [];
      }
      seen.add(key);
      const graph = { bundle: marker.bundle, depotPath: marker.depotPath, index: marker.chunk };
      const { locations, skip } = locateTag(marker.tag, 0);
      if (skip !== undefined) {
        unresolved.push({ kind: "quest-start", reference: `${guid}#${marker.tag}`, reason: skip });
      }
      return locations.map((location): QuestStart => ({
        marker: marker.marker,
        graph,
        location,
      }));
    });
  };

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
    const level = sources.levels.get(journal.baseName);
    const [firstDescription, ...moreDescriptions] = journal.descriptionStringIds
      .filter(listed)
      .map((id) => decodeStringId(String(id)));
    listedQuests.push({
      id: decodeQuestId(journal.guid),
      type: journal.type,
      titleStringId: decodeStringId(String(journal.titleStringId)),
      expansion: journal.expansion,
      journal: { bundle: journal.bundle, depotPath: journal.depotPath },
      starts: startsOf(journal.guid),
      objectives: questObjectives,
      ...(level === undefined ? {} : { level }),
      ...(firstDescription === undefined
        ? {}
        : { descriptionStringIds: [firstDescription, ...moreDescriptions] }),
    });
  }

  return {
    index: { region: region.id, quests: listedQuests },
    rows: tallies.rows(region.id),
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
 * `quests.<hash>.json` into `regionDir`. Returns the file name.
 */
export function buildQuests(
  context: ExtractContext,
  region: RegionSource,
  regionDir: string,
  input: QuestStageInput,
  bounds: RegionManifest["bounds"],
): string {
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
  return writeHashed(regionDir, "quests", "json", stableJson(encodeQuestIndex(index)));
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
