import type { TFunction } from "i18next";
import type { BestiaryEntry, EntryResistance } from "../data/schema.ts";
import { formatList, formatNumber } from "../i18n/numbers.ts";
import { HEALTH_NAME } from "./trait-names.ts";

export function healthLabel(
  { healthTypes = [] }: BestiaryEntry,
  t: TFunction,
  language: string,
): string {
  return formatList(
    healthTypes.map(({ type, kinds }) =>
      healthTypes.length === 1
        ? t(HEALTH_NAME[type])
        : t("monster.full.kinds", {
            type: t(HEALTH_NAME[type]),
            count: kinds,
            number: formatNumber(kinds, language),
          }),
    ),
    language,
  );
}

export function resistanceLabel(
  { min, max }: EntryResistance,
  t: TFunction,
  format: Intl.NumberFormat,
): string {
  return min === max
    ? format.format(min)
    : t("catalog.range", { min: format.format(min), max: format.format(max) });
}

export const places = (entry: BestiaryEntry): number =>
  entry.regions.reduce((total, each) => total + each.spawns, 0);
