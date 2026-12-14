import {
  armorClasses,
  gearAt,
  type GearFacts,
  MAX_PLAYER_LEVEL,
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

export const gearWindow = (level: number) => ({
  min: Math.max(1, level - 2),
  max: Math.min(MAX_PLAYER_LEVEL, level + 2),
});

export const placedDiagramCount = (items: ReadonlyArray<SearchItem>, item: SearchItem) =>
  item.crafted?.filter((at) => items[at]?.found.length || items[at]?.sold.length).length ?? 0;

function rankedRow(
  items: ReadonlyArray<SearchItem>,
  item: SearchItem,
  index: number,
  level: number,
  window: StatRange,
): GearRow | undefined {
  const { gear, quality } = item;
  if (!gear || !quality) return undefined;
  const sources: SourceKind[] = [];
  if (item.found.length) sources.push("found");
  if (item.sold.length) sources.push("sold");
  if (placedDiagramCount(items, item)) sources.push("crafted");
  if (!sources.length) return undefined;
  const overlaps = ({ min, max }: StatRange) => min <= window.max && max >= window.min;
  const fixed =
    item.level === undefined ? undefined : { min: item.level, max: item.levelMax ?? item.level };
  const copies = sources.flatMap((source) => gearAt(gear, quality, level, source) ?? []);
  if (!copies.length) {
    if (item.category !== "crossbow" || !fixed || !overlaps(fixed)) return undefined;
    return { index, item, stat: undefined, required: fixed, key: fixed.min };
  }
  const levels =
    !gear.autogen && !gear.variants && fixed ? [fixed] : copies.map((copy) => copy.required);
  if (!levels.some(overlaps)) return undefined;
  return {
    index,
    item,
    stat: span(copies.map((copy) => copy.stat)),
    required: span(levels),
    key: Math.max(...copies.map((copy) => copy.stat.min)),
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
  const rows = items.flatMap((item, index) =>
    (item.quality ?? 1) < (rarity === "relic" ? 4 : 3)
      ? []
      : (rankedRow(items, item, index, level, window) ?? []),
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
