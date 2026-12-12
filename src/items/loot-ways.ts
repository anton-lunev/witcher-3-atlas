// No browser import: the unit tests run this module in Node.
import { memoize } from "effect/Function";
import { canGive } from "../data/loot-contents.ts";
import type {
  BestiaryId,
  CountRange,
  ItemCatalogFile,
  ItemId,
  LootFile,
  LootOdds,
  LootTable,
  LootTableId,
  QuestId,
  StringId,
} from "../data/schema.ts";

// One name's line (docs/ui.md section 6.22, Loot): every table of that name merged, each distinct
// odds as the game writes them, never a computed percentage, and the widest drops per kill.
export interface Creature {
  // The first table of the name, a stable key.
  readonly table: string;
  readonly name: string;
  readonly nameStringId: StringId | undefined;
  readonly odds: ReadonlyArray<LootOdds>;
  // Absent when a carried inventory is among the tables: its items are each given on their own.
  readonly rolls: CountRange | undefined;
}

export interface MonsterDrop {
  readonly entry: BestiaryId;
  readonly tables: ReadonlyArray<LootTableId>;
}

const sameOdds = (one: LootOdds, other: LootOdds): boolean =>
  one._tag === other._tag &&
  (one._tag !== "Stated" || (other._tag === "Stated" && one.value === other.value));
const ODDS_ORDER = { Guaranteed: 0, Stated: 1, Pool: 2, Unstated: 3 } as const;
const byOdds = (one: LootOdds, other: LootOdds): number =>
  ODDS_ORDER[one._tag] - ODDS_ORDER[other._tag] ||
  (one._tag === "Stated" && other._tag === "Stated" ? one.value - other.value : 0);

function merged(one: Creature, other: Creature): Creature {
  return {
    ...one,
    odds: [
      ...one.odds,
      ...other.odds.filter((odds) => !one.odds.some((each) => sameOdds(each, odds))),
    ].toSorted(byOdds),
    rolls:
      one.rolls === undefined || other.rolls === undefined
        ? undefined
        : {
            min: Math.min(one.rolls.min, other.rolls.min),
            max: Math.max(one.rolls.max, other.rolls.max),
          },
  };
}

// How the loot tables give an item that no fixed place gives (docs/ui.md section 6.22, Loot): the
// creatures that drop it, the quests whose loot holds it, whether a shop's stock or a container's
// random pool can give it.
export interface LootWays {
  readonly creatures: ReadonlyArray<Creature>;
  // The bestiary entries whose templates name a table that holds the item, with those tables.
  readonly monsters: ReadonlyArray<MonsterDrop>;
  // A table every creature of a kind adds to its own drop.
  readonly manyCreatures: boolean;
  readonly quests: ReadonlyArray<{ readonly id: QuestId; readonly titleStringId?: StringId }>;
  // A quest's loot whose quest the atlas does not know.
  readonly questLoot: boolean;
  // The quests that put it in a container, and whether one the atlas cannot name does
  // (docs/data-sources.md, Quest-placed items).
  readonly placed: ReadonlyArray<{ readonly id: QuestId; readonly titleStringId?: StringId }>;
  readonly placedUnknown: boolean;
  readonly shop: boolean;
  readonly containers: boolean;
  // A herb table no placed herb draws from.
  readonly herb: boolean;
}

const NONE: LootWays = {
  creatures: [],
  monsters: [],
  manyCreatures: false,
  quests: [],
  questLoot: false,
  placed: [],
  placedUnknown: false,
  shop: false,
  containers: false,
  herb: false,
};

// The loot file names only the items of the tables a placed source draws from; the catalogue
// names every item, so a drop or a quest's loot is found by item ID.
const tablesByItem = memoize((loot: LootFile): ReadonlyMap<ItemId, ReadonlyArray<LootTable>> => {
  const byItem = new Map<ItemId, Array<LootTable>>();
  for (const table of loot.tables) {
    for (const entry of table.entries) {
      if (!canGive(table, entry)) continue;
      const { item } = entry;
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

const tableOrder = memoize((loot: LootFile): ReadonlyMap<LootTable, number> => {
  const order = new Map<LootTable, number>();
  loot.tables.forEach((table, index) => order.set(table, index));
  return order;
});

const questTitles = memoize(
  (
    loot: LootFile,
  ): ReadonlyMap<QuestId, { readonly id: QuestId; readonly titleStringId?: StringId }> =>
    new Map((loot.quests ?? []).map((quest) => [quest.id, quest])),
);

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
  if (ids.size === 0) return NONE;
  const byItem = tablesByItem(loot);
  const drawn = new Set([...ids].flatMap((id) => byItem.get(id) ?? []));
  // In the file's order of tables, which is by ID.
  let tables: ReadonlyArray<LootTable>;
  if (drawn.size === 0) tables = [];
  else if (drawn.size === 1) tables = [...drawn];
  else {
    const order = tableOrder(loot);
    tables = [...drawn].toSorted((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  }
  const titles = questTitles(loot);
  const creatures = new Map<string, Creature>();
  const monsters = new Map<BestiaryId, Array<LootTableId>>();
  const quests = new Map<QuestId, { readonly id: QuestId; readonly titleStringId?: StringId }>();
  let manyCreatures = false;
  let questLoot = false;
  const placed = new Map<QuestId, { readonly id: QuestId; readonly titleStringId?: StringId }>();
  let placedUnknown = false;
  let shop = false;
  let containers = false;
  let herb = false;
  for (const table of tables) {
    const giver = table.giver;
    switch (giver?._tag) {
      case "Creature": {
        const held = table.entries.filter((entry) => ids.has(entry.item) && canGive(table, entry));
        const [entry] = held;
        if (entry === undefined) break;
        // A conditional table or a zero minimum can still leave the player empty-handed.
        const conditional =
          entry.odds._tag === "Guaranteed" &&
          ((table.chance !== undefined && table.chance >= 0 && table.chance < 100) ||
            entry.quantity.min === 0);
        const line: Creature = {
          table: table.id,
          name: giver.name,
          nameStringId: giver.nameStringId,
          odds: [held.length === 1 && !conditional ? entry.odds : { _tag: "Unstated" }],
          rolls: table.fixed === true ? undefined : table.rolls,
        };
        const key = giver.nameStringId ?? giver.name;
        const known = creatures.get(key);
        creatures.set(key, known === undefined ? line : merged(known, line));
        for (const monster of giver.bestiary ?? []) {
          monsters.set(monster, [...(monsters.get(monster) ?? []), table.id]);
        }
        break;
      }
      case "ManyCreatures":
        manyCreatures = true;
        break;
      case "Quest":
        if (table.placed === true) {
          if (giver.quest === undefined) placedUnknown = true;
          else placed.set(giver.quest, titles.get(giver.quest) ?? { id: giver.quest });
        } else if (giver.quest === undefined) questLoot = true;
        else quests.set(giver.quest, titles.get(giver.quest) ?? { id: giver.quest });
        break;
      case "Shop":
        shop = true;
        break;
      case "Container":
        containers = true;
        break;
      case "Herb":
        herb = true;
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
          monsters: [...monsters].map(([entry, ids]) => ({ entry, tables: ids })),
          manyCreatures,
          quests: [...quests.values()],
          questLoot,
          placed: [...placed.values()],
          placedUnknown,
          shop,
          containers,
          herb,
        };
  cached.set(name, ways);
  return ways;
}

export const hasLootWays = (ways: LootWays): boolean =>
  ways.creatures.length + ways.quests.length + ways.placed.length > 0 ||
  ways.placedUnknown ||
  ways.manyCreatures ||
  ways.questLoot ||
  ways.shop ||
  ways.containers ||
  ways.herb;

// How many creatures or people, by name: a name with several tables is one line, so counts once.
export const creatureCount = (ways: LootWays): number => ways.creatures.length;
