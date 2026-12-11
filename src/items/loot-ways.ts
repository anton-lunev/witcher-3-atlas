// No browser import: the unit tests run this module in Node.
import { memoize } from "effect/Function";
import type { LootFile, LootTable, QuestId, StringId } from "../data/schema.ts";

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
  readonly quests: ReadonlyArray<{ readonly id: QuestId; readonly titleStringId?: StringId }>;
  // A quest's loot whose quest the atlas does not know.
  readonly questLoot: boolean;
  readonly shop: boolean;
  readonly containers: boolean;
}

const NONE: LootWays = {
  creatures: [],
  quests: [],
  questLoot: false,
  shop: false,
  containers: false,
};

const tablesByName = memoize((loot: LootFile): ReadonlyMap<StringId, ReadonlyArray<LootTable>> => {
  const names = new Map(loot.items.map((item) => [item.id, item.nameStringId]));
  const byName = new Map<StringId, Array<LootTable>>();
  for (const table of loot.tables) {
    const seen = new Set<StringId>();
    for (const entry of table.entries) {
      const name = names.get(entry.item);
      if (name === undefined || seen.has(name)) continue;
      seen.add(name);
      byName.set(name, [...(byName.get(name) ?? []), table]);
    }
  }
  return byName;
});

const chanceOf = (table: LootTable, names: ReadonlySet<string>): Creature["chance"] => {
  const weights = table.entries.map(({ odds }) => (odds._tag === "Stated" ? odds.value : NaN));
  if (!weights.every((weight) => Number.isInteger(weight) && weight > 0)) return undefined;
  const weight = table.entries
    .filter(({ item }) => names.has(item))
    .reduce((sum, { odds }) => sum + (odds._tag === "Stated" ? odds.value : 0), 0);
  return { weight, total: weights.reduce((sum, value) => sum + value, 0) };
};

const lastWays = new WeakMap<LootFile, Map<StringId, LootWays>>();

// The ways of the item of that name, cached per file and name.
export function lootWays(loot: LootFile, name: StringId): LootWays {
  const cached = lastWays.get(loot) ?? new Map<StringId, LootWays>();
  lastWays.set(loot, cached);
  const known = cached.get(name);
  if (known !== undefined) return known;
  const tables = tablesByName(loot).get(name) ?? [];
  const ids = new Set(loot.items.flatMap((item) => (item.nameStringId === name ? [item.id] : [])));
  const titles = new Map((loot.quests ?? []).map((quest) => [quest.id, quest]));
  const creatures = new Map<string, Creature>();
  const quests = new Map<QuestId, { readonly id: QuestId; readonly titleStringId?: StringId }>();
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
          quests: [...quests.values()],
          questLoot,
          shop,
          containers,
        };
  cached.set(name, ways);
  return ways;
}

export const hasLootWays = (ways: LootWays): boolean =>
  ways.creatures.length + ways.quests.length > 0 || ways.questLoot || ways.shop || ways.containers;
