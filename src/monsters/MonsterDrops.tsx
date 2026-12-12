import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { lootIndex } from "../data/loot-contents.ts";
import type { CountRange, ItemId, LootFile, LootTableId, StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { Entries } from "../ui/LootEntries.tsx";
import { ItemLine, lineContexts } from "../ui/ItemList.tsx";
import { dropsOf } from "./model.ts";
import { useNamedItems } from "./useNamedItems.ts";

// What a kill can leave, grouped as a container's contents are (docs/ui.md sections 6.8, 6.28).
export function MonsterDrops(props: {
  readonly Heading: "h4" | "h5";
  readonly drops: ReadonlyArray<LootTableId>;
  readonly uncertain: ReadonlyArray<LootTableId> | undefined;
  readonly carries?: ReadonlyArray<ItemId> | undefined;
  readonly name: string;
  readonly loot: LootFile | undefined;
  readonly strings: StringsFile | undefined;
}): ReactNode {
  const Subheading = props.Heading === "h4" ? "h5" : "h6";
  const { t, i18n } = useTranslation();
  const loot = lootIndex(props.loot);
  const carries = props.carries ?? [];
  const { guaranteed, possible, pools } = dropsOf(props.drops, loot.tables, props.uncertain);
  const { items, strings } = useNamedItems(
    [
      ...carries,
      ...[...guaranteed, ...pools.flatMap((pool) => pool.entries), ...possible].map(
        ({ item }) => item,
      ),
    ],
    loot.items,
    props.strings,
  );
  if ((props.drops.length === 0 && carries.length === 0) || props.loot === undefined) return null;
  const number = (value: number) => formatNumber(value, i18n.language);
  const rolls = ({ min, max }: CountRange) =>
    t("catalog.rolls", {
      number:
        min === max ? number(min) : t("catalog.range", { min: number(min), max: number(max) }),
    });
  const groups = [
    { key: "always", heading: t("catalog.always"), entries: guaranteed },
    ...pools.map((pool) => ({ key: pool.id, heading: rolls(pool.rolls), entries: pool.entries })),
    { key: "may", heading: t("monster.mayDrop"), entries: possible },
  ]
    .filter(({ entries }) => entries.length > 0)
    .map((group) => ({
      ...group,
      section: t("monster.dropGroup", { group: group.heading, name: props.name }),
    }));
  if (groups.length === 0 && carries.length === 0) return null;
  const carried = t("monster.dropGroup", { group: t("monster.full.carries"), name: props.name });
  const [carriedContexts, ...contexts] = lineContexts(
    [
      { section: carried, ids: carries },
      ...groups.map(({ section, entries }) => ({ section, ids: entries.map(({ item }) => item) })),
    ],
    items,
    strings,
  );
  const label = t("monster.dropsOf", { name: props.name });
  return (
    <section aria-label={label} className="grid gap-w3-heading">
      <props.Heading className="text-w3-title w3-type-counter">{t("monster.drops")}</props.Heading>
      {carries.length === 0 ? null : (
        <div className="grid gap-w3-heading">
          <Subheading className="text-w3-sub">{t("monster.full.carries")}</Subheading>
          <ul>
            {carries.map((id, row) => (
              <ItemLine
                key={id}
                id={id}
                item={items.get(id)}
                context={carriedContexts?.[row]}
                loot={props.loot}
                strings={strings}
                section={carried}
              />
            ))}
          </ul>
        </div>
      )}
      {groups.map((group, index) => (
        <div key={group.key} className="grid gap-w3-heading">
          <Subheading className="text-w3-sub">{group.heading}</Subheading>
          <Entries
            entries={group.entries}
            items={items}
            loot={props.loot}
            strings={strings}
            section={group.section}
            contexts={contexts[index]}
          />
        </div>
      ))}
    </section>
  );
}
