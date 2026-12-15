import { Order } from "effect";
import type { MerchantCondition } from "../../src/data/schema.ts";
import { hiddenAtStart } from "./collectibles.ts";
import { type Cr2wChunk, type Resource, findResource, readResource } from "./cr2w.ts";
import { type Game, cachedByPath } from "./game.ts";
import type { LayerEntity } from "./layers.ts";
import {
  type StoredFields,
  chunkFields,
  chunkOf,
  isRecord,
  storedFields,
} from "./stored-fields.ts";

// An encounter's spawn tree, walked for the creatures a predicate wants (docs/data-sources.md,
// Merchants, Encounters). Merchants, quest givers, Gwent players and monsters share it.
export const ENCOUNTER_CLASS = "CEncounter";
const SPAWN_TREE_SUFFIX = ".spawntree";
const DEFINITION_CLASS = "CEncounterCreatureDefinition";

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

// A creature definition: the template it spawns, the tree file that defines it (undefined for the
// encounter's own), its `totalSpawnLimit`, the tags it gives the creatures it spawns, and whether it
// replaces an included tree's definition of its name (`override`).
export interface Definition {
  readonly template: string;
  readonly spawnTree: string | undefined;
  readonly limit: number | undefined;
  readonly tags: ReadonlyArray<string>;
  readonly override: boolean;
}

// A time slot of the day in seconds; `end` may be smaller than `begin` when it runs past midnight.
export interface Slot {
  readonly begin: number;
  readonly end: number;
}

// What a creature entry's level initializer does (encounterInitializers.ws): `SetLevel(level)`, or
// `SetLevel(GetLevel() + level)`.
export type LevelChange =
  | { readonly _tag: "Set"; readonly level: number }
  | { readonly _tag: "Add"; readonly level: number };

const LEVEL_INITIALIZERS: ReadonlyMap<string, LevelChange["_tag"]> = new Map([
  ["ISpawnSetNPCLevelInitializer", "Set"],
  ["ISpawnAddNPCLevelInitializer", "Add"],
]);

// One place in a spawn tree or timetable where a creature is put to work.
export interface Occurrence {
  readonly conditions: ReadonlyArray<MerchantCondition>;
  readonly slot: Slot | undefined;
  readonly apTags: ReadonlyArray<string>;
  // Layers a community action names, in depot path form; empty for an encounter.
  readonly layers: ReadonlyArray<string>;
  // The creature entry's level initializer, the last when it has several, as they run in order.
  readonly level?: LevelChange | undefined;
  // The attitude group a `CSpawnTreeInitializerAttitude` gives at spawn: the entry's, else its party's.
  readonly attitudeGroup?: string | undefined;
  // The tag of the area the creature guards (`CSpawnTreeInitializerGuardArea.guardAreaTag`).
  readonly guardArea?: string | undefined;
}

export const ATTITUDE_INITIALIZER = "CSpawnTreeInitializerAttitude";
const GUARD_AREA_INITIALIZER = "CSpawnTreeInitializerGuardArea";

// A guard area tag on the way down the tree; `holds` when its initializer overrides deeper ones.
interface GuardArea {
  readonly tag: string;
  readonly holds: boolean;
}

// A deeper guard area replaces the outer one unless that sets `overrideDeepInitializers`, as the
// living world's branches do over their included templates' generic tags (data-sources, Monsters).
function guardAreaOf(
  file: Resource,
  handles: ReadonlyArray<number>,
  outer: GuardArea | undefined,
): GuardArea | undefined {
  if (outer?.holds === true) return outer;
  let area = outer;
  for (const index of handles) {
    const initializer = file.chunks[index];
    if (initializer?.className !== GUARD_AREA_INITIALIZER) continue;
    const fields = chunkFields(file, initializer);
    const tag = fields.string("guardAreaTag");
    if (tag === undefined || tag === "") continue;
    area = { tag, holds: fields.boolean("overrideDeepInitializers") === true };
  }
  return area;
}

// The last attitude initializer's group among the chunks `handles` point to.
export function attitudeGroupOf(
  file: Resource,
  handles: ReadonlyArray<number>,
): string | undefined {
  let group: string | undefined;
  for (const index of handles) {
    const initializer = file.chunks[index];
    if (initializer?.className !== ATTITUDE_INITIALIZER) continue;
    group = chunkFields(file, initializer).string("attitudeGroup") ?? group;
  }
  return group;
}

function levelChangeOf(file: Resource, chunk: Cr2wChunk): LevelChange | undefined {
  let change: LevelChange | undefined;
  for (const index of handlesIn(chunk.properties["initializers"], [])) {
    const initializer = file.chunks[index];
    const tag =
      initializer === undefined ? undefined : LEVEL_INITIALIZERS.get(initializer.className);
    if (initializer === undefined || tag === undefined) continue;
    change = { _tag: tag, level: chunkFields(file, initializer).finite("level") ?? 0 };
  }
  return change;
}

// A wanted creature of a spawn tree with its occurrences in tree order.
export interface WalkedCreature {
  readonly name: string;
  readonly definition: Definition;
  readonly occurrences: Array<Occurrence>;
}

export const timeOf = (fields: StoredFields | undefined): number =>
  fields?.finite("m_seconds") ?? 0;

// The handles to chunks in a decoded value, in order; a null handle is skipped.
export function handlesIn(value: unknown, out: Array<number>): Array<number> {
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

// The creature definitions among `chunks`: definition name to template and defining tree.
export function definitionsOf(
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
      definitions.set(name, {
        template,
        spawnTree,
        limit: fields.finite("totalSpawnLimit"),
        tags: fields.strings("tags") ?? [],
        override: fields.boolean("override") === true,
      });
    }
  }
  return definitions;
}

// The chunks `owner`'s handle field `field` points at.
const pointed = (resource: Resource, owner: Cr2wChunk, field: string): ReadonlyArray<Cr2wChunk> =>
  handlesIn(owner.properties[field], []).flatMap((index) => {
    const chunk = resource.chunks[index];
    return chunk === undefined ? [] : [chunk];
  });

// The `.spawntree` files whose definitions, or those of a tree they include, spawn a template
// `wanted` accepts.
export function spawnTreesFor(
  game: Game,
  wanted: (template: string) => boolean,
): ReadonlySet<string> {
  const includes = new Map<string, ReadonlyArray<string>>();
  const trees = new Set<string>();
  for (const { entry } of game.list(SPAWN_TREE_SUFFIX)) {
    const resource = readResource(game, entry.path);
    const definitions = definitionsOf(resource, resource.chunks, entry.path);
    if ([...definitions.values()].some((definition) => wanted(definition.template))) {
      trees.add(entry.path);
    }
    includes.set(
      entry.path,
      resource.chunks
        .filter((chunk) => chunk.className === "CSpawnTreeIncludeTreeNode")
        .flatMap((chunk) => chunkFields(resource, chunk).importPath("spawnTree") ?? []),
    );
  }
  for (let grown = true; grown;) {
    grown = false;
    for (const [tree, included] of includes) {
      if (!trees.has(tree) && included.some((path) => trees.has(path))) {
        trees.add(tree);
        grown = true;
      }
    }
  }
  return trees;
}

// A spawn tree condition as the atlas records it.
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

// The action point tags of the chunks reachable from `start`: selectors' `apTags` and spawners' `spawner.tags`.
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
  // The action point tags of an enclosing party entry's initializers.
  readonly inherited: ReadonlyArray<string>;
  readonly attitudeGroup?: string | undefined;
  readonly guardArea?: GuardArea | undefined;
}

// A walked tree: the wanted creatures its nodes put to work, by definition name and defining
// tree, and the wanted definitions of the encounter and its included trees that no node reached names.
export interface WalkedTree {
  readonly creatures: ReadonlyArray<WalkedCreature>;
  readonly unnamed: ReadonlyArray<{ readonly name: string; readonly definition: Definition }>;
}

export function walkSpawnTree(
  loadTree: (path: string) => Resource | undefined,
  resource: Resource,
  root: number,
  definitions: ReadonlyMap<string, Definition>,
  wanted: (template: string) => boolean,
): WalkedTree {
  const found = new Map<string, WalkedCreature>();
  const defined = new Map<string, { readonly name: string; readonly definition: Definition }>();
  const keyOf = (name: string, definition: Definition): string =>
    `${name}\u0000${definition.spawnTree ?? ""}`;
  const define = (all: ReadonlyMap<string, Definition>): void => {
    for (const [name, definition] of all) {
      if (wanted(definition.template)) defined.set(keyOf(name, definition), { name, definition });
    }
  };
  // Definitions an included tree's own replaced: no spawn unless a node outside the tree names them.
  const shadowed = new Set<string>();
  define(definitions);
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
        const phases = pointed(file, chunk, "spawnPhases");
        for (const [order, phase] of phases.entries()) {
          const name = chunkFields(file, phase).string("nodeName") ?? "";
          // A single unnamed phase leaves nothing to choose, so it adds no condition.
          const own: ReadonlyArray<MerchantCondition> =
            phases.length === 1 && name === ""
              ? []
              : [
                  {
                    _tag: "EncounterPhase",
                    ...(name === "" ? {} : { phase: name }),
                    first: order === 0,
                  },
                ];
          visit(file, phase.index, { ...context, conditions: [...context.conditions, ...own] });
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
          // The included tree's own definition wins unless the including one sets `override`
          // (docs/data-sources.md, Merchants, Encounters).
          const merged = new Map(context.definitions);
          for (const [name, definition] of own) {
            const outer = context.definitions.get(name);
            if (outer?.override === true) continue;
            if (outer !== undefined) shadowed.add(keyOf(name, outer));
            merged.set(name, definition);
          }
          define(merged);
          for (const node of pointed(tree, treeRoot, "rootNode")) {
            visit(tree, node.index, { ...context, definitions: merged });
          }
        }
        break;
      }
      case "CSpawnTreeDecoratorInitializersList":
        children({
          ...context,
          guardArea: guardAreaOf(
            file,
            handlesIn(chunk.properties["topInitializers"], []),
            context.guardArea,
          ),
        });
        break;
      case "CCreaturePartyEntry":
        children({
          ...context,
          guardArea: guardAreaOf(
            file,
            handlesIn(chunk.properties["initializers"], []),
            context.guardArea,
          ),
          inherited: [
            ...context.inherited,
            ...actionPointTags(file, handlesIn(chunk.properties["initializers"], [])),
          ],
          attitudeGroup:
            attitudeGroupOf(file, handlesIn(chunk.properties["initializers"], [])) ??
            context.attitudeGroup,
        });
        break;
      default: {
        const name = fields.string("creatureDefinition");
        const definition = name === undefined ? undefined : context.definitions.get(name);
        if (name !== undefined && definition !== undefined && wanted(definition.template)) {
          const key = keyOf(name, definition);
          const entry = found.get(key) ?? { name, definition, occurrences: [] };
          found.set(key, entry);
          const level = levelChangeOf(file, chunk);
          const initializers = handlesIn(chunk.properties["initializers"], []);
          const attitudeGroup = attitudeGroupOf(file, initializers) ?? context.attitudeGroup;
          const guardArea = guardAreaOf(file, initializers, context.guardArea)?.tag;
          entry.occurrences.push({
            ...(attitudeGroup === undefined ? {} : { attitudeGroup }),
            ...(guardArea === undefined ? {} : { guardArea }),
            conditions: context.conditions,
            slot: context.slot,
            apTags: [...new Set([...context.inherited, ...actionPointTags(file, [chunk.index])])],
            layers: [],
            ...(level === undefined ? {} : { level }),
          });
        } else {
          children(context);
        }
      }
    }
    onPath.delete(key);
  };
  visit(resource, root, { conditions: [], slot: undefined, definitions, inherited: [] });
  type Named = { readonly name: string; readonly definition: Definition };
  const byName = Order.combine(
    Order.mapInput(Order.String, (creature: Named) => creature.name),
    Order.mapInput(Order.String, (creature: Named) => creature.definition.spawnTree ?? ""),
  );
  return {
    creatures: [...found.values()].toSorted(byName),
    unnamed: [...defined]
      .filter(([key]) => !found.has(key) && !shadowed.has(key))
      .map(([, creature]) => creature)
      .toSorted(byName),
  };
}

// One walked encounter: its stored fields, the conditions of the encounter itself (hidden layer,
// disabled at start) and its tree's wanted creatures.
export interface WalkedEncounter extends WalkedTree {
  readonly fields: StoredFields;
  readonly conditions: ReadonlyArray<MerchantCondition>;
}

// Walks a layer's `CEncounter` when its own definitions or a tree its layer imports (one of
// `trees`) spawn a wanted template; undefined for any other entity or encounter. Trees load once.
export function createEncounterWalker(
  game: Game,
  wanted: (template: string) => boolean,
  trees: ReadonlySet<string>,
  hidden: ReadonlyArray<string>,
): (entity: LayerEntity, resource: Resource) => WalkedEncounter | undefined {
  const loadTree = cachedByPath((path) => findResource(game, path));
  return (entity, resource) => {
    if (entity.className !== ENCOUNTER_CLASS) return undefined;
    const own = definitionsOf(resource, entity.components, undefined);
    const includesWanted = resource.imports.some((entry) => trees.has(entry.path));
    if (![...own.values()].some((definition) => wanted(definition.template)) && !includesWanted) {
      return undefined;
    }
    const fields = storedFields(entity.layer, `chunk ${entity.chunk}`, entity.properties);
    const root = fields.chunk("spawnTree");
    if (root === undefined) return undefined;
    const conditions: Array<MerchantCondition> = [];
    if (hiddenAtStart(entity.layer, hidden)) {
      conditions.push({ _tag: "HiddenLayer", layer: entity.layer });
    }
    if (fields.boolean("enabled") === false) conditions.push({ _tag: "DisabledEncounter" });
    return { fields, conditions, ...walkSpawnTree(loadTree, resource, root, own, wanted) };
  };
}
