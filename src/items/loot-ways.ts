// No browser import: the unit tests run this module in Node.
import { memoize } from "effect/Function";
import type {
  ItemCatalogFile,
  ItemId,
  LootFile,
  LootTable,
  QuestId,
  StringId,
} from "../data/schema.ts";

export interface Creature {
  readonly name: string;
  readonly nameStringId: StringId | undefined;
  // The entry's stated weight of the table's whole, when every weight is a whole number.
  readonly chance: { readonly weight: number; readonly total: number } | undefined;
}

// How the loot tables give an item that no fixed place gives (docs/ui.md section 6.22, Loot): the
// creatures that drop it, the quests whose loot holds it, whether a shop's stock or a container's
// random pool can give it.
export interface LootWays {
  readonly creatures: ReadonlyArray<Creature>;
  // A table every creature of a kind adds to its own drop.
  readonly manyCreatures: boolean;
  readonly quests: ReadonlyArray<{ readonly id: QuestId; readonly titleStringId?: StringId }>;
  // A quest's loot whose quest the atlas does not know.
  readonly questLoot: boolean;
  readonly shop: boolean;
  readonly containers: boolean;
}

const NONE: LootWays = {
  creatures: [],
  manyCreatures: false,
  quests: [],
  questLoot: false,
  shop: false,
  containers: false,
};

// The loot file names only the items of the tables a placed source draws from; the catalogue
// names every item, so a drop or a quest's loot is found by item ID.
const tablesByItem = memoize((loot: LootFile): ReadonlyMap<ItemId, ReadonlyArray<LootTable>> => {
  const byItem = new Map<ItemId, Array<LootTable>>();
  for (const table of loot.tables) {
    for (const { item } of table.entries) {
      const known = byItem.get(item) ?? [];
      if (known.at(-1) !== table) known.push(table);
      byItem.set(item, known);
    }
  }
  return byItem;
});

const idsByName = memoize(
  (items: ReadonlyArray<{ readonly id: ItemId; readonly nameStringId?: StringId | undefined }>) => {
    const byName = new Map<StringId, Set<ItemId>>();
    for (const { id, nameStringId } of items) {
      if (nameStringId === undefined) continue;
      byName.set(nameStringId, (byName.get(nameStringId) ?? new Set()).add(id));
    }
    return byName as ReadonlyMap<StringId, ReadonlySet<ItemId>>;
  },
);

const chanceOf = (table: LootTable, names: ReadonlySet<string>): Creature["chance"] => {
  const weights = table.entries.map(({ odds }) => (odds._tag === "Stated" ? odds.value : NaN));
  if (!weights.every((weight) => Number.isInteger(weight) && weight > 0)) return undefined;
  const weight = table.entries
    .filter(({ item }) => names.has(item))
    .reduce((sum, { odds }) => sum + (odds._tag === "Stated" ? odds.value : 0), 0);
  return { weight, total: weights.reduce((sum, value) => sum + value, 0) };
};

const lastWays = new WeakMap<LootFile, WeakMap<object, Map<StringId, LootWays>>>();
const NO_CATALOG = {};

// The ways of the item of that name, by every definition of it the loot file or the catalogue
// names; cached per file, catalogue and name.
export function lootWays(loot: LootFile, name: StringId, catalog?: ItemCatalogFile): LootWays {
  const perCatalog = lastWays.get(loot) ?? new WeakMap<object, Map<StringId, LootWays>>();
  lastWays.set(loot, perCatalog);
  const cached = perCatalog.get(catalog ?? NO_CATALOG) ?? new Map<StringId, LootWays>();
  perCatalog.set(catalog ?? NO_CATALOG, cached);
  const known = cached.get(name);
  if (known !== undefined) return known;
  const ids = new Set([
    ...(idsByName(loot.items).get(name) ?? []),
    ...(catalog === undefined ? [] : (idsByName(catalog.items).get(name) ?? [])),
  ]);
  const byItem = tablesByItem(loot);
  const drawn = new Set([...ids].flatMap((id) => byItem.get(id) ?? []));
  // In the file's order of tables, which is by ID.
  const tables = drawn.size === 0 ? [] : loot.tables.filter((table) => drawn.has(table));
  const titles = new Map((loot.quests ?? []).map((quest) => [quest.id, quest]));
  const creatures = new Map<string, Creature>();
  const quests = new Map<QuestId, { readonly id: QuestId; readonly titleStringId?: StringId }>();
  let manyCreatures = false;
  let questLoot = false;
  let shop = false;
  let containers = false;
  for (const table of tables) {
    const giver = table.giver;
    switch (giver?._tag) {
      case "Creature":
        if (!creatures.has(giver.name))
          creatures.set(giver.name, {
            name: giver.name,
            nameStringId: giver.nameStringId,
            chance: chanceOf(table, ids),
          });
        break;
      case "ManyCreatures":
        manyCreatures = true;
        break;
      case "Quest":
        if (giver.quest === undefined) questLoot = true;
        else quests.set(giver.quest, titles.get(giver.quest) ?? { id: giver.quest });
        break;
      case "Shop":
        shop = true;
        break;
      case "Container":
        containers = true;
        break;
      case undefined:
        break;
    }
  }
  const ways =
    tables.length === 0
      ? NONE
      : {
          creatures: [...creatures.values()],
          manyCreatures,
          quests: [...quests.values()],
          questLoot,
          shop,
          containers,
        };
  cached.set(name, ways);
  return ways;
}

export const hasLootWays = (ways: LootWays): boolean =>
  ways.creatures.length + ways.quests.length > 0 ||
  ways.manyCreatures ||
  ways.questLoot ||
  ways.shop ||
  ways.containers;
