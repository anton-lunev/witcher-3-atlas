import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import type { CountRange, ItemId, LootEntry, LootFile, StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { ItemLine, LINE_TEXT, type LineContext, type TipItem } from "./ItemList.tsx";

const ENTRY_LIMIT = 10;

export function useRange() {
  const { t, i18n } = useTranslation();
  const number = (value: number) => formatNumber(value, i18n.language);
  return ({ min, max }: CountRange): string =>
    min === max ? number(min) : t("catalog.range", { min: number(min), max: number(max) });
}

export function Entries(props: {
  readonly entries: ReadonlyArray<LootEntry>;
  readonly items: ReadonlyMap<ItemId, TipItem>;
  readonly loot: LootFile | undefined;
  readonly strings: StringsFile | undefined;
  readonly section: string;
  readonly contexts: ReadonlyArray<LineContext> | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const range = useRange();
  const [all, setAll] = useState(false);
  // Ruling 8: a long pool shows its first entries and expands in place (docs/ui.md §6.8).
  const shown = all ? props.entries : props.entries.slice(0, ENTRY_LIMIT);
  const rest = props.entries.length - shown.length;
  return (
    <ul className="grid">
      {shown.map((entry, index) => (
        <ItemLine
          key={`${entry.item}/${index}`}
          id={entry.item}
          item={props.items.get(entry.item)}
          loot={props.loot}
          strings={props.strings}
          section={props.section}
          context={props.contexts?.[index]}
        >
          <span className={`${LINE_TEXT} text-w3-sub tabular-nums`}>
            {t("catalog.quantity", { number: range(entry.quantity) })}
          </span>
          {entry.minLevel === undefined ? null : (
            <span className={`${LINE_TEXT} text-w3-sub`}>
              {t("catalog.minLevel", { level: formatNumber(entry.minLevel, i18n.language) })}
            </span>
          )}
          {entry.maxLevel === undefined ? null : (
            <span className={`${LINE_TEXT} text-w3-sub`}>
              {t("catalog.maxLevel", { level: formatNumber(entry.maxLevel, i18n.language) })}
            </span>
          )}
        </ItemLine>
      ))}
      {rest === 0 ? null : (
        <li className="pt-1">
          <Button
            variant="action"
            aria-label={t("catalog.moreEntriesIn", {
              count: rest,
              formatted: formatNumber(rest, i18n.language),
              section: props.section,
            })}
            onClick={() => setAll(true)}
          >
            {t("catalog.moreEntries", {
              count: rest,
              formatted: formatNumber(rest, i18n.language),
            })}
          </Button>
        </li>
      )}
    </ul>
  );
}
