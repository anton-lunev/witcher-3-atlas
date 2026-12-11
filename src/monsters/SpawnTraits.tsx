import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { MonsterSpawnEntry, ResistanceType, SpawnResistance } from "../data/schema.ts";
import { formatList } from "../i18n/numbers.ts";
import { LINE_TEXT } from "../ui/ItemList.tsx";
import type { TraitNames } from "./trait-names.ts";

const HEADING = "w3-list-icon-heading font-medium text-w3-title w3-type-counter";

const valueKey = ({ value, valueMax }: SpawnResistance) => `${value}:${valueMax ?? value}`;

// The spawn's resistances at its level, one row per value with the types that share it, highest
// first (docs/ui.md section 6.28).
function resistanceRows(resistances: ReadonlyArray<SpawnResistance>) {
  const rows = new Map<
    string,
    { readonly value: SpawnResistance; readonly types: ReadonlyArray<ResistanceType> }
  >();
  for (const each of resistances) {
    const key = valueKey(each);
    rows.set(key, { value: each, types: [...(rows.get(key)?.types ?? []), each.type] });
  }
  return [...rows.values()].toSorted(
    (a, b) => (b.value.valueMax ?? b.value.value) - (a.value.valueMax ?? a.value.value),
  );
}

// The health type and flight under the card's level line.
export function SpawnTraitLine(props: {
  readonly traits: MonsterSpawnEntry;
  readonly names: TraitNames;
}): ReactNode {
  const { t } = useTranslation();
  const { names } = props;
  const { healthType, flies } = props.traits;
  const parts = [
    ...(healthType === undefined ? [] : [names.health(healthType)]),
    ...(flies === true ? [t("monster.full.flies")] : []),
  ];
  return parts.length === 0 ? null : <p>{parts.join(" · ")}</p>;
}

export function SpawnResistances(props: {
  readonly traits: MonsterSpawnEntry;
  readonly name: string;
  readonly names: TraitNames;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { names } = props;
  const rows = resistanceRows(props.traits.resistances ?? []);
  if (rows.length === 0) return null;
  const percent = new Intl.NumberFormat(i18n.language, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const label = t("monster.resistancesOf", { name: props.name });
  const valueText = ({ value, valueMax }: SpawnResistance) =>
    valueMax === undefined
      ? value === 1
        ? t("monster.immuneValue", { value: percent.format(value) })
        : percent.format(value)
      : t("catalog.range", { min: percent.format(value), max: percent.format(valueMax) });
  return (
    <section aria-label={label} className="grid gap-1">
      <h5 className={HEADING}>{t("monster.full.resistances")}</h5>
      <table className="w-full">
        <tbody>
          {rows.map((row) => (
            <tr key={valueKey(row.value)} className="odd:bg-w3-list-band">
              <th scope="row" className="w3-list-inset py-1 text-start font-normal">
                {/* The item icon's slot, so the names line up with the items' names. */}
                <span className="flex items-center gap-2">
                  <span aria-hidden="true" className="size-8 shrink-0" />
                  <span className={LINE_TEXT}>
                    {formatList(
                      row.types.map((type) => names.resistance(type)),
                      i18n.language,
                      "unit",
                    )}
                  </span>
                </span>
              </th>
              <td className="w3-list-inset py-1 text-end whitespace-nowrap text-w3-text tabular-nums">
                <span className={LINE_TEXT}>{valueText(row.value)}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function SpawnImmunities(props: {
  readonly traits: MonsterSpawnEntry;
  readonly name: string;
  readonly names: TraitNames;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { names } = props;
  const immunities = props.traits.immunities ?? [];
  if (immunities.length === 0) return null;
  return (
    <section aria-label={t("monster.immuneOf", { name: props.name })} className="grid gap-1">
      <h5 className={HEADING}>{t("monster.full.immune")}</h5>
      <p className="flex gap-2 w3-list-inset">
        <span aria-hidden="true" className="w-8 shrink-0" />
        <span>
          {formatList(
            immunities.map((effect) => names.effect(effect)),
            i18n.language,
            "unit",
          )}
        </span>
      </p>
    </section>
  );
}
