import { useAtom, useAtomValue } from "@effect/atom-react";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { containerFilters, containerName, herbName, merchantKindName } from "../data/catalog.ts";
import { NOTABLE_PIN, type Catalog } from "../data/useCatalog.ts";
import type { StringsFile } from "../data/schema.ts";
import { pinTypeShown } from "../map/filters.ts";
import type { PinArtSet } from "../map/pin-art.ts";
import { filtersAtom, hideLegendCountsAtom } from "../state/preferences.ts";
import { FILTER_GRID, FilterHeader, FilterRow, LegendIcon } from "./FilterRow.tsx";
import { CATALOG_ACTION } from "./CatalogDetails.tsx";

export function CatalogFilters(props: {
  readonly catalog: Catalog;
  readonly strings: StringsFile | undefined;
  readonly art: PinArtSet | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const merchantsId = useId();
  const kindsId = useId();
  const [filters, setFilters] = useAtom(filtersAtom);
  const hideCounts = useAtomValue(hideLegendCountsAtom);
  const { catalog, art, strings } = props;
  const iconOf = (id: string) => {
    const symbol = art?.symbols.get(id);
    return symbol === undefined ? undefined : <LegendIcon symbol={symbol} />;
  };
  const counts = new Map<string, number>();
  for (const merchant of catalog.merchants?.merchants ?? []) {
    counts.set(merchant.pinType, (counts.get(merchant.pinType) ?? 0) + 1);
  }

  return (
    <>
      {catalog.hasContainers ? (
        <div className="grid gap-1">
          {catalog.notableContainers === 0 ? null : (
            <FilterRow
              name={t("catalog.notableContainers")}
              ariaLabel={t("catalog.notableFilter")}
              number={catalog.notableContainers}
              hideCount={hideCounts}
              shown={pinTypeShown(NOTABLE_PIN, filters)}
              onToggle={(shown) =>
                setFilters((current) => ({
                  ...current,
                  pinTypeOverrides: { ...current.pinTypeOverrides, [NOTABLE_PIN]: shown },
                }))
              }
              icon={iconOf(NOTABLE_PIN)}
            />
          )}
          <FilterRow
            name={t("catalog.allContainers")}
            shown={catalog.allContainers}
            onToggle={catalog.setAllContainers}
            icon={iconOf(NOTABLE_PIN)}
          />
          {catalog.allContainers ? (
            <div role="group" aria-labelledby={kindsId}>
              <FilterHeader id={kindsId} name={t("catalog.containerKinds")} />
              <div className={FILTER_GRID}>
                {containerFilters.map((kind) => (
                  <FilterRow
                    key={kind}
                    name={containerName(kind)}
                    ariaLabel={t("catalog.containerFilter", { name: containerName(kind) })}
                    shown={!catalog.hiddenKinds.includes(kind)}
                    onToggle={() => catalog.toggleKind(kind)}
                  />
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      {catalog.herbs === undefined || catalog.herbs.length === 0 ? null : (
        <Collapsible>
          <CollapsibleTrigger className={CATALOG_ACTION}>{t("catalog.herbs")}</CollapsibleTrigger>
          <CollapsiblePanel className={`${FILTER_GRID} mt-1`}>
            {catalog.herbs.map((kind) => {
              const name = herbName(kind, strings);
              return (
                <FilterRow
                  key={kind.item}
                  name={name}
                  ariaLabel={t("catalog.herbFilter", { name })}
                  number={kind.count}
                  hideCount={hideCounts}
                  icon={iconOf("Herb")}
                  shown={catalog.pickedHerbs.includes(kind.item)}
                  onToggle={() => catalog.toggleHerb(kind.item)}
                />
              );
            })}
          </CollapsiblePanel>
        </Collapsible>
      )}
      {counts.size === 0 ? null : (
        <div role="group" aria-labelledby={merchantsId}>
          <FilterHeader id={merchantsId} name={t("catalog.merchants")} />
          <div className={FILTER_GRID}>
            {Array.from(counts, ([id, number]) => {
              const name = merchantKindName(id, catalog.merchants, strings);
              return (
                <FilterRow
                  key={id}
                  name={name}
                  ariaLabel={t("catalog.merchantFilter", { name, id })}
                  number={number}
                  hideCount={hideCounts}
                  icon={iconOf(id)}
                  shown={pinTypeShown(id, filters)}
                  onToggle={(shown) =>
                    setFilters((current) => ({
                      ...current,
                      pinTypeOverrides: { ...current.pinTypeOverrides, [id]: shown },
                    }))
                  }
                />
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
