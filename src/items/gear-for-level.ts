import {
  armorClasses,
  gearAt,
  type GearFacts,
  MAX_PLAYER_LEVEL,
  requiredLevel,
  shownMain,
  type SourceKind,
  span,
  type StatRange,
} from "../data/gear.ts";
import type { SearchItem, StringId } from "../data/schema.ts";

export const GEAR_PER_SLOT = 3;
const weapons = ["steelsword", "silversword", "crossbow"] as const;
const armor = ["armor", "gloves", "pants", "boots"] as const;
export type GearSlot = (typeof weapons)[number] | (typeof armor)[number];
export type GearRarity = "relic" | "magic";

export interface GearRow {
  readonly index: number;
  readonly level: number;
  readonly item: SearchItem;
  readonly stat: StatRange | undefined;
  readonly required: StatRange;
  readonly key: number;
}
export interface GearGroup {
  readonly slot: GearSlot;
  readonly class: GearFacts["class"];
  readonly rows: ReadonlyArray<GearRow>;
}

// Against an equipped range (a rolled copy in a snapshot without a seed) the difference spans both ends.
export function statDifference(
  row: GearRow,
  equipped: StatRange | undefined,
): StatRange | undefined {
  if (!row.stat || equipped === undefined) return undefined;
  const stat = shownMain(row.item.category, row.stat);
  const worn = shownMain(row.item.category, equipped);
  return { min: stat.min - worn.max, max: stat.max - worn.min };
}

export const gearWindow = (level: number) => ({
  min: Math.max(1, level - 2),
  max: Math.min(MAX_PLAYER_LEVEL, level + 2),
});

export const placedDiagramCount = (items: ReadonlyArray<SearchItem>, item: SearchItem) =>
  item.crafted?.filter((at) => items[at]?.found.length || items[at]?.sold.length).length ?? 0;

export function rankedRow(
  items: ReadonlyArray<SearchItem>,
  item: SearchItem,
  index: number,
  level: number,
  window: StatRange = { min: 1, max: MAX_PLAYER_LEVEL },
  minimum = 1,
): GearRow | undefined {
  const { gear, quality = 1 } = item;
  if (!gear || (!gear.variants && quality < minimum)) return undefined;
  const sources: SourceKind[] = [];
  if (item.found.length) sources.push("found");
  if (item.sold.length) sources.push("sold");
  if (placedDiagramCount(items, item)) sources.push("crafted");
  if (!sources.length) return undefined;
  const overlaps = ({ min, max }: StatRange) => min <= window.max && max >= window.min;
  const fixed =
    item.level === undefined ? undefined : { min: item.level, max: item.levelMax ?? item.level };
  const copies = (gear.variants ?? [gear]).flatMap<{
    stat: StatRange | undefined;
    required: StatRange;
    rarity: number;
  }>((variant) => {
    const rarity = variant.quality ?? quality;
    if (rarity < minimum) return [];
    const values = sources.flatMap((source) => gearAt(variant, rarity, level, source) ?? []);
    if (!values.length && item.category === "crossbow") {
      const at = requiredLevel("crossbow", "", rarity, variant.ep1 ? ["EP1"] : [], 0);
      const required = gear.variants ? { min: at, max: at } : fixed;
      return required && overlaps(required) ? [{ stat: undefined, required, rarity }] : [];
    }
    const known = !gear.variants && !gear.autogen ? fixed : undefined;
    if (!values.some((v) => overlaps(known ?? v.required))) return [];
    return values.map(({ stat, required }) => ({ stat, required: known ?? required, rarity }));
  });
  if (!copies.length) return undefined;
  const stats = copies.flatMap((copy) => copy.stat ?? []);
  const stat = stats.length === copies.length ? span(stats) : undefined;
  const required = span(copies.map((copy) => copy.required));
  const key = stat ? Math.max(...stats.map((s) => s.min)) : required.min;
  const best = Math.max(
    ...copies
      .filter((copy) => (stat ? copy.stat?.min : copy.required.min) === key)
      .map((copy) => copy.rarity),
  );
  return {
    index,
    level,
    item: best === quality ? item : { ...item, quality: best },
    stat,
    required,
    key,
  };
}

export function gearGroups(
  items: ReadonlyArray<SearchItem>,
  level: number,
  rarity: GearRarity,
  name: (id: StringId) => string = (id) => id,
  language?: string,
): ReadonlyArray<GearGroup> {
  const window = gearWindow(level);
  const collator = new Intl.Collator(language);
  const minimum = rarity === "relic" ? 4 : 3;
  const rows = items.flatMap(
    (item, index) => rankedRow(items, item, index, level, window, minimum) ?? [],
  );
  const group = (slot: GearSlot, armorClass?: GearFacts["class"]): GearGroup => {
    const matching = rows.filter(
      (row) => row.item.category === slot && row.item.gear?.class === armorClass,
    );
    const byLevel = slot === "crossbow" && matching.some((row) => !row.stat);
    matching.sort(
      (a, b) =>
        (byLevel ? b.required.min - a.required.min : b.key - a.key) ||
        (b.item.quality ?? 1) - (a.item.quality ?? 1) ||
        b.required.min - a.required.min ||
        collator.compare(name(a.item.nameStringId), name(b.item.nameStringId)),
    );
    return { slot, class: armorClass, rows: matching };
  };
  return [
    ...weapons.map((slot) => group(slot)),
    ...armor.flatMap((slot) => {
      const other = group(slot);
      return [...armorClasses.map((c) => group(slot, c)), ...(other.rows.length ? [other] : [])];
    }),
  ];
}
