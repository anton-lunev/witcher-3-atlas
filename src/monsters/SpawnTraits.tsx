import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { MonsterSpawnEntry, ResistanceType, SpawnResistance } from "../data/schema.ts";
import { SECTION_HEADING } from "../ui/classes.ts";
import { LINE_TEXT } from "../ui/ItemList.tsx";
import type { TraitNames } from "./trait-names.ts";
import { resistanceFormatter, traitList } from "./traits.ts";

// A line centred in the icon slot's height, so a wrapped name keeps its value on its first line
// (docs/ui.md section 6.28, Traits).
const FIRST_LINE = "my-[calc((--spacing(8)-1lh-1px)/2)]";

const valueKey = ({ value, valueMax }: SpawnResistance) => `${value}:${valueMax ?? value}`;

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
  readonly Heading: "h4" | "h5";
  readonly traits: MonsterSpawnEntry;
  readonly name: string;
  readonly names: TraitNames;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { names } = props;
  const rows = resistanceRows(props.traits.resistances ?? []);
  if (rows.length === 0) return null;
  const valueText = resistanceFormatter(t, i18n.language);
  const label = t("monster.resistancesOf", { name: props.name });
  return (
    <section aria-label={label} className="grid gap-w3-heading">
      <props.Heading className={SECTION_HEADING}>{t("monster.full.resistances")}</props.Heading>
      <table className="w-full">
        <tbody>
          {rows.map((row) => (
            <tr key={valueKey(row.value)} className="odd:bg-w3-list-band">
              <th scope="row" className="w3-list-inset py-1 text-start font-normal">
                <span className="flex items-start gap-2">
                  <span aria-hidden="true" className="size-8 shrink-0" />
                  <span className={`${LINE_TEXT} ${FIRST_LINE}`}>
                    {traitList(row.types.map(names.resistance), i18n.language)}
                  </span>
                </span>
              </th>
              <td className="w3-list-inset py-1 text-end align-top whitespace-nowrap text-w3-text tabular-nums">
                <span className={`${LINE_TEXT} ${FIRST_LINE} block`}>{valueText(row.value)}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function SpawnImmunities(props: {
  readonly Heading: "h4" | "h5";
  readonly traits: MonsterSpawnEntry;
  readonly name: string;
  readonly names: TraitNames;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { names } = props;
  const immunities = props.traits.immunities ?? [];
  if (immunities.length === 0) return null;
  return (
    <section
      aria-label={t("monster.immuneOf", { name: props.name })}
      className="grid gap-w3-heading"
    >
      <props.Heading className={SECTION_HEADING}>{t("monster.full.immune")}</props.Heading>
      <p className="flex gap-2 w3-list-inset">
        <span aria-hidden="true" className="w-8 shrink-0" />
        <span>{traitList(immunities.map(names.effect), i18n.language)}</span>
      </p>
    </section>
  );
}
