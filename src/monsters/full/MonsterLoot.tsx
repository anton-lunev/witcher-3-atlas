import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { BestiaryEntry, LootEntry, LootFile } from "../../data/schema.ts";
import { Entries } from "../../ui/CatalogDetails.tsx";
import { ItemLine, lineContexts, type TipCatalog } from "../../ui/ItemList.tsx";

export function MonsterLoot(props: {
  readonly entry: BestiaryEntry;
  readonly name: string;
  readonly loot: LootFile | undefined;
  readonly catalog: TipCatalog;
  readonly drops: ReadonlyArray<LootEntry>;
}): ReactNode {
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
  const may = t("monster.dropGroup", { group: t("catalog.may"), name });
  const [always, possible] = lineContexts(
    [
      { section: carried, ids: carries },
      { section: may, ids: drops.map(({ item }) => item) },
    ],
    items,
    strings,
  );
  return (
    <section className="grid gap-1" aria-label={t("monster.dropsOf", { name })}>
      <h5 className="font-medium text-w3-title w3-type-counter">{t("monster.drops")}</h5>
      {carries.length === 0 ? null : (
        <div className="grid gap-1">
          <h6 className="w3-list-icon-heading text-w3-sub">{t("monster.full.carries")}</h6>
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
        <div className="grid gap-1">
          <h6 className="w3-list-icon-heading text-w3-sub">{t("catalog.may")}</h6>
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
