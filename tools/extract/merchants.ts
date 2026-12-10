import { posix } from "node:path";
import { Order, Schema } from "effect";
import {
  type CraftsmanLevel,
  type CraftsmanType,
  type InteriorIndex,
  type Merchant,
  type MerchantCondition,
  MerchantId,
  type MerchantFunds,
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
import { locateFloor } from "../../src/interiors/model.ts";
import { writeHashed } from "../hash.ts";
import { hiddenAtStart } from "./collectibles.ts";
import { type Cr2wChunk, type Resource, parseResource } from "./cr2w.ts";
import type { Game } from "./game.ts";
import { encodeTag } from "./ids.ts";
import { stableJson } from "./json.ts";
import type { LayerVisitor } from "./layers.ts";
import type { TagIndex, TaggedPlace } from "./quests.ts";
import { type RegionSource, expansionOf } from "./regions.ts";
import type { ExtractContext } from "./run.ts";
import {
  type StoredFields,
  chunkFields,
  chunkOf,
  isRecord,
  storedFields,
} from "./stored-fields.ts";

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

type Operator = Extract<MerchantCondition, { readonly _tag: "Fact" }>["operator"];
// W3FactCondition's `EOperator` (encounterConditions.ws) and CSpawnConditionFact's `ECompareFunc`.
const OPERATORS: ReadonlyMap<string, Operator> = new Map([
  ["EO_Equal", "="],
  ["EO_NotEqual", "!="],
  ["EO_Less", "<"],
  ["EO_LessEqual", "<="],
  ["EO_Greater", ">"],
  ["EO_GreaterEqual", ">="],
  ["CF_Equal", "="],
  ["CF_NotEqual", "!="],
  ["CF_Less", "<"],
  ["CF_LessEqual", "<="],
  ["CF_Greater", ">"],
  ["CF_GreaterEqual", ">="],
]);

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
const SPAWN_TREE_SUFFIX = ".spawntree";
const ENCOUNTER_CLASS = "CEncounter";
const DEFINITION_CLASS = "CEncounterCreatureDefinition";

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

/** A spawn tree's creature definition: the template it spawns and the tree file that defines it. */
interface Definition {
  readonly template: string;
  readonly spawnTree: string | undefined;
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
}

/** A time slot of the day in seconds; `end` may be smaller than `begin` when it runs past midnight. */
interface Slot {
  readonly begin: number;
  readonly end: number;
}

/** One place in a spawn tree or timetable where the merchant is put to work. */
interface Occurrence {
  readonly conditions: ReadonlyArray<MerchantCondition>;
  readonly slot: Slot | undefined;
  readonly apTags: ReadonlyArray<string>;
  /** Layers a community action names for its action points, in depot path form; empty for an encounter. */
  readonly layers: ReadonlyArray<string>;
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
interface CommunityPhase {
  readonly names: ReadonlyArray<string>;
  readonly cached: WorldPosition | undefined;
  /** The timetable's slots, by start time. */
  readonly slots: ReadonlyArray<
    Slot & { readonly apTags: ReadonlyArray<string>; readonly layers: ReadonlyArray<string> }
  >;
}

/** A merchant template spawned by a `communityTable` entry of a `.w2comm`. */
export interface CommunityMerchant {
  readonly source: Extract<MerchantSource, { readonly _tag: "Community" }>;
  readonly template: string;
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

/** The handles to chunks in a decoded value, in order; a null handle is skipped. */
function handlesIn(value: unknown, out: Array<number>): Array<number> {
  if (Array.isArray(value)) {
    for (const item of value) handlesIn(item, out);
  } else if (isRecord(value)) {
    const chunk = chunkOf(value);
    if (chunk !== undefined && Object.keys(value).length === 1) {
      out.push(chunk);
    } else {
      for (const member of Object.values(value)) handlesIn(member, out);
    }
  }
  return out;
}

/** The creature definitions among `chunks`: definition name to template and defining tree. */
function definitionsOf(
  resource: Resource,
  chunks: ReadonlyArray<Cr2wChunk>,
  spawnTree: string | undefined,
): ReadonlyMap<string, Definition> {
  const definitions = new Map<string, Definition>();
  for (const chunk of chunks) {
    if (chunk.className !== DEFINITION_CLASS) continue;
    const fields = chunkFields(resource, chunk);
    const name = fields.string("definitionName");
    const template = fields.importPath("entityTemplate");
    if (name !== undefined && template !== undefined && !definitions.has(name)) {
      definitions.set(name, { template, spawnTree });
    }
  }
  return definitions;
}

/** The chunks `root`'s handle field `field` points at. */
const pointed = (resource: Resource, owner: Cr2wChunk, field: string): ReadonlyArray<Cr2wChunk> =>
  handlesIn(owner.properties[field], []).flatMap((index) => {
    const chunk = resource.chunks[index];
    return chunk === undefined ? [] : [chunk];
  });

/**
 * The templates with a merchant component, found by the class name in the bytes of every `.w2ent`
 * and then parsed; the `.spawntree` files that spawn one, through their own definitions or an
 * included tree; the community entries that spawn one; and the templates a `.w2scene` names.
 */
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

  const includes = new Map<string, ReadonlyArray<string>>();
  const direct = new Set<string>();
  for (const { entry } of game.list(SPAWN_TREE_SUFFIX)) {
    const resource = parseResource(game.read(entry.path), entry.path);
    const definitions = definitionsOf(resource, resource.chunks, entry.path);
    if ([...definitions.values()].some((definition) => templates.has(definition.template))) {
      direct.add(entry.path);
    }
    includes.set(
      entry.path,
      resource.chunks
        .filter((chunk) => chunk.className === "CSpawnTreeIncludeTreeNode")
        .flatMap((chunk) => chunkFields(resource, chunk).importPath("spawnTree") ?? []),
    );
  }
  const trees = new Set(direct);
  for (let grown = true; grown;) {
    grown = false;
    for (const [tree, included] of includes) {
      if (!trees.has(tree) && included.some((path) => trees.has(path))) {
        trees.add(tree);
        grown = true;
      }
    }
  }

  return {
    templates,
    trees,
    communities: readCommunityMerchants(game, templates),
    inScenes: sceneTemplates(game, templates),
  };
}

/** The templates of `templates` whose depot path, in either slash form, a `.w2scene` holds. */
function sceneTemplates(
  game: Game,
  templates: ReadonlyMap<string, MerchantTemplate>,
): ReadonlySet<string> {
  const found = new Set<string>();
  const pattern = /[\w\\/. -]+\.w2ent/g;
  for (const { entry } of game.list(".w2scene")) {
    const text = asBuffer(game.read(entry.path)).toString("latin1");
    for (const match of text.matchAll(pattern)) {
      const path = match[0].replaceAll("\\", "/").trim();
      if (templates.has(path)) found.add(path);
    }
  }
  return found;
}

/**
 * The world folder a timetable action's layer name names, as `worldFoldersOf` in `quests.ts` reads
 * it, and the depot path of the layer itself: `<layer>;<world dir>\<world>` names
 * `<world dir>/<layer>.w2l`.
 */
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

const timeOf = (fields: StoredFields | undefined): number => fields?.finite("m_seconds") ?? 0;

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

/** Every `communityTable` entity of every `CCommunity` whose template has a merchant component. */
export function readCommunityMerchants(
  game: Game,
  templates: ReadonlyMap<string, MerchantTemplate>,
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
        .some((entity) => templates.has(entity.importPath("entityTemplate") ?? "")),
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
        };
      });
      const name = timetable.string("name");
      if (name !== undefined && !timetables.has(name)) timetables.set(name, slotsOf(categories));
    }
    for (const [index, element] of table.entries()) {
      const phases = element.records("storyPhases").map((phase): CommunityPhase => {
        const cached = phase.struct("cachedMapPinPosition");
        const x = cached?.finite("X");
        return {
          names: phase.struct("storyPhaseName")?.strings("tags") ?? [],
          cached:
            cached === undefined || x === undefined
              ? undefined
              : decodePosition({ x, y: cached.finite("Y") ?? 0, z: cached.finite("Z") ?? 0 }),
          slots: timetables.get(phase.string("timetableName") ?? "") ?? [],
        };
      });
      for (const [entity, spawn] of element.records("entities").entries()) {
        const template = spawn.importPath("entityTemplate");
        if (template === undefined || !templates.has(template)) continue;
        merchants.push({
          source: { _tag: "Community", bundle, depotPath: entry.path, entry: index, entity },
          template,
          worlds: [...worlds].toSorted(Order.String),
          phases,
        });
      }
    }
  }
  return merchants;
}

/** A spawn tree condition as the atlas records it. */
function conditionOf(resource: Resource, chunk: Cr2wChunk): MerchantCondition {
  const fields = chunkFields(resource, chunk);
  const fact = (operator: string | undefined, value: number | undefined): MerchantCondition => {
    const known = OPERATORS.get(operator ?? "EO_Equal");
    return known === undefined || !Number.isInteger(value ?? 0)
      ? { _tag: "Other", className: chunk.className }
      : { _tag: "Fact", fact: fields.string("fact") ?? "", operator: known, value: value ?? 0 };
  };
  switch (chunk.className) {
    case "W3FactCondition":
      return fact(fields.string("operator") ?? "EO_Equal", fields.finite("factValue"));
    case "CSpawnConditionFact":
      return fact(fields.string("compare") ?? "CF_Equal", fields.finite("value"));
    case "W3CreaturesGroupEnabledCondition":
      return { _tag: "CreatureGroup", group: fields.string("groupName") ?? "" };
    default:
      return { _tag: "Other", className: chunk.className };
  }
}

/** The action point tags of the chunks reachable from `start`: selectors' `apTags` and spawners' `spawner.tags`. */
function actionPointTags(resource: Resource, start: ReadonlyArray<number>): ReadonlyArray<string> {
  const tags = new Set<string>();
  const seen = new Set<number>();
  const queue = [...start];
  for (let index = queue.shift(); index !== undefined; index = queue.shift()) {
    if (seen.has(index)) continue;
    seen.add(index);
    const chunk = resource.chunks[index];
    if (chunk === undefined) continue;
    const fields = chunkFields(resource, chunk);
    for (const tag of fields.strings("apTags") ?? []) tags.add(tag);
    if (chunk.className === "CSpawnTreeInitializerActionpointSpawner") {
      for (const tag of fields.struct("spawner")?.strings("tags") ?? []) tags.add(tag);
    }
    queue.push(...handlesIn(chunk.properties, []));
  }
  return [...tags];
}

interface WalkContext {
  readonly conditions: ReadonlyArray<MerchantCondition>;
  readonly slot: Slot | undefined;
  readonly definitions: ReadonlyMap<string, Definition>;
  /** The action point tags of an enclosing party entry's initializers. */
  readonly inherited: ReadonlyArray<string>;
}

/** A merchant creature of a spawn tree with its occurrences in tree order. */
interface WalkedMerchant {
  readonly name: string;
  readonly definition: Definition;
  readonly occurrences: Array<Occurrence>;
}

/** The merchants a spawn tree puts to work, by definition name and defining tree. */
function walkSpawnTree(
  loadTree: (path: string) => Resource | undefined,
  resource: Resource,
  root: number,
  definitions: ReadonlyMap<string, Definition>,
  isMerchant: (template: string) => boolean,
): ReadonlyArray<WalkedMerchant> {
  const found = new Map<string, WalkedMerchant>();
  const onPath = new Set<string>();
  const visit = (file: Resource, index: number, context: WalkContext): void => {
    const key = `${file.file}#${index}`;
    const chunk = file.chunks[index];
    if (chunk === undefined || onPath.has(key)) return;
    onPath.add(key);
    const fields = chunkFields(file, chunk);
    const children = (context: WalkContext, skip: ReadonlyArray<string> = []): void => {
      for (const [field, value] of Object.entries(chunk.properties)) {
        if (skip.includes(field)) continue;
        for (const child of handlesIn(value, [])) visit(file, child, context);
      }
    };
    switch (chunk.className) {
      case "CSpawnTreeQuestNode": {
        for (const [order, phase] of pointed(file, chunk, "spawnPhases").entries()) {
          const name = chunkFields(file, phase).string("nodeName") ?? "";
          visit(file, phase.index, {
            ...context,
            conditions: [
              ...context.conditions,
              { _tag: "EncounterPhase", phase: name, atStart: order === 0 },
            ],
          });
        }
        children(context, ["spawnPhases"]);
        break;
      }
      case "CSpawnTreeConditionNode": {
        const conditions = pointed(file, chunk, "conditions").map((condition) =>
          conditionOf(file, condition),
        );
        children({ ...context, conditions: [...context.conditions, ...conditions] }, [
          "conditions",
        ]);
        break;
      }
      case "CSpawnTreeTimetableEntry":
        children({
          ...context,
          slot: { begin: timeOf(fields.struct("begin")), end: timeOf(fields.struct("end")) },
        });
        break;
      case "CSpawnTreeIncludeTreeNode": {
        const path = fields.importPath("spawnTree");
        const tree = path === undefined ? undefined : loadTree(path);
        const treeRoot = tree?.chunks[0];
        if (tree !== undefined && treeRoot !== undefined) {
          const own = definitionsOf(tree, pointed(tree, treeRoot, "creatureDefinition"), path);
          // The including tree's definitions win over the included tree's own.
          const merged = new Map([...own, ...context.definitions]);
          for (const node of pointed(tree, treeRoot, "rootNode")) {
            visit(tree, node.index, { ...context, definitions: merged });
          }
        }
        break;
      }
      case "CCreaturePartyEntry":
        children({
          ...context,
          inherited: [
            ...context.inherited,
            ...actionPointTags(file, handlesIn(chunk.properties["initializers"], [])),
          ],
        });
        break;
      default: {
        const name = fields.string("creatureDefinition");
        const definition = name === undefined ? undefined : context.definitions.get(name);
        if (name !== undefined && definition !== undefined && isMerchant(definition.template)) {
          const key = `${name}\u0000${definition.spawnTree ?? ""}`;
          const entry = found.get(key) ?? { name, definition, occurrences: [] };
          found.set(key, entry);
          entry.occurrences.push({
            conditions: context.conditions,
            slot: context.slot,
            apTags: [...new Set([...context.inherited, ...actionPointTags(file, [chunk.index])])],
            layers: [],
          });
        } else {
          children(context);
        }
      }
    }
    onPath.delete(key);
  };
  visit(resource, root, { conditions: [], slot: undefined, definitions, inherited: [] });
  return [...found.values()].toSorted(
    Order.combine(
      Order.mapInput(Order.String, (merchant: WalkedMerchant) => merchant.name),
      Order.mapInput(
        Order.String,
        (merchant: WalkedMerchant) => merchant.definition.spawnTree ?? "",
      ),
    ),
  );
}

/** The merchant encounters of the layers its visitor is handed. */
export interface MerchantCollector {
  readonly visitor: LayerVisitor;
  /** In layer path and chunk order, then by definition name. */
  merchants(): ReadonlyArray<EncounterMerchant>;
}

/**
 * A collector of the `CEncounter` entities whose spawn tree puts a merchant template to work: one
 * whose own creature definitions name one, or that includes a tree of `sources.trees`. Its tree is
 * walked through the handles of each node and into included `.spawntree` files, collecting for
 * every merchant creature entry the quest phases, condition nodes and timetable slot above it and
 * the action point tags of its initializers. A layer in a group of `hidden` adds a `HiddenLayer`
 * condition; an encounter stored with `enabled` false a `DisabledEncounter`.
 */
export function createMerchantCollector(
  game: Game,
  sources: MerchantSources,
  hidden: ReadonlyArray<string>,
): MerchantCollector {
  const trees = new Map<string, Resource | undefined>();
  const loadTree = (path: string): Resource | undefined => {
    if (!trees.has(path)) {
      trees.set(
        path,
        game.find(path) === undefined ? undefined : parseResource(game.read(path), path),
      );
    }
    return trees.get(path);
  };
  const isMerchant = (template: string): boolean => sources.templates.has(template);
  const found: Array<EncounterMerchant> = [];
  const visitor: LayerVisitor = (entities, layer) => {
    let resource: Resource | undefined;
    for (const entity of entities) {
      if (entity.className !== ENCOUNTER_CLASS) continue;
      resource ??= parseResource(game.read(layer.entry.path), layer.entry.path);
      const own = definitionsOf(resource, entity.components, undefined);
      const includesMerchant = resource.imports.some((entry) => sources.trees.has(entry.path));
      if (
        ![...own.values()].some((definition) => isMerchant(definition.template)) &&
        !includesMerchant
      )
        continue;
      const fields = storedFields(entity.layer, `chunk ${entity.chunk}`, entity.properties);
      const root = fields.chunk("spawnTree");
      if (root === undefined) continue;
      const conditions: Array<MerchantCondition> = [];
      if (hiddenAtStart(entity.layer, hidden))
        conditions.push({ _tag: "HiddenLayer", layer: entity.layer });
      if (fields.boolean("enabled") === false) conditions.push({ _tag: "DisabledEncounter" });
      const walked = walkSpawnTree(loadTree, resource, root, own, isMerchant);
      for (const {
        name: definition,
        definition: { template, spawnTree },
        occurrences,
      } of walked) {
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
  return { visitor, merchants: () => found };
}

/** True when `slot` holds 12:00; a slot that starts and ends at the same time is the whole day. */
const holdsNoon = (slot: Slot | undefined): boolean =>
  slot === undefined ||
  slot.begin === slot.end ||
  (slot.begin <= slot.end
    ? slot.begin <= NOON && NOON < slot.end
    : NOON >= slot.begin || NOON < slot.end % DAY);

/** Whether `condition` holds when a new game starts: every fact is 0 and no quest has run. */
function holdsAtStart(condition: MerchantCondition): boolean {
  switch (condition._tag) {
    case "Fact": {
      const { operator, value } = condition;
      return operator === "="
        ? value === 0
        : operator === "!="
          ? value !== 0
          : operator === "<"
            ? 0 < value
            : operator === "<="
              ? 0 <= value
              : operator === ">"
                ? 0 > value
                : 0 >= value;
    }
    case "EncounterPhase":
    case "StoryPhase":
      return condition.atStart;
    case "CreatureGroup":
      return true;
    case "HiddenLayer":
    case "DisabledEncounter":
    case "Other":
      return false;
  }
}

/** True for a story phase name the atlas reads as a community's default: `default` or `<name>_default`, any case. */
export const isDefaultPhaseName = (name: string): boolean => /(?:^|_)default$/i.test(name);

/** The place among `places` with the smallest summed distance to the others; the first on a tie. */
function medoid(places: ReadonlyArray<TaggedPlace>): TaggedPlace | undefined {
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
interface RawPhase {
  readonly location: MerchantLocation;
  readonly conditions: ReadonlyArray<MerchantCondition>;
}

/** The phases of one spawn source of a template. */
interface Spawn {
  readonly template: MerchantTemplate;
  readonly source: MerchantSource;
  readonly phases: ReadonlyArray<RawPhase>;
}

/** The region's interior instance and floor that hold `position`, as the app picks the floor. */
function interiorAt(
  interiors: InteriorIndex | undefined,
  position: WorldPosition,
): MerchantInterior | undefined {
  if (interiors === undefined) return undefined;
  const floor = locateFloor(interiors, position);
  if (floor === undefined) return undefined;
  const instance = interiors.interiors.find((interior) =>
    interior.floors.some((each) => each.id === floor.id),
  );
  return instance === undefined ? undefined : { instanceId: instance.id, floorId: floor.id };
}

/** The input of the merchant stage of one region. */
export interface MerchantStageInput {
  readonly sources: MerchantSources;
  readonly encounters: ReadonlyArray<EncounterMerchant>;
  readonly places: TagIndex;
  readonly interiors: InteriorIndex | undefined;
  readonly hidden: ReadonlyArray<string>;
}

/** The merchants of one region and the counts behind them. */
export interface RegionMerchants {
  readonly file: MerchantsFile;
  /** Spawn sources considered for the region. */
  readonly found: number;
  readonly outsideRegion: number;
  readonly merged: number;
  readonly phases: {
    readonly found: number;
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

/** Within this many metres two spawns of one template are one merchant. */
const SAME_PLACE = 1;

/** The positions of a spawn's placed phases: action points and cached positions. */
const placesOf = (spawn: Spawn): ReadonlyArray<WorldPosition> =>
  spawn.phases.flatMap(({ location }) =>
    location._tag === "ActionPoint" || location._tag === "Cached" ? [location.position] : [],
  );

/** The spawns of one template, joined where a placed phase of one lies within `SAME_PLACE` of one of another. */
function joinSpawns(spawns: ReadonlyArray<Spawn>): ReadonlyArray<ReadonlyArray<Spawn>> {
  const groups: Array<Array<Spawn>> = [];
  for (const spawn of spawns.toSorted(Order.mapInput(bySource, (each: Spawn) => each.source))) {
    const near = (other: Spawn): boolean =>
      placesOf(spawn).some((a) =>
        placesOf(other).some((b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) <= SAME_PLACE),
      );
    const joined = groups.filter((group) => group.some(near));
    const rest = groups.filter((group) => !group.some(near));
    groups.length = 0;
    groups.push(...rest, [...joined.flat(), spawn]);
  }
  return groups
    .map((group) => group.toSorted(Order.mapInput(bySource, (each: Spawn) => each.source)))
    .toSorted(Order.mapInput(bySource, (group: ReadonlyArray<Spawn>) => group[0]!.source));
}

/**
 * The merchants of `region`, the rules of `docs/data-sources.md`, section Merchants: a spawn
 * source is an encounter creature definition found in the region's layers, or a community entry
 * whose file names one of the region's worlds (or that names none and has an action point in the
 * region). Each phase is located by its cached position, its action points or its encounter.
 * Spawns of one template with a placed phase within `SAME_PLACE` of each other are one merchant.
 * Its default phase is the first that has a place, then whose conditions all hold at the start of
 * a new game, then with the fewest conditions, in source order; the other placed phases are
 * alternatives.
 */
export function resolveMerchants(
  region: Pick<RegionSource, "id" | "worldDirs">,
  input: MerchantStageInput,
  strings: Pick<ExtractContext, "useString" | "useKey">,
): RegionMerchants {
  const { places, interiors, hidden } = input;
  const inRegion = (worlds: ReadonlyArray<string>): boolean =>
    worlds.some((world) => region.worldDirs.includes(world));

  /** The action point location of `tags`, preferring places in `layers`; undefined when no tag is placed. */
  const actionPoint = (
    tags: ReadonlyArray<string>,
    layers: ReadonlyArray<string>,
    schedule: MerchantSchedule,
  ): RawPhase | undefined => {
    for (const tag of tags) {
      const all = places.find(tag);
      const preferred = all.filter((place) => layers.includes(place.depotPath.toLowerCase()));
      const place = medoid(preferred.length > 0 ? preferred : all);
      if (place !== undefined) {
        return {
          location: { _tag: "ActionPoint", position: place.position, tag, schedule },
          conditions: hiddenAtStart(place.depotPath, hidden)
            ? [{ _tag: "HiddenLayer", layer: place.depotPath }]
            : [],
        };
      }
    }
    return undefined;
  };

  /** The location of the occurrences of one phase: a day slot's action point first, then a night slot's. */
  const fromOccurrences = (
    occurrences: ReadonlyArray<Occurrence>,
    fallback: MerchantLocation,
  ): RawPhase => {
    const ordered = [
      ...occurrences.filter((occurrence) => holdsNoon(occurrence.slot)),
      ...occurrences.filter((occurrence) => !holdsNoon(occurrence.slot)),
    ];
    for (const occurrence of ordered) {
      const schedule = holdsNoon(occurrence.slot) ? "day" : "night";
      const found = actionPoint(occurrence.apTags, occurrence.layers, schedule);
      if (found !== undefined) return found;
    }
    const tag = ordered.flatMap((occurrence) => occurrence.apTags)[0];
    return {
      location:
        tag === undefined ? fallback : { _tag: "Unresolved", reason: "tag-not-placed", tag },
      conditions: [],
    };
  };

  const spawns: Array<Spawn> = [];
  let found = 0;
  let outsideRegion = 0;

  for (const encounter of input.encounters) {
    const template = input.sources.templates.get(encounter.template);
    if (template === undefined) continue;
    found++;
    const groups = new Map<string, Array<Occurrence>>();
    for (const occurrence of encounter.occurrences) {
      const key = keyOf(occurrence.conditions);
      groups.set(key, [...(groups.get(key) ?? []), occurrence]);
    }
    const area: MerchantLocation =
      encounter.centre === undefined
        ? { _tag: "Unresolved", reason: "no-position" }
        : { _tag: "EncounterArea", centre: encounter.centre };
    const phases = [...groups.values()].map((occurrences): RawPhase => {
      const resolved = fromOccurrences(occurrences, area);
      return {
        location: resolved.location,
        conditions: [
          ...encounter.conditions,
          ...(occurrences[0]?.conditions ?? []),
          ...resolved.conditions,
        ],
      };
    });
    spawns.push({ template, source: encounter.source, phases });
  }

  for (const community of input.sources.communities) {
    const template = input.sources.templates.get(community.template);
    if (template === undefined) continue;
    const named = inRegion(community.worlds);
    const onlyHere = named && community.worlds.every((world) => region.worldDirs.includes(world));
    const phases = community.phases.map((phase): RawPhase => {
      const conditions: Array<MerchantCondition> = phase.names.map((name) => ({
        _tag: "StoryPhase",
        phase: name,
        atStart: isDefaultPhaseName(name),
      }));
      if (phase.cached !== undefined && onlyHere) {
        return {
          location: { _tag: "Cached", position: phase.cached, phase: phase.names[0] ?? "" },
          conditions,
        };
      }
      const resolved = fromOccurrences(
        phase.slots.map((slot) => ({
          conditions: [],
          slot,
          apTags: slot.apTags,
          layers: slot.layers,
        })),
        { _tag: "Unresolved", reason: "no-position" },
      );
      return { location: resolved.location, conditions: [...conditions, ...resolved.conditions] };
    });
    const placed = phases.some((phase) => phase.location._tag !== "Unresolved");
    if (!named && !placed) continue;
    found++;
    if (!placed && community.worlds.length > 1) {
      outsideRegion++;
      continue;
    }
    spawns.push({ template, source: community.source, phases });
  }

  const phaseCounts = { found: 0, unresolved: 0, repeated: 0 };
  const located = (phase: RawPhase, source: MerchantSource): MerchantPhase => {
    const { location } = phase;
    const position =
      location._tag === "ActionPoint" || location._tag === "Cached" ? location.position : undefined;
    const interior = position === undefined ? undefined : interiorAt(interiors, position);
    return {
      location,
      conditions: distinctConditions(phase.conditions),
      ...(interior === undefined ? {} : { interior }),
      source,
    };
  };
  const rank = (phase: MerchantPhase): ReadonlyArray<number> => [
    phase.location._tag === "Unresolved" ? 1 : 0,
    phase.conditions.every(holdsAtStart) ? 0 : 1,
    phase.conditions.length,
  ];
  const byRank = (a: MerchantPhase, b: MerchantPhase): number => {
    const [left, right] = [rank(a), rank(b)];
    for (const [index, value] of left.entries()) {
      const other = right[index] ?? 0;
      if (value !== other) return value - other;
    }
    return 0;
  };

  const byTemplate = new Map<string, Array<Spawn>>();
  for (const spawn of spawns) {
    byTemplate.set(spawn.template.path, [...(byTemplate.get(spawn.template.path) ?? []), spawn]);
  }
  const records: Array<Omit<Merchant, "id">> = [];
  for (const group of [...byTemplate.values()].flatMap(joinSpawns)) {
    const [{ template }] = group as readonly [Spawn, ...Array<Spawn>];
    const phases = group.flatMap((spawn) =>
      spawn.phases.map((phase) => located(phase, spawn.source)),
    );
    // `toSorted` is stable, so phases of equal rank keep their source order.
    const [first, ...others] = phases.toSorted(byRank);
    if (first === undefined) continue;
    phaseCounts.found += phases.length;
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
    found,
    outsideRegion,
    merged: found - outsideRegion - merchants.length,
    phases: phaseCounts,
  };
}

/**
 * The IDs `<region>/<pinType>/<template name>`, the template's file name without `.w2ent`
 * encoded as a feature tag, with `~1`, `~2` and so on in `bySource` order when several merchants
 * share pin type and template; sorted by ID.
 */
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

/**
 * Writes `merchants.<hash>.json` of `region` into `regionDir` and returns its name, after adding
 * the region's `merchants` and `merchant-phases` coverage rows and one unresolved row per
 * merchant whose default phase has no place.
 */
export function buildMerchants(
  context: Pick<ExtractContext, "coverage" | "useString" | "useKey">,
  region: Pick<RegionSource, "id" | "worldDirs">,
  regionDir: string,
  input: MerchantStageInput,
): { readonly file: string; readonly merchants: ReadonlyArray<Merchant> } {
  const resolved = resolveMerchants(region, input, context);
  const { merchants } = resolved.file;
  context.coverage.source({
    family: "merchants",
    region: region.id,
    found: resolved.found,
    emitted: merchants.length,
    skipped: [
      { reason: "no phase placed in this region", count: resolved.outsideRegion },
      { reason: "same template at the same place as another spawn", count: resolved.merged },
    ],
  });
  const alternatives = merchants.reduce((sum, merchant) => sum + merchant.alternatives.length, 0);
  context.coverage.source({
    family: "merchant-phases",
    region: region.id,
    found: resolved.phases.found,
    emitted: merchants.length + alternatives,
    skipped: [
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
  return { file, merchants };
}

/**
 * Adds the `merchant-templates` coverage row: every template with a merchant component, emitted
 * when a shipped merchant uses it; the others by why not.
 */
export function reportMerchantTemplates(
  context: Pick<ExtractContext, "coverage">,
  sources: MerchantSources,
  encounters: ReadonlyArray<EncounterMerchant>,
  emitted: ReadonlySet<string>,
): void {
  const spawned = new Set([
    ...sources.communities.map((community) => community.template),
    ...encounters.map((encounter) => encounter.template),
  ]);
  let outside = 0;
  let scenes = 0;
  let nowhere = 0;
  for (const path of sources.templates.keys()) {
    if (emitted.has(path)) continue;
    if (spawned.has(path)) outside++;
    else if (sources.inScenes.has(path)) scenes++;
    else nowhere++;
  }
  context.coverage.source({
    family: "merchant-templates",
    found: sources.templates.size,
    emitted: emitted.size,
    skipped: [
      { reason: "spawned only outside the extracted regions", count: outside },
      { reason: "only in scenes", count: scenes },
      { reason: "in no encounter, community or scene", count: nowhere },
    ],
  });
}
