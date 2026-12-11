import { posix } from "node:path";
import { Order, Schema } from "effect";
import {
  type CraftsmanLevel,
  type CraftsmanType,
  type Merchant,
  type MerchantCondition,
  MerchantId,
  type MerchantFunds,
  type MerchantAvailability,
  type MerchantInterior,
  type MerchantLocation,
  type MerchantPhase,
  type MerchantPinType,
  type MerchantSchedule,
  type MerchantSource,
  MerchantsFile,
  LootTableId,
  type RegionId,
  WorldPosition,
} from "../../src/data/schema.ts";
import { writeHashed } from "../hash.ts";
import { hiddenAtStart } from "./collectibles.ts";
import { type Cr2wChunk, type Resource, parseResource } from "./cr2w.ts";
import type { Game } from "./game.ts";
import type { RegionInteriors } from "./interiors.ts";
import { encodeTag } from "./ids.ts";
import { stableJson } from "./json.ts";
import type { LayerVisitor } from "./layers.ts";
import type { TagIndex, TaggedPlace } from "./quests.ts";
import { type RegionSource, expansionOf } from "./regions.ts";
import type { ExtractContext } from "./run.ts";
import {
  ENCOUNTER_CLASS,
  type Occurrence,
  type Slot,
  attitudeGroupOf,
  createEncounterWalker,
  handlesIn,
  spawnTreesFor,
  timeOf,
} from "./spawn-tree.ts";
import { type StoredFields, chunkFields } from "./stored-fields.ts";

/** The component classes that make an NPC template a merchant (`merchantComponent.ws`, `craftsmanComponent.ws`). */
export const MERCHANT_COMPONENTS: ReadonlyArray<string> = [
  "W3MerchantComponent",
  "W3CraftsmanComponent",
];

/** `EMerchantMapPinType` to the pin type `GetMapPinType` returns. */
export const MERCHANT_PIN_TYPES: ReadonlyMap<string, string> = new Map([
  ["EMMPT_Shopkeeper", "Shopkeeper"],
  ["EMMPT_Blacksmith", "Blacksmith"],
  ["EMMPT_Armorer", "Armorer"],
  ["EMMPT_BoatBuilder", "BoatBuilder"],
  ["EMMPT_Hairdresser", "Hairdresser"],
  ["EMMPT_Herbalist", "Herbalist"],
  ["EMMPT_Alchemist", "Alchemic"],
  ["EMMPT_Innkeeper", "Innkeeper"],
  ["EMMPT_Enchanter", "Enchanter"],
  ["EMMPT_DyeTrader", "DyeMerchant"],
  ["EMMPT_WineTrader", "WineMerchant"],
  ["EMMPT_Cammerlengo", "Cammerlengo"],
]);
const DEFAULT_PIN_TYPE = "EMMPT_Shopkeeper";
/** What `W3CraftsmanComponent.GetMapPinType` returns for an arch master. */
export const ARCHMASTER = "Archmaster";

const CRAFTSMAN_TYPES: ReadonlyMap<string, CraftsmanType> = new Map([
  ["ECT_Undefined", "Undefined"],
  ["ECT_Smith", "Smith"],
  ["ECT_Armorer", "Armorer"],
  ["ECT_Crafter", "Crafter"],
  ["ECT_Enchanter", "Enchanter"],
]);
const CRAFTSMAN_LEVELS: ReadonlyMap<string, CraftsmanLevel> = new Map([
  ["ECL_Undefined", "Undefined"],
  ["ECL_Journeyman", "Journeyman"],
  ["ECL_Master", "Master"],
  ["ECL_Grand_Master", "GrandMaster"],
  ["ECL_Arch_Master", "ArchMaster"],
]);
const FUNDS: ReadonlyMap<string, MerchantFunds> = new Map([
  ["EInventoryFunds_Unlimited", "Unlimited"],
  ["EInventoryFunds_Rich", "Rich"],
  ["EInventoryFunds_Avg", "Avg"],
  ["EInventoryFunds_Poor", "Poor"],
  ["EInventoryFunds_RichQuickStart", "RichQuickStart"],
  ["EInventoryFunds_Broke", "Broke"],
]);
// `default fundsType = EInventoryFunds_Avg` (inventoryComponent.ws line 61).
const DEFAULT_FUNDS: MerchantFunds = "Avg";

/** The label and description of a merchant pin in the map menu (`mapMenu.ws` lines 1309–1330 and its default branch). */
const PIN_LABELS: ReadonlyMap<
  string,
  { readonly label: string | number; readonly description: string }
> = new Map([
  ["Herbalist", { label: "herbalist", description: "map_description_alchemic" }],
  ["Innkeeper", { label: 175619, description: "map_description_shopkeeper" }],
  [
    "Enchanter",
    { label: "panel_map_enchanter_pin_name", description: "panel_map_enchanter_pin_description" },
  ],
]);

const NOON = 12 * 3600;
const DAY = 24 * 3600;
const TEMPLATE_SUFFIX = ".w2ent";
const ACTION_POINT_CLASS = "CActionPoint";

const decodePosition = Schema.decodeSync(WorldPosition);
const decodeMerchantId = Schema.decodeSync(MerchantId);
const decodeLootTable = Schema.decodeSync(LootTableId);
const encodeMerchants = Schema.encodeSync(MerchantsFile);

/** The merchant parts of one NPC template. */
export interface MerchantTemplate {
  readonly path: string;
  readonly pinType: string;
  readonly pinTypes: readonly [string, ...Array<string>];
  readonly craftsman: Merchant["craftsman"];
  /** The loot table names of its `CR4LootParam`s, distinct and sorted; empty names are left out. */
  readonly stock: ReadonlyArray<string>;
  readonly funds: MerchantFunds;
  /** The `displayName` string of its entity object; undefined when none is stored. */
  readonly displayName: number | undefined;
}

/** The merchant templates of the game and the spawn trees that define a merchant creature. */
export interface MerchantSources {
  /** By depot path. */
  readonly templates: ReadonlyMap<string, MerchantTemplate>;
  /** The `.spawntree` files whose definitions, or those of a tree they include, spawn a merchant template. */
  readonly trees: ReadonlySet<string>;
  readonly communities: ReadonlyArray<CommunityMerchant>;
  /** The templates of `templates` that a `.w2scene` names. */
  readonly inScenes: ReadonlySet<string>;
  /** The templates of `templates` that a quest graph (`.w2quest`, `.w2phase`) names. */
  readonly inQuestGraphs: ReadonlySet<string>;
}

/** A merchant creature of an encounter in a world layer. */
export interface EncounterMerchant {
  readonly source: Extract<MerchantSource, { readonly _tag: "Encounter" }>;
  readonly template: string;
  readonly centre: WorldPosition | undefined;
  /** Conditions of the encounter itself: hidden layer, disabled at start. */
  readonly conditions: ReadonlyArray<MerchantCondition>;
  /** In tree order. */
  readonly occurrences: ReadonlyArray<Occurrence>;
}

/** One story phase of a community merchant. */
export interface CommunityPhase {
  readonly names: ReadonlyArray<string>;
  readonly cached: WorldPosition | undefined;
  // `spawnPointTags` and the largest `spawnTimetable[].quantity`, undefined unless every slot stores
  // one; the merchants read neither, the monsters place a phase without a world by its spawn points.
  readonly spawnTags: ReadonlyArray<string>;
  readonly quantity: number | undefined;
  // The attitude group the phase's initializers give at spawn.
  readonly attitudeGroup?: string | undefined;
  /** The timetable's slots, by start time. */
  readonly slots: ReadonlyArray<
    Slot & {
      readonly apTags: ReadonlyArray<string>;
      readonly layers: ReadonlyArray<string>;
      readonly worlds: ReadonlyArray<string>;
    }
  >;
}

/** A merchant template spawned by a `communityTable` entry of a `.w2comm`. */
export interface CommunityMerchant {
  readonly source: Extract<MerchantSource, { readonly _tag: "Community" }>;
  readonly template: string;
  // The entity's `entitySpawnTags`, which the spawned NPC carries, and the attitude group its
  // initializers give it at spawn.
  readonly spawnTags: ReadonlyArray<string>;
  readonly attitudeGroup?: string | undefined;
  /** World folders the file's timetable actions name, sorted. */
  readonly worlds: ReadonlyArray<string>;
  readonly phases: ReadonlyArray<CommunityPhase>;
}

const asBuffer = (bytes: Uint8Array): Buffer =>
  Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** The value `table` gives a stored enum, `fallback` when not stored or not in the table. */
const lookup = <T>(table: ReadonlyMap<string, T>, stored: string | undefined, fallback: T): T =>
  (stored === undefined ? undefined : table.get(stored)) ?? fallback;

/** The merchant parts of `resource`, a template with a merchant component; undefined when it has none. */
export function readMerchantTemplate(
  resource: Resource,
): Omit<MerchantTemplate, "path"> | undefined {
  const components = resource.chunks.filter((chunk) =>
    MERCHANT_COMPONENTS.includes(chunk.className),
  );
  const first = components[0];
  if (first === undefined) return undefined;
  const fieldsOf = (chunk: Cr2wChunk): StoredFields => chunkFields(resource, chunk);
  const craftsman = components.flatMap((chunk) =>
    fieldsOf(chunk)
      .records("craftsmanData")
      .map((record) => ({
        type: lookup(CRAFTSMAN_TYPES, record.string("type"), "Undefined"),
        level: lookup(CRAFTSMAN_LEVELS, record.string("level"), "Undefined"),
      })),
  );
  const typeOf = (chunk: Cr2wChunk): string => {
    const fields = fieldsOf(chunk);
    const archmaster = fields
      .records("craftsmanData")
      .some((record) => record.string("level") === "ECL_Arch_Master");
    if (chunk.className === "W3CraftsmanComponent" && archmaster) return ARCHMASTER;
    return lookup(
      MERCHANT_PIN_TYPES,
      fields.string("mapPinType") ?? DEFAULT_PIN_TYPE,
      "Shopkeeper",
    );
  };
  const pinType = typeOf(first);
  const others = components.map(typeOf).filter((type) => type !== pinType);
  const stock = new Set(
    resource.chunks
      .filter((chunk) => chunk.className === "CR4LootParam")
      .flatMap((chunk) => fieldsOf(chunk).records("containers"))
      .map((container) => container.string("name") ?? "")
      .filter((name) => name !== ""),
  );
  const funds = resource.chunks
    .filter((chunk) => chunk.className === "CInventoryComponent")
    .map((chunk) => fieldsOf(chunk).string("fundsType"))
    .find((stored) => stored !== undefined);
  const root = resource.chunks[0];
  const objectIndex = root === undefined ? undefined : fieldsOf(root).chunk("entityObject");
  const object = objectIndex === undefined ? undefined : resource.chunks[objectIndex];
  const displayName =
    object === undefined ? undefined : fieldsOf(object).struct("displayName")?.number("stringId");
  return {
    pinType,
    pinTypes: [pinType, ...[...new Set(others)].toSorted(Order.String)],
    craftsman,
    stock: [...stock].toSorted(Order.String),
    funds: lookup(FUNDS, funds, DEFAULT_FUNDS),
    displayName: displayName === undefined || displayName === 0 ? undefined : displayName,
  };
}

/** The merchant templates (a byte search, then a parse), the spawn trees and community entries that
 * spawn them, and the scenes and quest graphs that name them. */
export function readMerchantSources(game: Game): MerchantSources {
  const needles = MERCHANT_COMPONENTS.map((name) => Buffer.from(name));
  const templates = new Map<string, MerchantTemplate>();
  for (const { entry } of game.list(TEMPLATE_SUFFIX)) {
    const bytes = game.read(entry.path);
    const buffer = asBuffer(bytes);
    if (!needles.some((needle) => buffer.includes(needle))) continue;
    const template = readMerchantTemplate(parseResource(bytes, entry.path));
    if (template !== undefined) templates.set(entry.path, { path: entry.path, ...template });
  }

  return {
    templates,
    trees: spawnTreesFor(game, (template) => templates.has(template)),
    communities: readCommunityMerchants(game, (template) => templates.has(template)),
    ...namedTemplates(game, templates),
  };
}

const pathsIn = (game: Game, path: string, pattern: RegExp): ReadonlyArray<string> =>
  [...asBuffer(game.read(path)).toString("latin1").matchAll(pattern)].map((match) =>
    match[0].replaceAll("\\", "/").trim().toLowerCase(),
  );

/** Templates a scene names, and those a quest graph names directly or through a scene it plays. */
function namedTemplates(
  game: Game,
  templates: ReadonlyMap<string, MerchantTemplate>,
): Pick<MerchantSources, "inScenes" | "inQuestGraphs"> {
  const inScenes = new Set<string>();
  const byScene = new Map<string, ReadonlyArray<string>>();
  for (const { entry } of game.list(".w2scene")) {
    const named = pathsIn(game, entry.path, /[\w\\/. -]+\.w2ent/g).filter((path) =>
      templates.has(path),
    );
    for (const path of named) inScenes.add(path);
    if (named.length > 0) byScene.set(entry.path.toLowerCase(), named);
  }
  const inQuestGraphs = new Set<string>();
  for (const { entry } of [...game.list(".w2quest"), ...game.list(".w2phase")]) {
    for (const path of pathsIn(game, entry.path, /[\w\\/. -]+\.(?:w2ent|w2scene)/g)) {
      for (const template of templates.has(path) ? [path] : (byScene.get(path) ?? [])) {
        inQuestGraphs.add(template);
      }
    }
  }
  return { inScenes, inQuestGraphs };
}

/** The world folder and the layer depot path of an action's layer name: `<layer>;<world dir>\<world>`
 * names `<world dir>/<layer>.w2l` (as `worldFoldersOf` in `quests.ts`). */
function actionLayer(layerName: string): {
  readonly world: string | undefined;
  readonly layer: string | undefined;
} {
  const separator = layerName.indexOf(";");
  if (separator === -1) return { world: undefined, layer: undefined };
  const worldPath = layerName.slice(separator + 1).replaceAll("\\", "/");
  const world = worldPath.split("/").at(-2);
  const dir = posix.dirname(worldPath);
  const layer = layerName.slice(0, separator).replaceAll("\\", "/");
  return {
    world: world === undefined || world === "" ? undefined : world,
    layer: layer === "" || dir === "." ? undefined : `${dir}/${layer}.w2l`.toLowerCase(),
  };
}

/** Slots from start times: each runs to the next start, the last one around to the first. */
function slotsOf<T extends { readonly time: number }>(
  starts: ReadonlyArray<T>,
): ReadonlyArray<T & Slot> {
  const sorted = starts.toSorted(Order.mapInput(Order.Number, (start: T) => start.time));
  return sorted.map((start, index) => ({
    ...start,
    begin: start.time,
    end: (sorted[index + 1] ?? sorted[0] ?? start).time,
  }));
}

function quantityOf(slots: ReadonlyArray<StoredFields>): number | undefined {
  const quantities = slots.map((slot) => slot.finite("quantity"));
  if (quantities.length === 0 || quantities.some((quantity) => quantity === undefined)) {
    return undefined;
  }
  return Math.max(...quantities.map((quantity) => quantity ?? 0));
}

/** Every `communityTable` entity of every `CCommunity` whose template `spawns` accepts. */
export function readCommunityMerchants(
  game: Game,
  spawns: (template: string) => boolean,
): ReadonlyArray<CommunityMerchant> {
  const merchants: Array<CommunityMerchant> = [];
  for (const { bundle, entry } of game.list(".w2comm")) {
    const resource = parseResource(game.read(entry.path), entry.path);
    const root = resource.chunks[0];
    if (root?.className !== "CCommunity") continue;
    const community = chunkFields(resource, root);
    const table = community.records("communityTable");
    const spawned = table.some((element) =>
      element
        .records("entities")
        .some((entity) => spawns(entity.importPath("entityTemplate") ?? "")),
    );
    if (!spawned) continue;
    const worlds = new Set<string>();
    const timetables = new Map<string, CommunityPhase["slots"]>();
    for (const timetable of community.records("storyPhaseTimetable")) {
      const categories = timetable.records("actionCategies").map((category) => {
        const actions = category
          .records("actions")
          .map((action) => actionLayer(action.struct("layerName")?.string("layerName") ?? ""));
        for (const { world } of actions) if (world !== undefined) worlds.add(world);
        return {
          time: timeOf(category.struct("time")),
          apTags: [
            ...new Set(
              category
                .records("actions")
                .flatMap((action) =>
                  action
                    .records("actionCategories")
                    .flatMap((each) => each.strings("apTags") ?? []),
                ),
            ),
          ],
          layers: [...new Set(actions.flatMap(({ layer }) => layer ?? []))],
          worlds: [...new Set(actions.flatMap(({ world }) => world ?? []))].toSorted(Order.String),
        };
      });
      const name = timetable.string("name");
      if (name !== undefined && !timetables.has(name)) timetables.set(name, slotsOf(categories));
    }
    for (const [index, element] of table.entries()) {
      const groupOf = (initializers: number | undefined): string | undefined => {
        const list = initializers === undefined ? undefined : resource.chunks[initializers];
        return list === undefined
          ? undefined
          : attitudeGroupOf(resource, handlesIn(list.properties["initializers"], []));
      };
      const phases = element.records("storyPhases").map((phase): CommunityPhase => {
        const cached = phase.struct("cachedMapPinPosition");
        const x = cached?.finite("X");
        const attitudeGroup = groupOf(phase.chunk("initializers"));
        return {
          ...(attitudeGroup === undefined ? {} : { attitudeGroup }),
          names: phase.struct("storyPhaseName")?.strings("tags") ?? [],
          spawnTags: phase.strings("spawnPointTags") ?? [],
          quantity: quantityOf(phase.records("spawnTimetable")),
          cached:
            cached === undefined || x === undefined
              ? undefined
              : decodePosition({ x, y: cached.finite("Y") ?? 0, z: cached.finite("Z") ?? 0 }),
          slots: timetables.get(phase.string("timetableName") ?? "") ?? [],
        };
      });
      for (const [entity, spawn] of element.records("entities").entries()) {
        const template = spawn.importPath("entityTemplate");
        if (template === undefined || !spawns(template)) continue;
        const attitudeGroup = groupOf(spawn.chunk("initializers"));
        merchants.push({
          ...(attitudeGroup === undefined ? {} : { attitudeGroup }),
          source: { _tag: "Community", bundle, depotPath: entry.path, entry: index, entity },
          template,
          spawnTags: spawn.strings("entitySpawnTags") ?? [],
          worlds: [...worlds].toSorted(Order.String),
          phases,
        });
      }
    }
  }
  return merchants;
}

/** The merchant encounters of the layers its visitor is handed. */
export interface MerchantCollector {
  readonly visitor: LayerVisitor;
  /** In layer path and chunk order, then by definition name. */
  merchants(): ReadonlyArray<EncounterMerchant>;
  /** The `CActionPoint` entities of the layers a community action names, by lower-case depot path. */
  actionPoints(): ReadonlyMap<string, ReadonlyArray<TaggedPlace>>;
}

/** The encounters that spawn a merchant, as their spawn trees say (docs/data-sources.md, Merchants,
 * Encounters), and the action points of community layers. */
export function createMerchantCollector(
  game: Game,
  sources: MerchantSources,
  hidden: ReadonlyArray<string>,
): MerchantCollector {
  const walk = createEncounterWalker(
    game,
    (template) => sources.templates.has(template),
    sources.trees,
    hidden,
  );
  const found: Array<EncounterMerchant> = [];
  const named = new Set(
    sources.communities.flatMap((community) =>
      community.phases.flatMap((phase) => phase.slots.flatMap((slot) => slot.layers)),
    ),
  );
  const points = new Map<string, Array<TaggedPlace>>();
  const visitor: LayerVisitor = (entities, layer) => {
    let resource: Resource | undefined;
    const path = layer.entry.path.toLowerCase();
    for (const entity of entities) {
      if (
        entity.className === ACTION_POINT_CLASS &&
        named.has(path) &&
        entity.transform.positionStored
      ) {
        points.set(path, [
          ...(points.get(path) ?? []),
          {
            position: decodePosition(entity.transform.position),
            bundle: entity.bundle,
            depotPath: entity.layer,
            chunk: entity.chunk,
          },
        ]);
      }
      if (entity.className !== ENCOUNTER_CLASS) continue;
      resource ??= parseResource(game.read(layer.entry.path), layer.entry.path);
      const walked = walk(entity, resource);
      if (walked === undefined) continue;
      const { conditions } = walked;
      for (const {
        name: definition,
        definition: { template, spawnTree },
        occurrences,
      } of walked.creatures) {
        found.push({
          source: {
            _tag: "Encounter",
            bundle: entity.bundle,
            depotPath: entity.layer,
            chunk: entity.chunk,
            definition,
            ...(spawnTree === undefined ? {} : { spawnTree }),
          },
          template,
          centre: entity.transform.positionStored
            ? decodePosition(entity.transform.position)
            : undefined,
          conditions,
          occurrences,
        });
      }
    }
  };
  return { visitor, merchants: () => found, actionPoints: () => points };
}

/** True when `slot` holds 12:00; a slot that starts and ends at the same time is the whole day. */
const holdsNoon = (slot: Slot | undefined): boolean =>
  slot === undefined ||
  slot.begin === slot.end ||
  (slot.begin <= slot.end
    ? slot.begin <= NOON && NOON < slot.end
    : NOON >= slot.begin || NOON < slot.end % DAY);

/** Whether a fact condition holds in a new game, where every fact is 0 (`FactsQuerySum`). */
function holdsAtZero(condition: Extract<MerchantCondition, { readonly _tag: "Fact" }>): boolean {
  const { operator, value } = condition;
  switch (operator) {
    case "=":
      return value === 0;
    case "!=":
      return value !== 0;
    case "<":
      return 0 < value;
    case "<=":
      return 0 <= value;
    case ">":
      return 0 > value;
    case ">=":
      return 0 >= value;
  }
}

/** "new-game" only when every condition is a fact that holds at 0; any other condition depends on the story. */
export const availabilityOf = (
  conditions: ReadonlyArray<MerchantCondition>,
): MerchantAvailability =>
  conditions.every((condition) => condition._tag === "Fact" && holdsAtZero(condition))
    ? "new-game"
    : "story";

// Quest code prefixes of phase names: q104_, sq101_, mq3004_, cg700_, th1010_, e3_.
const QUEST_NAME = /^(?:q|sq|mq|cg|th|e)\d+(?:_|$)/i;

/** How neutral a phase's names are (docs/data-sources.md, Merchants, Default phase): 0 `default`,
 * `<name>_default` or an encounter's first phase, 1 other names, 2 quest names. */
export function nameClass(conditions: ReadonlyArray<MerchantCondition>): number {
  const classes = conditions.flatMap((condition) => {
    if (condition._tag === "StoryPhase") {
      if (QUEST_NAME.test(condition.phase)) return [2];
      return /(?:^|_)default$/i.test(condition.phase) ? [0] : [1];
    }
    if (condition._tag === "EncounterPhase") {
      if (condition.phase !== undefined && QUEST_NAME.test(condition.phase)) return [2];
      return condition.first ? [0] : [1];
    }
    return [];
  });
  return Math.max(0, ...classes);
}

/** The place among `places` with the smallest summed distance to the others; the first on a tie. */
export function medoid(places: ReadonlyArray<TaggedPlace>): TaggedPlace | undefined {
  let best: TaggedPlace | undefined;
  let bestSum = Number.POSITIVE_INFINITY;
  for (const place of places) {
    const sum = places.reduce(
      (total, other) =>
        total +
        Math.hypot(place.position.x - other.position.x, place.position.y - other.position.y),
      0,
    );
    if (sum < bestSum) {
      best = place;
      bestSum = sum;
    }
  }
  return best;
}

/** A phase before the default is picked. */
export interface RawPhase {
  readonly location: MerchantLocation;
  readonly conditions: ReadonlyArray<MerchantCondition>;
}

type SourcedPhase = RawPhase & { readonly source: MerchantSource };

/** One NPC source: an encounter definition, or one template's entries in a community file and its twin. */
interface NpcSource {
  readonly template: MerchantTemplate;
  readonly phases: ReadonlyArray<SourcedPhase>;
  /** Phases placed in another region's worlds. */
  readonly elsewhere: number;
}

/** The region's interior instance and floor that hold `position`, by the shared `floorAt` rule. */
function interiorAt(
  interiors: Pick<RegionInteriors, "index" | "floorAt"> | undefined,
  position: WorldPosition,
): MerchantInterior | undefined {
  if (interiors === undefined) return undefined;
  const floorId = interiors.floorAt(position);
  if (floorId === undefined) return undefined;
  const instance = interiors.index.interiors.find((interior) =>
    interior.floors.some((each) => each.id === floorId),
  );
  return instance === undefined ? undefined : { instanceId: instance.id, floorId };
}

/** The input of the merchant stage of one region. */
export interface MerchantStageInput {
  readonly sources: MerchantSources;
  readonly encounters: ReadonlyArray<EncounterMerchant>;
  readonly places: TagIndex;
  /** `MerchantCollector.actionPoints` of the region. */
  readonly layerPoints: ReadonlyMap<string, ReadonlyArray<TaggedPlace>>;
  readonly interiors: Pick<RegionInteriors, "index" | "floorAt"> | undefined;
  readonly hidden: ReadonlyArray<string>;
}

/** The merchants of one region and the counts behind them. */
export interface RegionMerchants {
  readonly file: MerchantsFile;
  /** NPC sources with a phase in the region. */
  readonly found: number;
  /** Sources joined to another source at the same action point. */
  readonly joined: number;
  /** Community sources that nothing places and that only their file's worlds tie to the region. */
  readonly unplaced: ReadonlyArray<MerchantSource>;
  readonly phases: {
    readonly found: number;
    readonly elsewhere: number;
    readonly unresolved: number;
    readonly repeated: number;
  };
}

const keyOf = (value: unknown): string => JSON.stringify(value);

/** `conditions` without repeats, in order. */
function distinctConditions(
  conditions: ReadonlyArray<MerchantCondition>,
): ReadonlyArray<MerchantCondition> {
  const seen = new Set<string>();
  return conditions.filter((condition) => {
    const key = keyOf(condition);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The file, then the chunk or entry and entity, then the definition and defining tree. */
const bySource = Order.combineAll<MerchantSource>([
  Order.mapInput(Order.String, (source) => source.depotPath),
  Order.mapInput(Order.Number, (source) =>
    source._tag === "Encounter" ? source.chunk : source.entry,
  ),
  Order.mapInput(Order.Number, (source) => (source._tag === "Community" ? source.entity : 0)),
  Order.mapInput(Order.String, (source) =>
    source._tag === "Encounter" ? `${source.definition}\u0000${source.spawnTree ?? ""}` : "",
  ),
]);

/** A community file's name without folder, suffix and add-on mark: `x_ep1.w2comm` is the twin of `x.w2comm`. */
export const communityFamily = (depotPath: string): string =>
  posix
    .basename(depotPath, ".w2comm")
    .replace(/_ep\d+$/i, "")
    .toLowerCase();

// Where an NPC can be put to work: the region's tag index, the action points of the layers community
// actions name, and the layers hidden at start.
export interface PhasePlaces {
  readonly places: Pick<TagIndex, "find">;
  readonly layerPoints: ReadonlyMap<string, ReadonlyArray<TaggedPlace>>;
  readonly hidden: ReadonlyArray<string>;
}

function placedAt(
  { hidden }: PhasePlaces,
  place: TaggedPlace,
  tag: string | undefined,
  schedule: MerchantSchedule,
): RawPhase {
  return {
    location: {
      _tag: "ActionPoint",
      position: place.position,
      ...(tag === undefined ? {} : { tag }),
      layer: place.depotPath,
      schedule,
    },
    conditions: hiddenAtStart(place.depotPath, hidden)
      ? [{ _tag: "HiddenLayer", layer: place.depotPath }]
      : [],
  };
}

// A slot's place: its tags first, preferring places in its layers; then the action points of its layers.
function placeOf(
  input: PhasePlaces,
  occurrence: Occurrence,
  schedule: MerchantSchedule,
): RawPhase | undefined {
  for (const tag of occurrence.apTags) {
    const all = input.places.find(tag);
    const preferred = all.filter((place) =>
      occurrence.layers.includes(place.depotPath.toLowerCase()),
    );
    const place = medoid(preferred.length > 0 ? preferred : all);
    if (place !== undefined) return placedAt(input, place, tag, schedule);
  }
  if (occurrence.apTags.length > 0) return undefined;
  for (const layer of occurrence.layers) {
    const place = medoid(input.layerPoints.get(layer) ?? []);
    if (place !== undefined) return placedAt(input, place, undefined, schedule);
  }
  return undefined;
}

// The day slots' place; the night slots' only when no day slot names a place.
function placeOccurrences(
  input: PhasePlaces,
  occurrences: ReadonlyArray<Occurrence>,
  fallback: MerchantLocation,
): RawPhase {
  // Without a fallback area, a day slot that names no tag and no layer places nobody.
  const day = occurrences.filter(
    (occurrence) =>
      holdsNoon(occurrence.slot) &&
      (fallback._tag !== "Unresolved" ||
        occurrence.apTags.length > 0 ||
        occurrence.layers.length > 0),
  );
  const schedule: MerchantSchedule = day.length > 0 ? "day" : "night";
  const candidates = day.length > 0 ? day : occurrences;
  for (const occurrence of candidates) {
    const found = placeOf(input, occurrence, schedule);
    if (found !== undefined) return found;
  }
  const tag = candidates.flatMap((occurrence) => occurrence.apTags)[0];
  const named = candidates.some((occurrence) => occurrence.layers.length > 0);
  return {
    location:
      tag !== undefined
        ? { _tag: "Unresolved", reason: "tag-not-placed", tag }
        : named
          ? { _tag: "Unresolved", reason: "no-position" }
          : fallback,
    conditions: [],
  };
}

const ownWorlds = (phase: CommunityPhase): ReadonlyArray<string> => [
  ...new Set(phase.slots.flatMap((slot) => slot.worlds)),
];

// The worlds a community phase belongs to: its own actions', else its file's.
export function phaseWorlds(
  community: Pick<CommunityMerchant, "worlds">,
  phase: CommunityPhase,
): ReadonlyArray<string> {
  const own = ownWorlds(phase);
  return own.length > 0 ? own : community.worlds;
}

// A community phase's place and conditions (docs/data-sources.md, Merchants, From a phase to a place):
// cached when its worlds all lie in the region, else its timetable's. Undefined when it is unresolved
// and its worlds all lie elsewhere; `namesWorlds` when its own actions name a world.
export function placeCommunityPhase(
  input: PhasePlaces,
  community: Pick<CommunityMerchant, "worlds">,
  phase: CommunityPhase,
  here: (world: string) => boolean,
): (RawPhase & { readonly namesWorlds: boolean }) | undefined {
  const own = ownWorlds(phase);
  const worlds = phaseWorlds(community, phase);
  const conditions: ReadonlyArray<MerchantCondition> = phase.names.map((name) => ({
    _tag: "StoryPhase",
    phase: name,
  }));
  if (phase.cached !== undefined && worlds.length > 0 && worlds.every(here)) {
    return {
      location: { _tag: "Cached", position: phase.cached, phase: phase.names[0] ?? "" },
      conditions,
      namesWorlds: false,
    };
  }
  const resolved = placeOccurrences(
    input,
    phase.slots.map((slot) => ({ conditions: [], slot, apTags: slot.apTags, layers: slot.layers })),
    { _tag: "Unresolved", reason: "no-position" },
  );
  if (resolved.location._tag === "Unresolved" && !worlds.some(here)) return undefined;
  return {
    location: resolved.location,
    conditions: [...conditions, ...resolved.conditions],
    namesWorlds: own.length > 0,
  };
}

/** The merchants of `region` by the rules of docs/data-sources.md, Merchants. */
export function resolveMerchants(
  region: Pick<RegionSource, "id" | "worldDirs">,
  input: MerchantStageInput,
  strings: Pick<ExtractContext, "useString" | "useKey">,
): RegionMerchants {
  const { interiors } = input;
  const here = (world: string): boolean => region.worldDirs.includes(world);
  const fromOccurrences = (
    occurrences: ReadonlyArray<Occurrence>,
    fallback: MerchantLocation,
  ): RawPhase => placeOccurrences(input, occurrences, fallback);

  const sources: Array<NpcSource> = [];
  for (const encounter of input.encounters) {
    const template = input.sources.templates.get(encounter.template);
    if (template === undefined) continue;
    const groups = new Map<string, Array<Occurrence>>();
    for (const occurrence of encounter.occurrences) {
      const key = keyOf(occurrence.conditions);
      groups.set(key, [...(groups.get(key) ?? []), occurrence]);
    }
    const area: MerchantLocation =
      encounter.centre === undefined
        ? { _tag: "Unresolved", reason: "no-position" }
        : { _tag: "EncounterArea", centre: encounter.centre };
    const phases = [...groups.values()].map((occurrences) => {
      const resolved = fromOccurrences(occurrences, area);
      return {
        location: resolved.location,
        conditions: [
          ...encounter.conditions,
          ...(occurrences[0]?.conditions ?? []),
          ...resolved.conditions,
        ],
        source: encounter.source,
      };
    });
    sources.push({ template, phases, elsewhere: 0 });
  }

  const unplaced: Array<MerchantSource> = [];
  const families = new Map<string, Array<CommunityMerchant>>();
  for (const community of input.sources.communities) {
    const key = `${community.template}\u0000${communityFamily(community.source.depotPath)}`;
    families.set(key, [...(families.get(key) ?? []), community]);
  }
  for (const family of families.values()) {
    const template = input.sources.templates.get(family[0]!.template);
    if (template === undefined) continue;
    let elsewhere = 0;
    let fromFile = true;
    const phases = family.flatMap((community) =>
      community.phases.flatMap((phase): ReadonlyArray<SourcedPhase> => {
        const placed = placeCommunityPhase(input, community, phase, here);
        if (placed === undefined) {
          elsewhere++;
          return [];
        }
        if (placed.namesWorlds) fromFile = false;
        return [
          { location: placed.location, conditions: placed.conditions, source: community.source },
        ];
      }),
    );
    const spansRegions = family.some((community) => !community.worlds.every(here));
    // Nothing places it and only its file's worlds, which reach past the region, tie it here:
    // `run.ts` counts it once for the whole atlas instead of shipping it from each region.
    if (fromFile && spansRegions && phases.every((phase) => phase.location._tag === "Unresolved")) {
      if (phases.length > 0) unplaced.push(family[0]!.source);
    } else if (phases.length > 0) {
      sources.push({ template, phases, elsewhere });
    }
  }

  const phaseCounts = { found: 0, elsewhere: 0, unresolved: 0, repeated: 0 };
  const located = (phase: RawPhase & { readonly source: MerchantSource }): MerchantPhase => {
    const { location } = phase;
    const position =
      location._tag === "ActionPoint" || location._tag === "Cached" ? location.position : undefined;
    const interior = position === undefined ? undefined : interiorAt(interiors, position);
    const conditions = distinctConditions(phase.conditions);
    return {
      location,
      conditions,
      availability: availabilityOf(conditions),
      ...(interior === undefined ? {} : { interior }),
      source: phase.source,
    };
  };
  // The default phase: placed, then proven for a new game, then the most neutral names, then the
  // fewest conditions, then the base game's file; `toSorted` is stable, so source order breaks the rest.
  const rank = (phase: MerchantPhase): ReadonlyArray<number> => [
    phase.location._tag === "Unresolved" ? 1 : 0,
    phase.availability === "new-game" ? 0 : 1,
    nameClass(phase.conditions),
    phase.conditions.length,
    expansionOf(phase.source.depotPath) === "base" ? 0 : 1,
  ];
  const byRank = (a: MerchantPhase, b: MerchantPhase): number => {
    const [left, right] = [rank(a), rank(b)];
    for (const [index, value] of left.entries()) {
      const other = right[index] ?? 0;
      if (value !== other) return value - other;
    }
    return 0;
  };

  const sorted = (phases: ReadonlyArray<SourcedPhase>): ReadonlyArray<MerchantPhase> =>
    phases
      .toSorted(
        Order.mapInput(bySource, (phase: { readonly source: MerchantSource }) => phase.source),
      )
      .map(located);
  // Sources of one template whose defaults stand at one action point are one NPC: the game lets
  // one NPC at a time use an action point.
  const joined = new Map<string, NpcSource>();
  for (const source of sources) {
    const first = sorted(source.phases).toSorted(byRank)[0];
    const key =
      first?.location._tag === "ActionPoint"
        ? keyOf([source.template.path, first.location])
        : `\u0000${joined.size}`;
    const other = joined.get(key);
    joined.set(
      key,
      other === undefined
        ? source
        : {
            template: source.template,
            phases: [...other.phases, ...source.phases],
            elsewhere: other.elsewhere + source.elsewhere,
          },
    );
  }

  const records: Array<Omit<Merchant, "id">> = [];
  for (const { template, phases: raw, elsewhere } of joined.values()) {
    const phases = sorted(raw);
    const [first, ...others] = phases.toSorted(byRank);
    if (first === undefined) continue;
    phaseCounts.found += phases.length + elsewhere;
    phaseCounts.elsewhere += elsewhere;
    const seen = new Set([keyOf({ ...first, source: undefined })]);
    const alternatives: Array<MerchantPhase> = [];
    for (const phase of phases.filter((each) => others.includes(each))) {
      const key = keyOf({ ...phase, source: undefined });
      if (phase.location._tag === "Unresolved") {
        phaseCounts.unresolved++;
      } else if (seen.has(key)) {
        phaseCounts.repeated++;
      } else {
        seen.add(key);
        alternatives.push(phase);
      }
    }
    const nameStringId =
      template.displayName === undefined ? undefined : strings.useString(template.displayName);
    records.push({
      template: template.path,
      pinType: template.pinType,
      pinTypes: template.pinTypes,
      ...(nameStringId === undefined ? {} : { nameStringId }),
      craftsman: template.craftsman,
      stock: template.stock.map((name) => decodeLootTable(name)),
      funds: template.funds,
      expansion: expansionOf(first.source.depotPath),
      location: first.location,
      conditions: first.conditions,
      availability: first.availability,
      ...(first.interior === undefined ? {} : { interior: first.interior }),
      alternatives,
      source: first.source,
    });
  }

  const merchants = assignMerchantIds(region.id, records);
  const types = [...new Set(merchants.map((merchant) => merchant.pinType))].toSorted(Order.String);
  const pinTypes = types.map((pinType): MerchantPinType => {
    const known = PIN_LABELS.get(pinType);
    const lower = pinType.toLowerCase();
    const label = known?.label ?? `map_location_${lower}`;
    const nameStringId =
      typeof label === "number" ? strings.useString(label) : strings.useKey(label);
    const descriptionStringId = strings.useKey(known?.description ?? `map_description_${lower}`);
    return {
      pinType,
      ...(nameStringId === undefined ? {} : { nameStringId }),
      ...(descriptionStringId === undefined ? {} : { descriptionStringId }),
    };
  });
  return {
    file: { region: region.id, pinTypes, merchants },
    found: sources.length,
    joined: sources.length - joined.size,
    unplaced,
    phases: phaseCounts,
  };
}

/** IDs `<region>/<pinType>/<template name>`, with `~n` in source order when several share one; sorted. */
export function assignMerchantIds(
  region: RegionId,
  records: ReadonlyArray<Omit<Merchant, "id">>,
): ReadonlyArray<Merchant> {
  const groups = new Map<string, Array<Omit<Merchant, "id">>>();
  for (const record of records) {
    const base = `${region}/${record.pinType}/${encodeTag(posix.basename(record.template, TEMPLATE_SUFFIX))}`;
    groups.set(base, [...(groups.get(base) ?? []), record]);
  }
  return [...groups]
    .flatMap(([base, group]) =>
      group
        .toSorted(Order.mapInput(bySource, (record: Omit<Merchant, "id">) => record.source))
        .map((record, index): Merchant => ({
          id: decodeMerchantId(group.length > 1 ? `${base}~${index + 1}` : base),
          ...record,
        })),
    )
    .toSorted(Order.mapInput(Order.String, (merchant: Merchant) => merchant.id));
}

/** Writes the region's `merchants.<hash>.json` and its coverage rows; returns the file name. */
export function buildMerchants(
  context: Pick<ExtractContext, "coverage" | "useString" | "useKey">,
  region: Pick<RegionSource, "id" | "worldDirs">,
  regionDir: string,
  input: MerchantStageInput,
): {
  readonly file: string;
  readonly merchants: ReadonlyArray<Merchant>;
  readonly unplaced: ReadonlyArray<MerchantSource>;
} {
  const resolved = resolveMerchants(region, input, context);
  const { merchants } = resolved.file;
  context.coverage.source({
    family: "merchants",
    region: region.id,
    found: resolved.found,
    emitted: merchants.length,
    skipped: [{ reason: "shares an action point with another source", count: resolved.joined }],
  });
  const alternatives = merchants.reduce((sum, merchant) => sum + merchant.alternatives.length, 0);
  context.coverage.source({
    family: "merchant-phases",
    region: region.id,
    found: resolved.phases.found,
    emitted: merchants.length + alternatives,
    skipped: [
      { reason: "placed in another region", count: resolved.phases.elsewhere },
      { reason: "alternative phase without a place", count: resolved.phases.unresolved },
      { reason: "repeats another phase", count: resolved.phases.repeated },
    ],
  });
  for (const merchant of merchants) {
    if (merchant.location._tag === "Unresolved") {
      context.coverage.unresolved({
        kind: "merchant",
        reference: merchant.id,
        reason:
          merchant.location.tag === undefined
            ? merchant.location.reason
            : `${merchant.location.reason}: ${merchant.location.tag}`,
      });
    }
  }
  const file = writeHashed(
    regionDir,
    "merchants",
    "json",
    stableJson(encodeMerchants(resolved.file)),
  );
  return { file, merchants, unplaced: resolved.unplaced };
}

/** The `merchant-templates` row; the reasons need every region scanned (`complete`), or are folded into one. */
export function reportMerchantTemplates(
  context: Pick<ExtractContext, "coverage">,
  sources: MerchantSources,
  encounters: ReadonlyArray<EncounterMerchant>,
  emitted: ReadonlySet<string>,
  complete: boolean,
  unplaced: ReadonlyArray<MerchantSource>,
): void {
  const references = new Set(
    unplaced.map((source) =>
      source._tag === "Community" ? `${source.depotPath}#${source.entry}` : source.depotPath,
    ),
  );
  for (const reference of [...references].toSorted(Order.String)) {
    context.coverage.unresolved({
      kind: "merchant",
      reference,
      reason: "no-position: no phase is placed, and its file names worlds of several regions",
    });
  }
  const spawned = new Set([
    ...sources.communities.map((community) => community.template),
    ...encounters.map((encounter) => encounter.template),
  ]);
  const counts = new Map<string, number>();
  for (const path of sources.templates.keys()) {
    if (emitted.has(path)) continue;
    const reason = !complete
      ? "not shipped, and not every region was scanned"
      : spawned.has(path)
        ? "spawned, no phase placed in an extracted region"
        : sources.inQuestGraphs.has(path)
          ? "named by a quest graph"
          : sources.inScenes.has(path)
            ? "only in scenes"
            : "in no encounter, community, quest graph or scene";
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  context.coverage.source({
    family: "merchant-templates",
    found: sources.templates.size,
    emitted: emitted.size,
    skipped: [...counts].map(([reason, count]) => ({ reason, count })),
  });
}
