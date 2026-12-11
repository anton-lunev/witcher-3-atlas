import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { EntryResistance } from "../data/schema.ts";
import type { TraitNames } from "./trait-names.ts";
import { resistanceLabel } from "./traits.ts";

export function Resistances(props: {
  readonly values: ReadonlyArray<EntryResistance>;
  readonly names: TraitNames;
  readonly compact?: boolean;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { values, compact } = props;
  if (values.length === 0) return null;
  const percent = new Intl.NumberFormat(i18n.language, {
    style: "percent",
    maximumFractionDigits: 2,
  });
  const rows = compact
    ? values
        .toSorted(
          (a, b) =>
            Math.max(Math.abs(b.min), Math.abs(b.max)) - Math.max(Math.abs(a.min), Math.abs(a.max)),
        )
        .slice(0, 3)
    : values;
  const scales = rows.some(
    ({ type }) => type === "Force" || type === "Shock" || type === "Will" || type === "Burning",
  );
  return (
    <section className="grid gap-1">
      <h5 className="font-medium text-w3-title w3-type-counter">{t("monster.full.resistances")}</h5>
      <table aria-label={t("monster.full.resistances")} className="w-full">
        <tbody>
          {rows.map((row) => (
            <tr key={row.type} className="odd:bg-w3-list-band">
              <th scope="row" className="w3-list-inset py-1 text-start font-normal">
                {props.names.resistance(row.type)}
              </th>
              <td className="w3-list-inset py-1 text-end text-w3-text tabular-nums">
                {resistanceLabel(row, t, percent)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {compact || !scales ? null : <p className="text-w3-sub">{t("monster.full.scaling")}</p>}
      {compact || !rows.some(({ min }) => min < 0) ? null : (
        <p className="text-w3-sub">{t("monster.full.negative")}</p>
      )}
    </section>
  );
}
