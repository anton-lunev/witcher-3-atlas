import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { lootIndex } from "../data/loot-contents.ts";
import type { CountRange, ItemId, LootFile, LootTableId, StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { Entries } from "../ui/CatalogDetails.tsx";
import { ItemLine, lineContexts } from "../ui/ItemList.tsx";
import { dropsOf } from "./model.ts";
import { useNamedItems } from "./useNamedItems.ts";

// What a kill can leave, grouped as a container's contents are (docs/ui.md sections 6.8, 6.28).
export function MonsterDrops(props: {
  readonly drops: ReadonlyArray<LootTableId>;
  readonly uncertain: ReadonlyArray<LootTableId> | undefined;
  // The trophies and mutagens every member of the spawn carries (docs/data-sources.md, Traits).
  readonly carries?: ReadonlyArray<ItemId> | undefined;
  readonly name: string;
  readonly loot: LootFile | undefined;
  readonly strings: StringsFile | undefined;
}): ReactNode {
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
    { key: "may", heading: t("catalog.may"), entries: possible },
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
    <section aria-label={label} className="grid gap-1">
      <h5 className="w3-list-icon-heading font-medium text-w3-title w3-type-counter">
        {t("monster.drops")}
      </h5>
      {carries.length === 0 ? null : (
        <div>
          <h6 className="w3-list-icon-heading py-1 text-w3-sub">{t("monster.full.carries")}</h6>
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
        <div key={group.key}>
          <h6 className="w3-list-icon-heading py-1 text-w3-sub">{group.heading}</h6>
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
