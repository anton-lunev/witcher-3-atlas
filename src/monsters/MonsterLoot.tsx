import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ItemId, LootEntry, LootFile } from "../data/schema.ts";
import { SECTION_HEADING } from "../ui/classes.ts";
import { ItemLine, lineContexts, type TipCatalog } from "../ui/ItemList.tsx";
import { Entries } from "../ui/LootEntries.tsx";

const SUBHEADING = { h2: "h3", h3: "h4", h4: "h5", h5: "h6" } as const;

export function MonsterLoot(props: {
  readonly Heading: keyof typeof SUBHEADING;
  readonly name: string;
  readonly loot: LootFile | undefined;
  readonly catalog: TipCatalog;
  readonly carries: ReadonlyArray<ItemId>;
  readonly groups: ReadonlyArray<{
    readonly key: string;
    readonly heading: string;
    readonly entries: ReadonlyArray<LootEntry>;
  }>;
}): ReactNode {
  const { t } = useTranslation();
  const {
    carries,
    name,
    catalog: { items, strings },
  } = props;
  const Subheading = SUBHEADING[props.Heading];
  const sectionOf = (group: string) => t("monster.dropGroup", { group, name });
  const groups = props.groups
    .filter(({ entries }) => entries.length > 0)
    .map((group) => ({ ...group, section: sectionOf(group.heading) }));
  if (groups.length === 0 && carries.length === 0) return null;
  const carried = sectionOf(t("monster.full.carries"));
  const [carriedContexts, ...contexts] = lineContexts(
    [
      { section: carried, ids: carries },
      ...groups.map(({ section, entries }) => ({ section, ids: entries.map(({ item }) => item) })),
    ],
    items,
    strings,
  );

  return (
    <section aria-label={t("monster.dropsOf", { name })} className="grid gap-w3-heading">
      <props.Heading className={SECTION_HEADING}>{t("monster.drops")}</props.Heading>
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
