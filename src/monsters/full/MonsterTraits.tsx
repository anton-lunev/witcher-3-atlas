import { Button } from "@ui-sdk/react/button";
import { use, type ReactNode } from "react";
import { Trans, useTranslation } from "react-i18next";
import { namedItemText } from "../../data/names.ts";
import type { BestiaryEntry } from "../../data/schema.ts";
import { formatNumber } from "../../i18n/numbers.ts";
import { OpenItem } from "../../items/open-item.ts";
import { LINK_TARGET } from "../../ui/classes.ts";
import { ITEM_LINK, QUALITY, type TipCatalog } from "../../ui/ItemList.tsx";
import { distinctMonsterNames } from "../model.ts";
import type { TraitNames } from "../trait-names.ts";
import { healthLabel } from "../traits.ts";

export function MonsterTraits(props: {
  readonly Heading: "h2" | "h3";
  readonly entry: BestiaryEntry;
  readonly catalog: TipCatalog;
  readonly name: string;
  readonly names: TraitNames;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const open = use(OpenItem);
  const { entry, catalog } = props;
  const health = healthLabel(entry, props.names, t, i18n.language);
  const oils = (entry.oils ?? []).flatMap((id) => {
    const item = catalog.items.get(id);
    const key = item?.nameStringId;
    const name = namedItemText(catalog.strings, key);
    return key === undefined || name === undefined
      ? []
      : [{ id, key, name, color: QUALITY.get(item?.quality ?? 1) }];
  });
  const oilNames = distinctMonsterNames(
    oils.map(({ name }) => name),
    (name, number) => t("monster.numbered", { name, number: formatNumber(number, i18n.language) }),
  );
  if (!health && !entry.flies && !entry.regenerates && oils.length === 0) return null;
  return (
    <section className="grid gap-w3-heading">
      <props.Heading className="text-w3-title w3-type-counter">
        {t("monster.full.traits")}
      </props.Heading>
      {health ? <p>{health}</p> : null}
      {entry.flies ? <p>{t("monster.full.flies")}</p> : null}
      {entry.regenerates ? <p>{t("monster.full.regenerates")}</p> : null}
      {oils.map(({ id, key, name, color }, at) => (
        <p key={id}>
          <Trans
            i18nKey="monster.full.oil"
            values={{ name }}
            components={{
              oil:
                open === undefined ? (
                  <span className={color} />
                ) : (
                  <Button
                    aria-label={t("monster.full.oilOf", {
                      oil: oilNames[at] ?? name,
                      name: props.name,
                    })}
                    className={`${color ?? ""} ${ITEM_LINK} ${LINK_TARGET} pt-px`}
                    onClick={() => open(key)}
                  />
                ),
            }}
          />
        </p>
      ))}
    </section>
  );
}
