import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { lootIndex } from "../data/loot-contents.ts";
import { plainGameText, textOf } from "../data/names.ts";
import type { BestiaryWeakness, LootFile, StringsFile } from "../data/schema.ts";
import { ItemLine, LINE_TEXT, lineContexts } from "../ui/ItemList.tsx";
import { useNamedItems } from "./useNamedItems.ts";

// What the game's bestiary lists under an entry, in its order: items open their view, signs read
// by their own key's text (docs/ui.md section 6.28).
export function Weaknesses(props: {
  readonly weaknesses: ReadonlyArray<BestiaryWeakness>;
  readonly name: string;
  readonly loot: LootFile | undefined;
  readonly strings: StringsFile | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const ids = props.weaknesses.flatMap((weakness) =>
    weakness._tag === "Item" ? [weakness.item] : [],
  );
  const { items, strings } = useNamedItems(ids, lootIndex(props.loot).items, props.strings);
  if (props.weaknesses.length === 0) return null;
  const section = t("monster.weaknessesOf", { name: props.name });
  const [contexts] = lineContexts([{ section, ids }], items, strings);
  const rows = new Map(ids.map((id, row) => [id, row]));
  return (
    <section aria-label={section} className="grid gap-1">
      <h5 className="w3-list-icon-heading font-medium text-w3-title w3-type-counter">
        {t("monster.weaknesses")}
      </h5>
      <ul className="grid">
        {props.weaknesses.map((weakness) => {
          if (weakness._tag === "Sign") {
            const label = textOf(props.strings, weakness.labelStringId);
            return (
              <li
                key={weakness.sign}
                className="flex items-center gap-2 w3-list-inset py-1 odd:bg-w3-list-band"
              >
                {/* The item icon's slot, so a sign's name lines up with the items' names. */}
                <span aria-hidden="true" className="size-8 shrink-0" />
                <span className={LINE_TEXT}>
                  {label === undefined ? weakness.sign : plainGameText(label)}
                </span>
              </li>
            );
          }
          return (
            <ItemLine
              key={weakness.item}
              id={weakness.item}
              item={items.get(weakness.item)}
              loot={props.loot}
              strings={strings}
              section={section}
              context={contexts?.[rows.get(weakness.item) ?? -1]}
            />
          );
        })}
      </ul>
    </section>
  );
}
