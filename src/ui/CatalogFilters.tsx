import { useAtom, useAtomValue } from "@effect/atom-react";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  containerFilters,
  containerName,
  filterKind,
  herbName,
  merchantKindName,
  type ContainerFilter,
} from "../data/catalog.ts";
import type { Catalog } from "../data/useCatalog.ts";
import type { StringsFile } from "../data/schema.ts";
import { pinTypeShown } from "../map/filters.ts";
import type { PinArtSet } from "../map/pin-art.ts";
import { filtersAtom, hideLegendCountsAtom, progressAtom } from "../state/preferences.ts";
import { containerProgressKey, featureProgressKey, found } from "../state/progress-model.ts";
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
  const progress = useAtomValue(progressAtom);
  const { catalog, art, strings } = props;
  const iconOf = (id: string) => {
    const symbol = art?.symbols.get(id);
    return symbol === undefined ? undefined : <LegendIcon symbol={symbol} />;
  };
  const counts = new Map<string, { total: number; marked: number }>();
  for (const merchant of catalog.merchants?.merchants ?? []) {
    const count = counts.get(merchant.pinType) ?? { total: 0, marked: 0 };
    count.total += 1;
    if (found(progress, featureProgressKey(merchant.id))) count.marked += 1;
    counts.set(merchant.pinType, count);
  }
  const containerCounts = new Map<ContainerFilter, { total: number; marked: number }>();
  let containersFound = 0;
  for (const container of catalog.containers?.containers ?? []) {
    const kind = filterKind(container.kind);
    const count = containerCounts.get(kind) ?? { total: 0, marked: 0 };
    count.total += 1;
    if (found(progress, containerProgressKey(container.id))) {
      count.marked += 1;
      containersFound += 1;
    }
    containerCounts.set(kind, count);
  }

  return (
    <>
      {catalog.hasContainers ? (
        <div className="grid gap-1">
          <FilterRow
            name={t("catalog.allContainers")}
            shown={catalog.allContainers}
            onToggle={catalog.setAllContainers}
            icon={iconOf("Container")}
            {...(catalog.allContainersLoaded && containersFound > 0
              ? { number: catalog.containers?.containers.length ?? 0, found: containersFound }
              : {})}
            hideCount={hideCounts}
          />
          {catalog.allContainers ? (
            <div role="group" aria-labelledby={kindsId}>
              <FilterHeader id={kindsId} name={t("catalog.containerKinds")} />
              <div className={FILTER_GRID}>
                {containerFilters.map((kind) => {
                  const count = containerCounts.get(kind);
                  return (
                    <FilterRow
                      key={kind}
                      name={containerName(kind)}
                      ariaLabel={t("catalog.containerFilter", { name: containerName(kind) })}
                      shown={!catalog.hiddenKinds.includes(kind)}
                      onToggle={() => catalog.toggleKind(kind)}
                      {...(count === undefined || !catalog.allContainersLoaded
                        ? {}
                        : { number: count.total, found: count.marked })}
                      hideCount={hideCounts}
                    />
                  );
                })}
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
              const marked = catalog.herbRows.byKind
                .get(kind.item)
                ?.filter(({ id }) => found(progress, featureProgressKey(id))).length;
              return (
                <FilterRow
                  key={kind.item}
                  name={name}
                  ariaLabel={t("catalog.herbFilter", { name })}
                  number={kind.count}
                  found={marked}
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
            {Array.from(counts, ([id, count]) => {
              const name = merchantKindName(id, catalog.merchants, strings);
              return (
                <FilterRow
                  key={id}
                  name={name}
                  ariaLabel={t("catalog.merchantFilter", { name, id })}
                  number={count.total}
                  found={count.marked}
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
