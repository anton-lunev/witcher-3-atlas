import { posix } from "node:path";
import { Schema } from "effect";
import { WorldPosition } from "../../src/data/schema.ts";
import { contentHash } from "../hash.ts";
import { HOLLOW_TREE_MESHES, hiddenAtStart } from "./collectibles.ts";
import { type Cr2wChunk, parseResource } from "./cr2w.ts";
import type { Game, GameResource } from "./game.ts";
import type { RegionInteriors } from "./interiors.ts";
import { FIXED_CONTAINER_CLASSES, type InventoryEntry, inventoryEntries } from "./inventories.ts";
import type { LayerEntity, LayerVisitor } from "./layers.ts";
import type { Bounds } from "./loot.ts";
import { type StoredFields, chunkFields, isRecord, storedFields } from "./stored-fields.ts";

/** The class of a herb (`gameplay/containers/herb.ws`). */
export const HERB_CLASS = "W3Herb";
/** The game's class for diagram and treasure-hunt chests. */
export const TREASURE_HUNT_CLASS = "W3treasureHuntContainer";
/** The class that holds one loot parameter of a template. */
export const LOOT_PARAM_CLASS = "CR4LootParam";
/** A class whose entity without loot is counted as a container without loot, such as a clue stash. */
export const CONTAINER_LIKE = /Container|Stash|Corpse|Beehive/;
/** The `-1` of `minLootParamNumber` and `maxLootParamNumber`: the default, every parameter (`gameplayEntity.ws` lines 65–66). */
export const DEFAULT_PICK = -1;

const TEMPLATE_SUFFIX = ".w2ent";
/** The entity properties naming a container the scripts spawn in its place: `monster_clues.ws`, `monsterNestEntity.ws`. */
const LOOT_ENTITY_PROPERTIES = ["lootEntityTemplate", "lootOnNestDestroyed"];
const decodePosition = Schema.decodeSync(WorldPosition);
const ROOT_CLASS = "CEntityTemplate";

/** One table a loot parameter names. */
export interface ParamTable {
  readonly table: string;
  readonly chance: number | undefined;
}

/** One `CR4LootParam`. */
export interface LootParamDraft {
  readonly name: string;
  readonly tables: ReadonlyArray<ParamTable>;
  /** `usedContainersMin` and `usedContainersMax`; `undefined` when neither is stored. */
  readonly use: Bounds | undefined;
  readonly alwaysPresent: boolean;
}

/** What a template says about the loot of what is placed from it. */
export interface TemplateLoot {
  readonly path: string;
  /** Its own `CR4LootParam`s, then those of its includes and loot entity that it lacks by name. */
  readonly params: ReadonlyArray<LootParamDraft>;
  /** The entity object's `minLootParamNumber` and `maxLootParamNumber`, `undefined` when both are the default. */
  readonly pick: Bounds | undefined;
  readonly lockedByKey: boolean;
  readonly keyItemName: string | undefined;
  /** It includes a mesh of `HOLLOW_TREE_MESHES`, directly or through another template. */
  readonly hollowTree: boolean;
  /** The entity object's `displayName` string ID, else the first of its `includes` that has one. */
  readonly displayName: number | undefined;
  /** The entity object's class, else the template's `entityClass`. */
  readonly entityClass?: string | undefined;
  /** Its own `CInventoryDefinition` entries (docs/data-sources.md, Fixed inventories). */
  readonly inventory?: ReadonlyArray<InventoryEntry>;
  /** Its own inventory entries that name no one item. */
  readonly inventoryUnread?: number;
}

/**
 * A fixed container's inventory as a loot table and the parameter that names it: a short hash of
 * the template's path, which the loot file's `files` already holds (Fixed inventories).
 */
export const fixedTableId = (path: string): string =>
  `${FIXED_PREFIX}${contentHash(new TextEncoder().encode(path)).slice(0, 8)}`;

const FIXED_PREFIX = "inventory ";
// A fixed inventory's parameter is named for the one table it holds.
const isFixedParam = (param: LootParamDraft): boolean =>
  param.name.startsWith(FIXED_PREFIX) && param.tables.every(({ table }) => table === param.name);

/** Which inventory entries a container gives: the loot window's rule, by default none. */
export type FixedEntryRule = (entry: InventoryEntry) => boolean;

/** An entity placed from a template with loot. */
export interface LootPlacement {
  readonly layer: string;
  readonly bundle: string;
  readonly chunk: number;
  readonly className: string;
  readonly guid: string;
  /** The `idTag` GUID, "" when not stored. */
  readonly idTag: string;
  readonly position: WorldPosition;
  readonly template: TemplateLoot;
  /** The placement's own pick, `undefined` when it stores neither number. */
  readonly pick: Bounds | undefined;
  readonly lockedByKey: boolean | undefined;
  readonly keyItemName: string | undefined;
  readonly factOnOpen: string | undefined;
  readonly lootingDisabled: boolean;
  readonly hiddenAtStart: boolean;
  // The tables a quest puts in it (docs/data-sources.md, Quest-placed items).
  readonly placed?: ReadonlyArray<string>;
}

// A positioned entity that carries a tag a quest puts items on. `placement` is absent when it names
// no template or the game lacks it, and is the same object as in `containers` when it holds loot.
export interface TaggedEntity {
  readonly className: string;
  readonly templated: boolean;
  readonly placement: LootPlacement | undefined;
  readonly listed: boolean;
}

/** The counts of what a collector passed over. */
export interface PlacementTally {
  /** Container-like entities whose template has no loot parameter, or no template. */
  noLootParam: number;
  /** Container-like entities whose template is not in the game. */
  missingTemplate: number;
  /** Containers with loot but no stored position. */
  noPosition: number;
  /** Herbs without a stored position. */
  herbNoPosition: number;
}

/** The herbs and containers of the layers its visitor is handed. */
export interface LootPlacementCollector {
  readonly visitor: LayerVisitor;
  readonly herbs: () => ReadonlyArray<LootPlacement>;
  readonly containers: () => ReadonlyArray<LootPlacement>;
  readonly tally: Readonly<PlacementTally>;
  /** `contentHash` of each layer that holds a placement, by depot path. */
  readonly layerHashes: ReadonlyMap<string, string>;
  // The positioned entities of each tag of `tagged`.
  readonly tagged: ReadonlyMap<string, ReadonlyArray<TaggedEntity>>;
}

/** The `min` and `max` of two stored numbers, `undefined` when both are `undefined` or both are the default. */
function pickOf(min: number | undefined, max: number | undefined): Bounds | undefined {
  if ((min ?? DEFAULT_PICK) === DEFAULT_PICK && (max ?? DEFAULT_PICK) === DEFAULT_PICK) {
    return undefined;
  }
  return { min: min ?? DEFAULT_PICK, max: max ?? DEFAULT_PICK };
}

function paramOf(fields: StoredFields): LootParamDraft {
  const min = fields.number("usedContainersMin");
  const max = fields.number("usedContainersMax");
  return {
    name: fields.string("name") ?? "",
    tables: fields.records("containers").map((entry) => ({
      table: entry.string("name") ?? "",
      chance: entry.number("chance"),
    })),
    use:
      min === undefined && max === undefined ? undefined : { min: min ?? 0, max: max ?? min ?? 0 },
    alwaysPresent: fields.boolean("alwaysPresent") ?? false,
  };
}

const paramKey = (param: LootParamDraft): string =>
  param.name === "" ? `tables:${param.tables.map((entry) => entry.table).join("|")}` : param.name;

/**
 * A reader of the loot of each template of `game`, the rule of `docs/data-sources.md`,
 * section Container loot, part The chain: the template's own `CR4LootParam` chunks, then
 * the parameters of its includes and of the loot entity it spawns, recursively, that it has no
 * parameter of the same name for. Each template is read at most once; a template the game lacks is `undefined`.
 */
export function createTemplateLootReader(
  game: Game,
  fixedEntry: FixedEntryRule = () => false,
): (path: string) => TemplateLoot | undefined {
  const known = new Map<string, TemplateLoot | undefined>();
  const reading = new Set<string>();
  const read = (path: string): TemplateLoot | undefined => {
    if (known.has(path)) return known.get(path);
    if (game.find(path) === undefined) {
      known.set(path, undefined);
      return undefined;
    }
    // A template that includes itself through a cycle reads as including nothing more.
    if (reading.has(path)) return undefined;
    reading.add(path);
    const resource = parseResource(game.read(path), path);
    const root = resource.chunks[0];
    const rootFields = root?.className === ROOT_CLASS ? chunkFields(resource, root) : undefined;
    const objectChunk = rootFields?.chunk("entityObject");
    const object: Cr2wChunk | undefined =
      objectChunk === undefined ? undefined : resource.chunks[objectChunk];
    const objectFields = object === undefined ? undefined : chunkFields(resource, object);
    const entityClass = object?.className ?? rootFields?.string("entityClass");
    const inventory = inventoryEntries(resource);
    // A container class's own fixed items read as one more parameter, always present, whose one
    // table is the template's inventory (docs/data-sources.md, Fixed inventories).
    const fixed =
      entityClass !== undefined &&
      FIXED_CONTAINER_CLASSES.has(entityClass) &&
      inventory.entries.some(fixedEntry)
        ? [
            {
              name: fixedTableId(path),
              tables: [{ table: fixedTableId(path), chance: undefined }],
              use: undefined,
              alwaysPresent: true,
            },
          ]
        : [];
    const own = [
      ...resource.chunks
        .filter((chunk) => chunk.className === LOOT_PARAM_CLASS)
        .map((chunk) => paramOf(chunkFields(resource, chunk))),
      ...fixed,
    ];
    const includes = resource.imports
      .map((entry) => entry.path)
      .filter((include) => include.endsWith(TEMPLATE_SUFFIX));
    // The templates `includes` stores; `imports` also lists every template the entity refers to.
    const stored = root?.properties["includes"];
    const stated = new Set(
      Array.isArray(stored)
        ? stored.flatMap((each: unknown) =>
            isRecord(each) && typeof each["import"] === "string" ? [each["import"]] : [],
          )
        : [],
    );
    const spawned = new Set(
      LOOT_ENTITY_PROPERTIES.flatMap((name) => {
        const value = object?.properties[name];
        return isRecord(value) && typeof value["import"] === "string" ? [value["import"]] : [];
      }),
    );
    const params: Array<LootParamDraft> = [...own];
    const names = new Set(params.map(paramKey));
    let hollowTree = includes.some((include) => HOLLOW_TREE_MESHES.has(include));
    const ownName = objectFields?.struct("displayName")?.number("stringId");
    let displayName = ownName === 0 ? undefined : ownName;
    for (const include of includes) {
      const deeper = read(include);
      if (deeper === undefined) continue;
      hollowTree ||= deeper.hollowTree;
      // A name passes down only through `includes`; no spawned loot entity has a readable one
      // (docs/data-sources.md, Container loot, Referred templates).
      if (stated.has(include)) displayName ??= deeper.displayName;
      // Loot comes only from an include or a loot entity the scripts spawn, not from a remains or
      // an appearance's template (docs/data-sources.md, Container loot, Referred templates).
      if (!stated.has(include) && !spawned.has(include)) continue;
      // An inventory a template states itself replaces an included template's: every include pair
      // of the game restates the base's items (docs/data-sources.md, Fixed inventories). A template
      // another only refers to, as a clue stash does its loot entity, is no include.
      const replaced = inventory.entries.length > 0 && stated.has(include);
      for (const param of deeper.params) {
        if (replaced && isFixedParam(param)) continue;
        if (!names.has(paramKey(param))) {
          names.add(paramKey(param));
          params.push(param);
        }
      }
    }
    const loot: TemplateLoot = {
      path,
      params,
      pick: pickOf(
        objectFields?.number("minLootParamNumber"),
        objectFields?.number("maxLootParamNumber"),
      ),
      lockedByKey: objectFields?.boolean("lockedByKey") ?? false,
      keyItemName: objectFields?.string("keyItemName"),
      hollowTree,
      displayName,
      entityClass,
      inventory: inventory.entries,
      inventoryUnread: inventory.unread,
    };
    reading.delete(path);
    known.set(path, loot);
    return loot;
  };
  return read;
}

/**
 * A collector of the herbs and containers in the layers of `game`: each entity with a stored
 * position whose template has a loot parameter (`createTemplateLootReader`). An entity of
 * `HERB_CLASS` is a herb, any other a container. A layer in a group of `hidden` marks its
 * placements `hiddenAtStart`. Container-like entities (`CONTAINER_LIKE`) without loot, and
 * entities whose template the game lacks, are counted in `tally`.
 */
export function createLootPlacementCollector(
  game: Game,
  hidden: ReadonlyArray<string>,
  fixedEntry?: FixedEntryRule,
  tagged: ReadonlySet<string> = new Set(),
): LootPlacementCollector {
  const templateLoot = createTemplateLootReader(game, fixedEntry);
  const herbs: Array<LootPlacement> = [];
  const containers: Array<LootPlacement> = [];
  const tally: PlacementTally = {
    noLootParam: 0,
    missingTemplate: 0,
    noPosition: 0,
    herbNoPosition: 0,
  };
  const layerHashes = new Map<string, string>();
  const taggedEntities = new Map<string, Array<TaggedEntity>>();
  const visitor: LayerVisitor = (entities: ReadonlyArray<LayerEntity>, layer: GameResource) => {
    const isHidden = hiddenAtStart(layer.entry.path, hidden);
    for (const entity of entities) {
      const tags = entity.transform.positionStored
        ? entity.tags.filter((tag) => tagged.has(tag))
        : [];
      const found = entity.template === undefined || game.find(entity.template) !== undefined;
      const loot =
        entity.template === undefined || !found ? undefined : templateLoot(entity.template);
      const hasLoot = loot !== undefined && loot.params.length > 0;
      if (tags.length > 0) {
        const placement =
          loot === undefined ? undefined : placementOf(entity, loot, isHidden, layerHashes);
        const listed = hasLoot && placement !== undefined;
        if (listed) (entity.className === HERB_CLASS ? herbs : containers).push(placement);
        for (const tag of tags) {
          taggedEntities.set(tag, [
            ...(taggedEntities.get(tag) ?? []),
            {
              className: entity.className,
              templated: entity.template !== undefined,
              placement,
              listed,
            },
          ]);
        }
        if (listed) continue;
      }
      if (!found) {
        if (CONTAINER_LIKE.test(entity.className)) tally.missingTemplate++;
        continue;
      }
      if (!hasLoot) {
        if (CONTAINER_LIKE.test(entity.className)) tally.noLootParam++;
        continue;
      }
      if (!entity.transform.positionStored) {
        if (entity.className === HERB_CLASS) {
          tally.herbNoPosition++;
        } else {
          tally.noPosition++;
        }
        continue;
      }
      const placement = placementOf(entity, loot, isHidden, layerHashes);
      (entity.className === HERB_CLASS ? herbs : containers).push(placement);
    }
  };
  const placementOf = (
    entity: LayerEntity,
    loot: TemplateLoot,
    isHidden: boolean,
    hashes: Map<string, string>,
  ): LootPlacement => {
    const fields = storedFields(entity.layer, `chunk ${entity.chunk}`, entity.properties);
    if (!hashes.has(entity.layer)) {
      hashes.set(entity.layer, contentHash(game.read(entity.layer)));
    }
    return {
      layer: entity.layer,
      bundle: entity.bundle,
      chunk: entity.chunk,
      className: entity.className,
      guid: entity.guid,
      idTag: fields.struct("idTag")?.string("guid") ?? "",
      position: decodePosition(entity.transform.position),
      template: loot,
      pick: pickOf(fields.number("minLootParamNumber"), fields.number("maxLootParamNumber")),
      lockedByKey: fields.boolean("lockedByKey"),
      keyItemName: fields.string("keyItemName"),
      factOnOpen: fields.string("factOnContainerOpened"),
      lootingDisabled: fields.boolean("disableLooting") ?? false,
      hiddenAtStart: isHidden,
    };
  };
  return {
    visitor,
    herbs: () => [...herbs],
    containers: () => [...containers],
    tally,
    layerHashes,
    tagged: taggedEntities,
  };
}

/** Each item's `key`, followed by `~1`, `~2` and so on, in the given order, for a key that occurs more than once. */
export function numberedTags<A>(
  items: ReadonlyArray<A>,
  key: (item: A) => string,
): ReadonlyArray<string> {
  const total = new Map<string, number>();
  for (const item of items) total.set(key(item), (total.get(key(item)) ?? 0) + 1);
  const seen = new Map<string, number>();
  return items.map((item) => {
    const plain = key(item);
    if (total.get(plain) === 1) return plain;
    const number = (seen.get(plain) ?? 0) + 1;
    seen.set(plain, number);
    return `${plain}~${number}`;
  });
}

/** A placement's floor and its interior, or `undefined` when it stands on none. */
export type FloorLocator = (
  position: WorldPosition,
) => { readonly interior: string; readonly floor: string } | undefined;

/**
 * The floor of `interiors` at a position by the pins' rule (`RegionInteriors.floorAt`,
 * `locateOnPicture`), so a container, a herb, a pin and a quest marker at one spot share a floor.
 */
export function floorLocator(
  interiors: Pick<RegionInteriors, "index" | "floorAt"> | undefined,
): FloorLocator {
  if (interiors === undefined) return () => undefined;
  const interiorOf = new Map(
    interiors.index.interiors.flatMap((interior) =>
      interior.floors.map((floor) => [floor.id, interior.id] as const),
    ),
  );
  return (position) => {
    const floor = interiors.floorAt(position);
    const interior = floor === undefined ? undefined : interiorOf.get(floor);
    return floor === undefined || interior === undefined ? undefined : { interior, floor };
  };
}

type NamedContainerKind = "chest" | "barrel" | "sack" | "crate" | "corpse" | "other";

// Whole-word match for English display names, so compound words like "strongbox" do not match "box".
export function kindWord(text: string): NamedContainerKind {
  return /\b(?:corpses?|remains|bod(?:y|ies)|dead)\b/.test(text)
    ? "corpse"
    : /\bbarrels?\b/.test(text)
      ? "barrel"
      : /\b(?:chests?|trunks?)\b/.test(text)
        ? "chest"
        : /\b(?:sacks?|bags?)\b/.test(text)
          ? "sack"
          : /\b(?:crates?|box(?:es)?)\b/.test(text)
            ? "crate"
            : "other";
}

function kindInPath(text: string): NamedContainerKind {
  return /corpse|remains|body|dead/.test(text)
    ? "corpse"
    : /barrel/.test(text)
      ? "barrel"
      : /chest|trunk/.test(text)
        ? "chest"
        : /sack|bag/.test(text)
          ? "sack"
          : /crate|box/.test(text)
            ? "crate"
            : "other";
}

/** The kind of container a template's file name suggests (Container loot, Kinds). */
export function kindByName(templatePath: string): NamedContainerKind {
  const path = templatePath.toLowerCase();
  const byFile = kindInPath(posix.basename(path));
  return byFile === "other" ? kindInPath(posix.dirname(path)) : byFile;
}

/** Remembers placements by a key and answers whether one of the same key was near a position. */
export interface NearIndex {
  readonly near: (key: string, position: WorldPosition) => boolean;
  /** The first added position (the object that `add` got) the grid scan finds in range, not the closest; or `undefined`. */
  readonly firstNear: (key: string, position: WorldPosition) => WorldPosition | undefined;
  readonly add: (key: string, position: WorldPosition) => void;
}

/** A `NearIndex` on a grid of `metres`, which looks at the 27 cells around a position; `strict` excludes `metres` itself. */
export function createNearIndex(
  metres: number,
  options: { readonly strict?: boolean } = {},
): NearIndex {
  const within = (distance: number): boolean =>
    options.strict === true ? distance < metres : distance <= metres;
  const cells = new Map<string, Array<WorldPosition>>();
  const cell = (key: string, x: number, y: number, z: number): string => `${key}|${x}|${y}|${z}`;
  const index = (value: number): number => Math.floor(value / metres);
  const firstNear = (key: string, position: WorldPosition): WorldPosition | undefined => {
    const [cx, cy, cz] = [index(position.x), index(position.y), index(position.z)];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const others = cells.get(cell(key, cx + dx, cy + dy, cz + dz)) ?? [];
          const found = others.find((other) =>
            within(Math.hypot(other.x - position.x, other.y - position.y, other.z - position.z)),
          );
          if (found !== undefined) {
            return found;
          }
        }
      }
    }
    return undefined;
  };
  return {
    firstNear,
    near: (key, position) => firstNear(key, position) !== undefined,
    add: (key, position) => {
      const at = cell(key, index(position.x), index(position.y), index(position.z));
      cells.set(at, [...(cells.get(at) ?? []), position]);
    },
  };
}
