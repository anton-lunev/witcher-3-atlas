import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { BestiaryEntry, LootEntry, LootFile } from "../../data/schema.ts";
import { Entries } from "../../ui/LootEntries.tsx";
import { ItemLine, lineContexts, type TipCatalog } from "../../ui/ItemList.tsx";

export function MonsterLoot(props: {
  readonly Heading: "h2" | "h3";
  readonly entry: BestiaryEntry;
  readonly name: string;
  readonly loot: LootFile | undefined;
  readonly catalog: TipCatalog;
  readonly drops: ReadonlyArray<LootEntry>;
}): ReactNode {
  const Subheading = props.Heading === "h2" ? "h3" : "h4";
  const { t } = useTranslation();
  const {
    entry: { carries = [] },
    name,
    loot,
    catalog: { items, strings },
    drops,
  } = props;
  if (!carries.length && !drops.length) return null;
  const carried = t("monster.dropGroup", { group: t("monster.full.carries"), name });
  const may = t("monster.dropGroup", { group: t("monster.mayDrop"), name });
  const [always, possible] = lineContexts(
    [
      { section: carried, ids: carries },
      { section: may, ids: drops.map(({ item }) => item) },
    ],
    items,
    strings,
  );
  return (
    <section className="grid gap-w3-heading" aria-label={t("monster.dropsOf", { name })}>
      <props.Heading className="text-w3-title w3-type-counter">{t("monster.drops")}</props.Heading>
      {carries.length === 0 ? null : (
        <div className="grid gap-w3-heading">
          <Subheading className="text-w3-sub">{t("monster.full.carries")}</Subheading>
          <ul>
            {carries.map((id, i) => (
              <ItemLine
                key={id}
                id={id}
                item={items.get(id)}
                context={always?.[i]}
                loot={loot}
                strings={strings}
                section={carried}
              />
            ))}
          </ul>
        </div>
      )}
      {drops.length === 0 ? null : (
        <div className="grid gap-w3-heading">
          <Subheading className="text-w3-sub">{t("monster.mayDrop")}</Subheading>
          <Entries
            entries={drops}
            items={items}
            loot={loot}
            strings={strings}
            section={may}
            contexts={possible}
          />
        </div>
      )}
    </section>
  );
}
