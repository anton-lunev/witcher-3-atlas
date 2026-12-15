import { Order, Schema } from "effect";
import {
  type ItemIconFile,
  type LootEntry,
  type LootGiver,
  LootFile,
  type LootOdds,
  type LootTable,
  type SourceFile,
  type StringId,
} from "../../src/data/schema.ts";
import { contentHash, writeHashed } from "../hash.ts";
import { decodeQuestId } from "./ids.ts";
import { CorruptInput } from "./errors.ts";
import type { Game } from "./game.ts";
import { stableJson } from "./json.ts";
import { keyHash } from "./locales.ts";
import type { ExtractContext } from "./run.ts";
import type { TemplateScan } from "./template-scan.ts";
import { type XmlElement, elementsUnder, parseXml, readXml } from "./xml.ts";

/** The item definition folders the game reads: the base one and each add-on's, never `items_plus` (Loot definitions, C3). */
const ITEMS_FOLDER = /^(?:dlc\/[^/]+\/data\/)?gameplay\/items\/[^/]+\.xml$/;
/** The New Game+ folders, compared with `ITEMS_FOLDER` for the coverage report only. */
const ITEMS_PLUS_FOLDER = /^(?:dlc\/[^/]+\/data\/)?gameplay\/items_plus\/[^/]+\.xml$/;
/** The tag of a quest item (`IsItemQuest`, `inventoryComponent.ws`). */
export const QUEST_TAG = "Quest";
/** The quality from which the game autosaves on pick-up: relic and above (`inventoryComponent.ws` lines 5089–5106). */
export const RELIC_QUALITY = 4;
/** The chance from which an entry is always drawn when its table rolls once per entry. */
export const CERTAIN_CHANCE = 100;

export interface Bounds {
  readonly min: number;
  readonly max: number;
}

/** One `<loot_entry>`. */
export interface LootEntryDraft {
  readonly item: string;
  readonly quantity: Bounds;
  readonly level: Bounds;
  /** `undefined` when not written; the game's value is then -1, a pool entry. */
  readonly chance: number | undefined;
}

/** One `<loot>` table. */
export interface LootTableDraft {
  readonly name: string;
  /** An index in `LootIndex.files`. */
  readonly file: number;
  readonly rolls: Bounds;
  readonly level: Bounds;
  readonly chance: number | undefined;
  readonly entries: ReadonlyArray<LootEntryDraft>;
  /** A template's own inventory (Fixed inventories): each entry given on its own, none drawn. */
  readonly fixed?: boolean;
  // Items a quest puts in one container (Quest-placed items): each given on its own, none drawn.
  readonly placed?: boolean;
}

/** One `<item>`. */
export interface ItemDraft {
  readonly name: string;
  readonly category: string;
  readonly nameKey: string | undefined;
  readonly quality: number | undefined;
  readonly quest: boolean;
  /** What the item tooltip reads; absent for an item no item file defines. */
  readonly definition?: ItemDefinition;
}

/** The fields of an `<item>` the item icon and the item tooltip read (Item tooltip, docs/data-sources.md). */
export interface ItemDefinition {
  /** `icon_path`, under `gameplay/gui_new/`. */
  readonly icon: string | undefined;
  /** The depot path of the file that defines it, last. */
  readonly file?: string;
  /** The add-on folder of the defining file, `dlc/<name>/data/`, or `""` for the base game. */
  readonly folder: string;
  readonly descriptionKey: string | undefined;
  readonly price: number | undefined;
  readonly tags: ReadonlyArray<string>;
  readonly abilities: ReadonlyArray<string>;
}

/** One attribute of an `<ability>`: the element's name, `type`, `min` and `max`. */
export interface AbilityAttribute {
  readonly name: string;
  readonly type: string;
  readonly min: number;
  readonly max: number;
}

/** A crafting diagram (`<schematic>`) or an alchemy or cooking formula (`<recipe>`). */
interface CraftDraft {
  readonly kind: "Schematic" | "Recipe";
  readonly name: string;
  readonly crafted: string;
  readonly quantity: number;
  readonly ingredients: ReadonlyArray<{ readonly item: string; readonly quantity: number }>;
}

/** What the items folders define, by name, and the counts the coverage report needs. */
export interface LootIndex {
  readonly files: ReadonlyArray<SourceFile>;
  readonly tables: ReadonlyMap<string, LootTableDraft>;
  readonly items: ReadonlyMap<string, ItemDraft>;
  /** Every ability's attributes, by name; a later definition replaces an earlier one. */
  readonly abilities?: ReadonlyMap<string, ReadonlyArray<AbilityAttribute>>;
  /** Each ability's `<tags>`, by name, for the abilities that have any. */
  readonly abilityTags?: ReadonlyMap<string, ReadonlyArray<string>>;
  /** Diagrams and formulae, by the item that teaches them (`name_name`). */
  readonly crafts?: ReadonlyMap<string, CraftDraft>;
  readonly tablesRead: number;
  readonly itemsRead: number;
  /** Each `items_plus` file whose definitions differ from its `items` twin, with what differs. */
  readonly plusDifferences: ReadonlyArray<{ readonly file: string; readonly reason: string }>;
  /** The template pass whose tables were added (`withTemplateTables`). */
  readonly templates?: TemplateScan;
}

interface Definitions {
  readonly tables: ReadonlyArray<Omit<LootTableDraft, "file">>;
  readonly items: ReadonlyArray<
    Omit<ItemDraft, "quality" | "definition"> & {
      readonly abilities: ReadonlyArray<string>;
      readonly extra: Omit<ItemDefinition, "abilities" | "folder">;
    }
  >;
  readonly abilities: ReadonlyArray<readonly [string, number]>;
  readonly attributes: ReadonlyArray<
    readonly [string, ReadonlyArray<AbilityAttribute>, ReadonlyArray<string>]
  >;
  readonly crafts: ReadonlyArray<CraftDraft>;
}

// Children of an `<ability>` that are not attributes.
const NOT_ATTRIBUTES = new Set(["tags"]);

const DEFAULT_QUANTITY = 1;
const DEFAULT_LEVEL = 0;

/** The definitions of one parsed file: loot tables, items with their base abilities, and ability qualities. */
function definitionsOf(root: XmlElement, file: string): Definitions {
  const number = (element: XmlElement, name: string, fallback: number): number => {
    const raw = element.attributes.get(name);
    if (raw === undefined) return fallback;
    const value = Number(raw.trim());
    if (raw.trim() === "" || !Number.isFinite(value)) {
      throw new CorruptInput({
        file,
        offset: 0,
        reason: `${element.name} ${element.attributes.get("name") ?? ""}: ${name} "${raw}" is not a number`,
      });
    }
    return value;
  };
  const bounds = (element: XmlElement, prefix: string, fallback: number): Bounds => ({
    min: number(element, `${prefix}_min`, fallback),
    max: number(element, `${prefix}_max`, fallback),
  });
  const optional = (element: XmlElement, name: string): number | undefined =>
    element.attributes.has(name) ? number(element, name, 0) : undefined;
  const named = (element: XmlElement): string => {
    const name = element.attributes.get("name");
    if (name === undefined || name === "") {
      throw new CorruptInput({ file, offset: 0, reason: `a ${element.name} has no name` });
    }
    return name;
  };
  const childText = (element: XmlElement, name: string): ReadonlyArray<string> =>
    element.children.filter((child) => child.name === name).map((child) => child.text);

  return {
    tables: elementsUnder(root, "loot_definitions", "loot").map((loot) => ({
      name: named(loot),
      rolls: bounds(loot, "quantity", DEFAULT_QUANTITY),
      level: bounds(loot, "player_level", DEFAULT_LEVEL),
      chance: optional(loot, "chance"),
      entries: loot.children
        .filter((child) => child.name === "loot_entry")
        .map((entry) => ({
          item: named(entry),
          quantity: bounds(entry, "quantity", DEFAULT_QUANTITY),
          level: bounds(entry, "player_level", DEFAULT_LEVEL),
          chance: optional(entry, "chance"),
        })),
    })),
    items: elementsUnder(root, "items", "item").map((item) => ({
      name: named(item),
      category: item.attributes.get("category") ?? "",
      nameKey: item.attributes.get("localisation_key_name") || undefined,
      quest: childText(item, "tags")
        .flatMap((tags) => tags.split(","))
        .some((tag) => tag.trim() === QUEST_TAG),
      abilities: item.children
        .filter((child) => child.name === "base_abilities")
        .flatMap((list) => childText(list, "a"))
        .map((name) => name.trim()),
      extra: {
        icon: item.attributes.get("icon_path") || undefined,
        descriptionKey: item.attributes.get("localisation_key_description") || undefined,
        price: optional(item, "price"),
        tags: childText(item, "tags")
          .flatMap((tags) => tags.split(","))
          .map((tag) => tag.trim())
          .filter((tag) => tag !== ""),
      },
    })),
    attributes: elementsUnder(root, "abilities", "ability").map((ability) => [
      named(ability),
      ability.children
        .filter((child) => !NOT_ATTRIBUTES.has(child.name))
        .flatMap((child) => {
          // An attribute the tooltip cannot show is passed over, not an error: the loot never reads it.
          const min = Number(child.attributes.get("min") ?? Number.NaN);
          const max = Number(child.attributes.get("max") ?? min);
          if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
          return [{ name: child.name, type: child.attributes.get("type") ?? "", min, max }];
        }),
      childText(ability, "tags")
        .flatMap((text) => text.split(","))
        .map((tag) => tag.trim())
        .filter((tag) => tag !== ""),
    ]),
    crafts: [
      ...elementsUnder(root, "custom", "crafting_schematics").flatMap((list) =>
        list.children.filter((child) => child.name === "schematic"),
      ),
      ...elementsUnder(root, "custom", "alchemy_recipes").flatMap((list) =>
        list.children.filter((child) => child.name === "recipe"),
      ),
      ...elementsUnder(root, "custom", "cooking_recipes").flatMap((list) =>
        list.children.filter((child) => child.name === "recipe"),
      ),
    ].flatMap((craft): ReadonlyArray<CraftDraft> => {
      const name = craft.attributes.get("name_name") ?? "";
      const crafted =
        craft.attributes.get("craftedItem_name") ?? craft.attributes.get("cookedItem_name") ?? "";
      if (name === "" || crafted === "") return [];
      return [
        {
          kind: craft.name === "schematic" ? "Schematic" : "Recipe",
          name,
          crafted,
          quantity: number(
            craft,
            craft.name === "schematic" ? "craftedItemQuantity" : "cookedItemQuantity",
            1,
          ),
          ingredients: craft.children
            .filter((child) => child.name === "ingredients")
            .flatMap((list) => list.children.filter((child) => child.name === "ingredient"))
            .flatMap((ingredient) => {
              const item = ingredient.attributes.get("item_name") ?? "";
              return item === "" ? [] : [{ item, quantity: number(ingredient, "quantity", 1) }];
            }),
        },
      ];
    }),
    abilities: elementsUnder(root, "abilities", "ability").flatMap((ability) => {
      const qualities = ability.children
        .filter((child) => child.name === "quality")
        .map((quality) => number(quality, "min", 0));
      return qualities.length === 0 ? [] : [[named(ability), Math.max(...qualities)] as const];
    }),
  };
}

/** The files of `pattern`: the base game's first, then each add-on's, each group in path order. */
function filesOf(game: Game, pattern: RegExp) {
  const files = game.list(".xml").filter((resource) => pattern.test(resource.entry.path));
  const isAddOn = (path: string): boolean => path.startsWith("dlc/");
  return [
    ...files.filter((resource) => !isAddOn(resource.entry.path)),
    ...files.filter((resource) => isAddOn(resource.entry.path)),
  ];
}

const tableKey = (table: Omit<LootTableDraft, "file">): string => JSON.stringify(table);
// The fields the tooltip reads are left out, so the items_plus rows count what they counted before.
const itemKey = (item: Definitions["items"][number]): string =>
  JSON.stringify({ ...item, extra: undefined });

/** What differs between the definitions of an `items` file and its `items_plus` twin, or `undefined` when nothing does. */
function difference(base: Definitions | undefined, plus: Definitions): string | undefined {
  const count = <T>(
    left: ReadonlyArray<T>,
    right: ReadonlyArray<T>,
    name: (value: T) => string,
    key: (value: T) => string,
  ) => {
    const before = new Map(left.map((value) => [name(value), key(value)]));
    const after = new Map(right.map((value) => [name(value), key(value)]));
    return {
      changed: [...after].filter(([id, value]) => before.has(id) && before.get(id) !== value)
        .length,
      added: [...after.keys()].filter((id) => !before.has(id)).length,
      removed: [...before.keys()].filter((id) => !after.has(id)).length,
    };
  };
  const tables = count(base?.tables ?? [], plus.tables, (table) => table.name, tableKey);
  const items = count(base?.items ?? [], plus.items, (item) => item.name, itemKey);
  const parts = [
    ...(base === undefined ? ["no items twin"] : []),
    ...(["changed", "added", "removed"] as const).flatMap((what) => [
      ...(tables[what] === 0 ? [] : [`tables ${what}: ${tables[what]}`]),
      ...(items[what] === 0 ? [] : [`items ${what}: ${items[what]}`]),
    ]),
  ];
  return parts.length === 0 ? undefined : parts.join("; ");
}

/**
 * The loot tables and items of `game`, the rules of `docs/data-sources.md`, section Loot
 * definitions: every `<loot>` under `<loot_definitions>`, `<item>` under `<items>` and
 * `<ability>` under `<abilities>` of the files of `ITEMS_FOLDER`, the base game's first and
 * then the add-ons', each in path order; a name defined again in a later file takes the later
 * definition. An item's quality is the highest `<quality min>` of its base abilities, found
 * in any of these files. Each `items_plus` file is compared with its twin for the coverage
 * report. Throws `CorruptInput` for a file that is not XML or a number that does not parse.
 */
export function readLootIndex(game: Game): LootIndex {
  const files: Array<SourceFile> = [];
  const tables = new Map<string, LootTableDraft>();
  const items = new Map<
    string,
    Definitions["items"][number] & { readonly folder: string; readonly file: string }
  >();
  const abilities = new Map<string, number>();
  const attributes = new Map<string, ReadonlyArray<AbilityAttribute>>();
  const abilityTags = new Map<string, ReadonlyArray<string>>();
  const crafts = new Map<string, CraftDraft>();
  const parsed = new Map<string, Definitions>();
  let tablesRead = 0;
  let itemsRead = 0;
  for (const resource of filesOf(game, ITEMS_FOLDER)) {
    const path = resource.entry.path;
    const bytes = game.read(path);
    const definitions = definitionsOf(parseXml(bytes, path), path);
    parsed.set(path, definitions);
    for (const [name, list, tags] of definitions.attributes) {
      attributes.set(name, list);
      if (tags.length) abilityTags.set(name, tags);
      else abilityTags.delete(name);
    }
    for (const craft of definitions.crafts) crafts.set(craft.name, craft);
    if (definitions.tables.length === 0 && definitions.items.length === 0) {
      for (const [name, quality] of definitions.abilities) abilities.set(name, quality);
      continue;
    }
    const file = files.length;
    files.push({ bundle: resource.bundle, depotPath: path, contentHash: contentHash(bytes) });
    tablesRead += definitions.tables.length;
    itemsRead += definitions.items.length;
    for (const table of definitions.tables) tables.set(table.name, { ...table, file });
    const folder = /^dlc\/[^/]+\/data\//.exec(path)?.[0] ?? "";
    for (const item of definitions.items) items.set(item.name, { ...item, folder, file: path });
    for (const [name, quality] of definitions.abilities) abilities.set(name, quality);
  }

  const plusDifferences = filesOf(game, ITEMS_PLUS_FOLDER).flatMap((resource) => {
    const path = resource.entry.path;
    const plus = definitionsOf(readXml(game, path), path);
    const reason = difference(parsed.get(path.replace("/items_plus/", "/items/")), plus);
    return reason === undefined ? [] : [{ file: path, reason }];
  });

  const withQuality = new Map<string, ItemDraft>();
  for (const [name, { abilities: names, extra, folder, file, ...item }] of items) {
    const qualities = names.flatMap((ability) => abilities.get(ability) ?? []);
    const best = qualities.length === 0 ? undefined : Math.max(...qualities);
    withQuality.set(name, {
      ...item,
      quality:
        best !== undefined && Number.isInteger(best) && best >= 1 && best <= 5 ? best : undefined,
      definition: { ...extra, folder, file, abilities: names },
    });
  }
  return {
    files,
    tables,
    items: withQuality,
    abilities: attributes,
    abilityTags,
    crafts,
    tablesRead,
    itemsRead,
    plusDifferences,
  };
}

const unstated = (entry: LootEntryDraft): boolean => entry.chance === undefined || entry.chance < 0;
const certain = (entry: LootEntryDraft): boolean =>
  entry.chance !== undefined && entry.chance >= CERTAIN_CHANCE;

/**
 * The odds of `entry` in `table` (Container loot, Randomness). A table covers every entry when
 * it rolls at least once per entry and has no table chance below `CERTAIN_CHANCE`. An entry of
 * `CERTAIN_CHANCE` or more is `Guaranteed` in such a table and `Stated` otherwise. An entry
 * without a chance, or with a negative one, is `Guaranteed` in such a table whose every entry
 * is unstated or certain; `Pool` when every entry of the table is unstated; otherwise
 * `Unstated`. Any other chance is the game's number as `Stated`.
 */
export function oddsOf(entry: LootEntryDraft, table: LootTableDraft): LootOdds {
  // An inventory gives each entry on its own: no chance is always, a negative one unknown.
  if (table.fixed === true || table.placed === true) {
    const { chance } = entry;
    if (chance === undefined || chance >= CERTAIN_CHANCE) return { _tag: "Guaranteed" };
    return chance < 0 ? { _tag: "Unstated" } : { _tag: "Stated", value: chance };
  }
  const coversAll =
    (table.chance === undefined || table.chance >= CERTAIN_CHANCE) &&
    table.rolls.min >= table.entries.length;
  const { chance } = entry;
  if (chance !== undefined && chance >= 0) {
    return coversAll && chance >= CERTAIN_CHANCE
      ? { _tag: "Guaranteed" }
      : { _tag: "Stated", value: chance };
  }
  if (coversAll && table.entries.every((other) => unstated(other) || certain(other))) {
    return { _tag: "Guaranteed" };
  }
  return table.entries.every(unstated) ? { _tag: "Pool" } : { _tag: "Unstated" };
}

/** The items of `table` whose odds are `Guaranteed`, in entry order; an entry that gives none is left out. */
export function guaranteedItems(table: LootTableDraft): ReadonlyArray<string> {
  return table.entries
    .filter((entry) => entry.quantity.max > 0 && oddsOf(entry, table)._tag === "Guaranteed")
    .map((entry) => entry.item);
}

/** The player's highest level, `GetMaxLevel` in `levelManager.ws` (Loot definitions). */
export const MAX_PLAYER_LEVEL = 100;

/** A lower level bound as the loot file writes it: absent for 0 or less, which does not limit. */
const level = (value: number): number | undefined => (value > 0 ? Math.round(value) : undefined);

/** An upper level bound: also absent at the player's highest level or above, which does not limit either. */
const upperLevel = (value: number): number | undefined =>
  value < MAX_PLAYER_LEVEL ? level(value) : undefined;

type LootTableJson = typeof LootTable.Encoded;
type LootEntryJson = typeof LootEntry.Encoded;

function tableJson(table: LootTableDraft): LootTableJson {
  const minLevel = level(table.level.min);
  const maxLevel = upperLevel(table.level.max);
  return {
    id: table.name,
    rolls: table.rolls,
    ...(minLevel === undefined ? {} : { minLevel }),
    ...(maxLevel === undefined ? {} : { maxLevel }),
    ...(table.chance === undefined ? {} : { chance: table.chance }),
    entries: table.entries.map((entry): LootEntryJson => {
      const entryMin = level(entry.level.min);
      const entryMax = upperLevel(entry.level.max);
      return {
        item: entry.item,
        quantity: entry.quantity,
        ...(entryMin === undefined ? {} : { minLevel: entryMin }),
        ...(entryMax === undefined ? {} : { maxLevel: entryMax }),
        odds: oddsOf(entry, table),
      };
    }),
    source: table.file,
    ...(table.fixed === true ? { fixed: true as const } : {}),
    ...(table.placed === true ? { placed: true as const } : {}),
  };
}

/** The items a table of `used` can give that an item file defines: the items the atlas lists. */
export function usedItemsOf(
  index: LootIndex,
  used: ReadonlySet<string>,
  ngPlus: ReadonlyMap<string, string> = new Map(),
): ReadonlySet<string> {
  const items = new Set<string>();
  for (const table of index.tables.values()) {
    if (!used.has(table.name)) continue;
    for (const entry of table.entries) if (index.items.has(entry.item)) items.add(entry.item);
  }
  // A New Game+ diagram is shown where its base diagram is: the game swaps it in there.
  for (const [item, base] of ngPlus) {
    if (items.has(base) && index.items.has(item)) items.add(item);
  }
  return items;
}

/** What the later loot stages add to the file: icons, tooltips and the quests of quest items. */
interface LootExtras {
  readonly icons: ReadonlyMap<string, ItemIconFile>;
  readonly details?: Required<Pick<LootFile, "details" | "labels" | "abilities">>;
  /** Item name to quest GUID. */
  readonly quests: ReadonlyMap<string, string>;
  /** Quest GUID to its journal title string. */
  readonly titles: ReadonlyMap<string, number | undefined>;
  /** Who gives each table's items (`lootGivers`). */
  readonly givers?: ReadonlyMap<string, LootGiver>;
  /** Each New Game+ diagram and its base diagram (`readNewGamePlusSwaps`). */
  readonly ngPlus?: ReadonlyMap<string, string>;
  /** Item name to whether its level follows the player's (`buildItemDetails`' `browse`). */
  readonly scales?: ReadonlyMap<string, { readonly scales?: "everywhere" | "range" }>;
}

/** The categories whose game word, "Currency" and "Other", says nothing of an item (`item_category_other`, `item_category_misc`). */
const NO_KIND_WORD: ReadonlySet<string> = new Set(["other", "misc"]);

/** The key of the game's word for an item category: `item_category_<category>`, spaces as `_`. */
export const kindKey = (category: string): string =>
  `item_category_${category.toLowerCase().replaceAll(" ", "_")}`;

/** What an item with no name text is called instead: the game's word for its category, when that tells anything. */
export function kindStringId(
  context: Pick<ExtractContext, "useKey">,
  category: string,
): StringId | undefined {
  return NO_KIND_WORD.has(category) ? undefined : context.useKey(kindKey(category));
}

/** The name text of `nameKey` in the English table; `undefined` for none or a blank one. */
export function nameText(
  context: Pick<ExtractContext, "english">,
  nameKey: string | undefined,
): string | undefined {
  if (nameKey === undefined) return undefined;
  const id = context.english.keys.get(keyHash(nameKey));
  const text = id === undefined ? undefined : context.english.strings.get(id);
  return text === undefined || text.trim() === "" ? undefined : text;
}

/** Marks the name text of `nameKey` for the strings file; `undefined` where `nameText` is. */
export function useNameKey(
  context: Pick<ExtractContext, "english" | "useKey">,
  nameKey: string | undefined,
): StringId | undefined {
  return nameKey === undefined || nameText(context, nameKey) === undefined
    ? undefined
    : context.useKey(nameKey);
}

const encodeLoot = Schema.encodeSync(LootFile);
const decodeLoot = Schema.decodeSync(LootFile);
const byName = Order.String;

/**
 * The loot stage: writes `loot.<hash>.json` into the context's data folder with every table
 * of `index` and every item a table names, sorted by ID. An item that a table of `used` (the
 * tables a shipped container, herb or merchant draws from) can give carries its name, marked
 * for the strings file. Adds the `loot-tables` and `items` coverage rows, an unresolved row
 * per item a table names that no file defines, per used item without a name, and per
 * `items_plus` file that differs. Returns the file name relative to the data folder.
 */
export function buildLoot(
  context: ExtractContext,
  index: LootIndex,
  used: ReadonlySet<string>,
  extras?: LootExtras,
): { readonly file: string } {
  const { coverage } = context;
  const usedItems = new Set<string>();
  const missing = new Map<string, Array<string>>();
  for (const table of index.tables.values()) {
    for (const entry of table.entries) {
      if (!index.items.has(entry.item)) {
        missing.set(entry.item, [...(missing.get(entry.item) ?? []), table.name]);
      } else if (used.has(table.name)) {
        usedItems.add(entry.item);
      }
    }
  }
  // A New Game+ diagram is shown where its base diagram is: the game swaps it in there.
  const swaps = [...(extras?.ngPlus ?? [])].filter(
    ([item, base]) => usedItems.has(base) && index.items.has(item),
  );
  for (const [item] of swaps) usedItems.add(item);
  const shownQuests = new Set<string>();
  const named = new Set([
    ...[...index.tables.values()].flatMap((table) => table.entries.map((entry) => entry.item)),
    ...swaps.map(([item]) => item),
  ]);
  const items = [...index.items.values()]
    .filter((item) => named.has(item.name))
    .toSorted(Order.mapInput(byName, (item: ItemDraft) => item.name))
    .map((item) => {
      let nameStringId: StringId | undefined;
      let kindId: StringId | undefined;
      if (usedItems.has(item.name)) {
        nameStringId = useNameKey(context, item.nameKey);
        if (nameStringId === undefined) {
          coverage.unresolved({
            kind: "item-name",
            reference: item.name,
            reason:
              item.nameKey === undefined
                ? "the item has no localisation_key_name"
                : `the key ${item.nameKey} is not in the English table`,
          });
          kindId = kindStringId(context, item.category);
        }
      }
      const shown = usedItems.has(item.name);
      const icon = shown ? extras?.icons.get(item.name) : undefined;
      const quest = shown ? extras?.quests.get(item.name) : undefined;
      const scales = shown ? extras?.scales?.get(item.name)?.scales : undefined;
      if (quest !== undefined) shownQuests.add(quest);
      return {
        id: item.name,
        ...(nameStringId === undefined ? {} : { nameStringId }),
        ...(kindId === undefined ? {} : { kindStringId: kindId }),
        category: item.category,
        ...(item.quality === undefined ? {} : { quality: item.quality }),
        quest: item.quest,
        ...(icon === undefined ? {} : { icon }),
        ...(quest === undefined ? {} : { questId: decodeQuestId(quest) }),
        ...(scales === undefined ? {} : { scales }),
      };
    });
  for (const [item, tables] of missing) {
    const listed = [...new Set(tables)].toSorted(byName);
    coverage.unresolved({
      kind: "loot-item",
      reference: item,
      reason: `in no item file; named by ${listed.length} tables: ${listed.slice(0, 3).join(", ")}${listed.length > 3 ? ", …" : ""}`,
    });
  }
  for (const { file, reason } of index.plusDifferences) {
    coverage.unresolved({ kind: "items-plus", reference: file, reason });
  }
  const tables = [...index.tables.values()]
    .toSorted(Order.mapInput(byName, (table: LootTableDraft) => table.name))
    .map((table) => {
      const giver = extras?.givers?.get(table.name);
      if (giver?._tag === "Quest" && giver.quest !== undefined) shownQuests.add(giver.quest);
      return { ...tableJson(table), ...(giver === undefined ? {} : { giver }) };
    });
  coverage.source({
    family: "loot-tables",
    found: index.tablesRead,
    emitted: tables.length,
    skipped: [{ reason: "defined again in a later file", count: index.tablesRead - tables.length }],
  });
  coverage.source({
    family: "items",
    found: index.itemsRead,
    emitted: items.length,
    skipped: [
      { reason: "defined again in a later file", count: index.itemsRead - index.items.size },
      { reason: "in no loot table", count: index.items.size - items.length },
    ],
  });
  const quests = [...shownQuests].toSorted(byName).map((quest) => {
    const raw = extras?.titles.get(quest);
    const titleStringId = raw === undefined ? undefined : context.useString(raw);
    return { id: quest, ...(titleStringId === undefined ? {} : { titleStringId }) };
  });
  const file = decodeLoot({
    files: index.files,
    items,
    tables,
    ...(extras?.details === undefined ? {} : extras.details),
    ...(quests.length === 0 ? {} : { quests }),
    ...(swaps.length === 0
      ? {}
      : {
          ngPlus: swaps
            .toSorted(([one], [other]) => byName(one, other))
            .map(([item, base]) => ({ item, base })),
        }),
  });
  return { file: writeHashed(context.dataDir, "loot", "json", stableJson(encodeLoot(file))) };
}
