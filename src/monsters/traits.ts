import type { TFunction } from "i18next";
import type { BestiaryEntry, EntryResistance } from "../data/schema.ts";
import { formatList, formatNumber } from "../i18n/numbers.ts";
import { useTranslation } from "react-i18next";
import { bestiaryAtom, successOf, useDataAtom } from "../data/atlas-data.ts";
import type { StringsFile } from "../data/schema.ts";
import { type TraitNames, traitNames } from "./trait-names.ts";

export function useTraitNames(strings: StringsFile | undefined): TraitNames {
  const { t } = useTranslation();
  const file = successOf(useDataAtom(bestiaryAtom));
  return traitNames(file?.labels, strings, t);
}

export function healthLabel(
  { healthTypes = [] }: BestiaryEntry,
  names: TraitNames,
  t: TFunction,
  language: string,
): string {
  return formatList(
    healthTypes.map(({ type, kinds }) =>
      healthTypes.length === 1
        ? names.health(type)
        : t("monster.full.kinds", {
            type: names.health(type),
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
