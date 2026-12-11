import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { bestiaryAtom, successOf, useDataAtom } from "../data/atlas-data.ts";
import type {
  BestiaryEntry,
  EntryResistance,
  SpawnResistance,
  StringsFile,
} from "../data/schema.ts";
import { formatList, formatNumber } from "../i18n/numbers.ts";
import { type TraitNames, traitNames } from "./trait-names.ts";

export function useTraitNames(strings: StringsFile | undefined): TraitNames {
  const { t } = useTranslation();
  const file = successOf(useDataAtom(bestiaryAtom));
  return traitNames(file?.labels, strings, t);
}

// Knockdown and HeavyKnockdown can have the same name in one locale and differ in another.
export function traitList(names: ReadonlyArray<string>, language: string): string {
  return formatList([...new Set(names)], language);
}

export function healthLabel(
  { healthTypes = [] }: BestiaryEntry,
  names: TraitNames,
  t: TFunction,
  language: string,
): string {
  return traitList(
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

export function resistanceFormatter(t: TFunction, language: string) {
  const format = new Intl.NumberFormat(language, { style: "percent", maximumFractionDigits: 2 });
  return (row: EntryResistance | SpawnResistance): string => {
    const min = "min" in row ? row.min : row.value;
    const max = "max" in row ? row.max : (row.valueMax ?? row.value);
    const value = format.format(min);
    if (min !== max) return t("catalog.range", { min: value, max: format.format(max) });
    return min === 1 ? t("monster.immuneValue", { value }) : value;
  };
}

export const places = (entry: BestiaryEntry): number =>
  entry.regions.reduce((total, each) => total + each.spawns, 0);
