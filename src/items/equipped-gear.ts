import { Option } from "effect";
import { Atom } from "effect/reactivity";
import { lootAtom, successOf } from "../data/atlas-data.ts";
import { generatedLevel, MAX_PLAYER_LEVEL, mainStat } from "../data/gear.ts";
import { itemShard } from "../data/item-details.ts";
import { itemDetailsAtom } from "../data/item-details-data.ts";
import type {
  EquipmentSlot,
  ItemFacts,
  ItemId,
  ItemStat,
  LootFile,
  SearchItem,
} from "../data/schema.ts";
import { copyQuality, equippedStats, rollOf, type AbilityTable } from "../saves/equipped-stats.ts";
import { saveLabelKey } from "../saves/save-store.ts";
import { shownSaveAtom } from "../saves/save-view.ts";

interface Level {
  readonly save: string | undefined;
  readonly value: number | null;
  readonly typed: boolean;
}

const playerLevel = (value: number | null) =>
  value === null ? null : Math.max(1, Math.min(MAX_PLAYER_LEVEL, Math.round(value)));

export const levelAtom = Atom.writable<Level, number | null>(
  (get) => {
    const source = get(shownSaveAtom);
    const save = source && saveLabelKey(source.label);
    const previous = Option.getOrUndefined(get.self<Level>());
    if (previous?.typed && (save === undefined || previous.save === save)) return previous;
    return { save, value: playerLevel(source?.snapshot?.player?.level ?? null), typed: false };
  },
  (ctx, value) => {
    const source = ctx.get(shownSaveAtom);
    ctx.setSelf({
      save: source && saveLabelKey(source.label),
      value: playerLevel(value),
      typed: true,
    });
  },
).pipe(Atom.keepAlive);

const slots: ReadonlyMap<string, EquipmentSlot> = new Map([
  ["steelsword", "steelSword"],
  ["silversword", "silverSword"],
  ["crossbow", "rangedWeapon"],
  ["armor", "armor"],
  ["gloves", "gloves"],
  ["pants", "pants"],
  ["boots", "boots"],
]);

const primaryStat = (category: string) => mainStat(category) ?? "attack_power";

export function detailPath(loot: LootFile | undefined, id: ItemId) {
  const shards = loot?.details;
  return shards?.length ? shards[itemShard(id, shards.length)] : undefined;
}

export function comparisonStats(
  facts: ItemFacts,
  table: AbilityTable,
  level: number | null,
  stock: boolean,
  listing?: SearchItem,
) {
  if (!facts.scaling) return equippedStats(facts, new Map(), table);
  const scale = listing?.gear?.autogen;
  if (!stock && facts.scaling.where === "merchants" && scale?.where !== "range") return facts.stats;
  if (level === null) return undefined;
  const kind =
    facts.category === "steelsword"
      ? "steel"
      : facts.category === "silversword"
        ? "silver"
        : facts.category === "boots"
          ? "pants"
          : facts.category;
  const prefix = `autogen_fixed_${kind}`;
  const step = kind === "steel" || kind === "silver" ? "dmg" : "armor";
  const at = (n: number) =>
    equippedStats(
      facts,
      new Map([
        [`${prefix}_base`, 1],
        [`${prefix}_${step}`, n],
      ]),
      table,
    );
  const world =
    scale && (listing?.found.length || listing?.crafted?.length)
      ? generatedLevel(scale, level, false)
      : level;
  const low = at(stock ? Math.min(world, level) : world);
  if (!stock || !low) return low;
  const high = at(Math.max(world, Math.min(MAX_PLAYER_LEVEL, level + 2)));
  return low.map((stat) => ({
    ...stat,
    max: high?.find((s) => s.attribute === stat.attribute)?.max ?? stat.max,
  }));
}

const tableAtom = Atom.make((get) => new Map(successOf(get(lootAtom))?.abilities));

export const equippedAtom = Atom.family((category: string) =>
  Atom.make((get) => {
    const slot = slots.get(category);
    if (!slot) return undefined;
    const worn = get(shownSaveAtom)?.snapshot?.inventory?.equipped.find((e) => e.slot === slot);
    if (!worn) return undefined;
    const path = detailPath(successOf(get(lootAtom)), worn.item);
    const definition =
      path && successOf(get(itemDetailsAtom(path)))?.items.find((d) => d.id === worn.item);
    const table = get(tableAtom);
    const roll = worn.seed === undefined ? undefined : rollOf(worn.seed);
    const abilities = new Map(worn.abilities);
    const stats =
      definition && worn.abilities ? equippedStats(definition, abilities, table, roll) : undefined;
    const main = stats?.find((s) => s.attribute === primaryStat(category));
    const quality = definition ? copyQuality(definition, abilities, roll) : undefined;
    const copy = { abilities, roll, quality };
    return { item: worn.item, stats, main, table, copy, level: get(levelAtom).value };
  }),
);

export type Worn = Atom.Type<ReturnType<typeof equippedAtom>>;

export function inOrderOf<T extends { readonly attribute: string }>(
  stats: ReadonlyArray<T>,
  order: ReadonlyArray<string>,
) {
  const rank = new Map(order.map((attribute, index) => [attribute, index]));
  const at = (stat: T) => rank.get(stat.attribute) ?? order.length;
  return stats.toSorted((a, b) => at(a) - at(b));
}

export const equippedGearAtom = Atom.make(
  (get) =>
    new Map(
      [...slots.keys()].flatMap((category) => {
        const worn = get(equippedAtom(category));
        return worn ? [[category, worn] as const] : [];
      }),
    ),
);

export const statRange = (stat: ItemStat | undefined) => stat && { min: stat.min, max: stat.max };
