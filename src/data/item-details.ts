import type { ItemStat, StringId } from "./schema.ts";

// The item tooltips ship in shards so an opened tooltip loads one small file; the extractor and the
// atlas pick an item's shard with the same hash (docs/data-sources.md, Item tooltip).
export const ITEM_DETAIL_SHARDS = 64;

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

export function itemShard(id: string, shards: number): number {
  let hash = FNV_OFFSET;
  for (let index = 0; index < id.length; index++) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return hash % shards;
}

export const OTHER_METAL: ReadonlyMap<string, string> = new Map([
  ["steelsword", "SilverDamage"],
  ["silversword", "SlashingDamage"],
]);

const PERCENT_NAME = /_perc$|chance|_mult$|bonus|lifesteal|focus_gain/;
export const rounded = (value: number): number => Math.round(value * 1000) / 1000;

// RoundMath on the final tooltip value (docs/data-sources.md, Rolled values).
export function shownStat(value: number, percent = false): number {
  const scaled = Math.fround(value * (percent ? 100 : 1));
  const magnitude = Math.floor(Math.abs(scaled) + 0.5);
  const whole = scaled < 0 && magnitude > 0 ? -magnitude : magnitude;
  return percent ? whole / 100 : whole;
}

export function itemStat(
  attribute: string,
  nameStringId: StringId,
  min: number,
  max: number,
): ItemStat {
  const percent =
    PERCENT_NAME.test(attribute) ||
    [min, max].every((value) => Math.abs(value) < 1 && !Number.isInteger(value));
  return {
    attribute,
    nameStringId,
    min: rounded(min),
    max: rounded(Math.max(min, max)),
    ...(percent ? { percent: true as const } : {}),
  };
}
