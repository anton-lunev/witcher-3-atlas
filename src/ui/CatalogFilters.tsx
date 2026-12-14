import { useAtom, useAtomValue } from "@effect/atom-react";
import { memoize } from "effect/Function";
import { useEffect, useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { markMilestone } from "../lib/milestones.ts";
import {
  CONTAINER_PIN,
  containerFilters,
  containerName,
  containerSymbol,
  filterKind,
  herbName,
  isFeatured,
  merchantKindName,
  merchantPosition,
  type ContainerFilter,
  type HerbRows,
} from "../data/catalog.ts";
import type { CatalogFilterState } from "../data/useCatalog.ts";
import type { ContainersFile, MerchantsFile, ItemId, StringsFile } from "../data/schema.ts";
import { pinTypeShown } from "../map/filters.ts";
import type { PinArtSet } from "../map/pin-art.ts";
import { filtersAtom, hideLegendCountsAtom } from "../state/preferences.ts";
import {
  containerProgressKey,
  featureProgressKey,
  found,
  type Progress,
  regionContainerPrefix,
} from "../state/progress-model.ts";
import { progressAtom } from "../state/progress-storage.ts";
import { ownedItemsAtom } from "../saves/save-view.ts";
import { ownedLine } from "../saves/owned-words.ts";
import {
  badgeFit,
  FilterGrid,
  FilterGroup,
  FilterHeader,
  FilterRow,
  LegendIcon,
} from "./FilterRow.tsx";
import { Disclosure, DisclosurePanel, DisclosureTrigger } from "./Disclosure.tsx";

type Count = { total: number; marked: number };
const noCounts: ReadonlyMap<never, Count> = new Map<never, Count>();
function tally<K>(counts: Map<K, Count>, kind: K, marked: boolean): void {
  const count = counts.get(kind) ?? { total: 0, marked: 0 };
  count.total += 1;
  if (marked) count.marked += 1;
  counts.set(kind, count);
}

const merchantCounts = memoize((file: MerchantsFile) =>
  memoize((progress: Progress) => {
    const counts = new Map<string, Count>();
    // Only merchants the map can place, so the badge counts the pins the map draws.
    for (const merchant of file.merchants) {
      if (merchantPosition(merchant.location) === undefined) continue;
      tally(counts, merchant.pinType, found(progress, featureProgressKey(merchant.id)));
    }
    return counts;
  }),
);

// Marked containers of a region, counted from the stored marks so the count needs no full file.
const regionContainerMarks = memoize((progress: Progress) =>
  memoize((file: ContainersFile) => {
    const prefix = regionContainerPrefix(file.region);
    return Object.keys(progress.entries).filter(
      (key) => key.startsWith(prefix) && found(progress, key),
    ).length;
  }),
);

const containerProgress = memoize((file: ContainersFile) =>
  memoize((progress: Progress) => {
    const counts = new Map<ContainerFilter, Count>();
    let markedTotal = 0;
    for (const container of file.containers) {
      const marked = found(progress, containerProgressKey(container.id));
      tally(counts, filterKind(container.kind), marked);
      if (marked) markedTotal += 1;
    }
    return { counts, markedTotal };
  }),
);

// Either file knows which containers are notable, so the count shows before the full file loads.
const notableMarks = memoize((file: ContainersFile) =>
  memoize(
    (progress: Progress) =>
      file.containers.filter(
        (container) => isFeatured(container) && found(progress, containerProgressKey(container.id)),
      ).length,
  ),
);

const herbCounts = memoize((rows: HerbRows) =>
  memoize((progress: Progress) => {
    const counts = new Map<ItemId, number>();
    for (const [kind, points] of rows.byKind) {
      let marked = 0;
      for (const { id } of points) if (found(progress, featureProgressKey(id))) marked += 1;
      if (marked > 0) counts.set(kind, marked);
    }
    return counts;
  }),
);

export function CatalogFilters(props: {
  readonly catalog: CatalogFilterState;
  readonly strings: StringsFile | undefined;
  readonly art: PinArtSet | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const owned = useAtomValue(ownedItemsAtom);
  const merchantsId = useId();
  const kindsId = useId();
  const [filters, setFilters] = useAtom(filtersAtom);
  const hideCounts = useAtomValue(hideLegendCountsAtom);
  const progress = useAtomValue(progressAtom);
  const { catalog, art, strings } = props;
  useEffect(() => markMilestone("atlas:panel-interactive"), []);
  const iconOf = (id: string) => {
    const symbol = art?.symbols.get(id);
    return symbol === undefined ? undefined : <LegendIcon symbol={symbol} />;
  };
  const counts =
    catalog.merchants === undefined ? noCounts : merchantCounts(catalog.merchants)(progress);
  const containers =
    catalog.containers === undefined ? undefined : containerProgress(catalog.containers)(progress);
  const containersFound =
    catalog.containers === undefined
      ? 0
      : catalog.allContainersLoaded
        ? (containers?.markedTotal ?? 0)
        : regionContainerMarks(progress)(catalog.containers);
  const herbs = herbCounts(catalog.herbRows)(progress);

  return (
    <>
      {catalog.hasContainers ? (
        <div className="grid gap-1">
          {catalog.notableContainers === 0 ? null : (
            <FilterRow
              name={t("catalog.notableContainers")}
              ariaLabel={t("catalog.notableFilter")}
              number={catalog.notableContainers}
              found={
                catalog.containers === undefined ? 0 : notableMarks(catalog.containers)(progress)
              }
              hideCount={hideCounts}
              shown={pinTypeShown(CONTAINER_PIN, filters)}
              onToggle={(shown) =>
                setFilters((current) => ({
                  ...current,
                  pinTypeOverrides: { ...current.pinTypeOverrides, [CONTAINER_PIN]: shown },
                }))
              }
              icon={iconOf(CONTAINER_PIN)}
            />
          )}
          <FilterRow
            name={t("catalog.allContainers")}
            shown={catalog.allContainers}
            onToggle={catalog.setAllContainers}
            icon={iconOf(CONTAINER_PIN)}
            {...(catalog.containerTotal !== undefined
              ? { number: catalog.containerTotal, found: containersFound }
              : {})}
            hideCount={hideCounts}
          />
          {catalog.allContainers ? (
            <FilterGroup labelledBy={kindsId}>
              <FilterHeader id={kindsId} name={t("catalog.containerKinds")} />
              <FilterGrid
                fit={badgeFit(
                  containerFilters.flatMap((kind) => {
                    const count = containers?.counts.get(kind);
                    return count === undefined ? [] : [{ found: count.marked, total: count.total }];
                  }),
                )}
              >
                {containerFilters.map((kind) => {
                  const count = containers?.counts.get(kind);
                  return (
                    <FilterRow
                      key={kind}
                      name={containerName(kind)}
                      ariaLabel={t("catalog.containerFilter", { name: containerName(kind) })}
                      shown={!catalog.hiddenKinds.includes(kind)}
                      onToggle={() => catalog.toggleKind(kind)}
                      icon={iconOf(containerSymbol(kind))}
                      {...(count === undefined || !catalog.allContainersLoaded
                        ? {}
                        : { number: count.total, found: count.marked })}
                      hideCount={hideCounts}
                    />
                  );
                })}
              </FilterGrid>
            </FilterGroup>
          ) : null}
        </div>
      ) : null}
      {!catalog.hasHerbs ? null : (
        <Disclosure
          onOpenChange={(open) => {
            if (open) catalog.openHerbs();
          }}
        >
          <DisclosureTrigger>{t("catalog.herbs")}</DisclosureTrigger>
          <DisclosurePanel className="mt-1">
            {catalog.herbs === undefined ? (
              <p role="status" className="text-w3-body w3-type-counter">
                {catalog.herbsFailed ? t("catalog.detailsUnavailable") : t("catalog.loading")}
              </p>
            ) : (
              <FilterGroup label={t("catalog.herbKinds")}>
                <FilterGrid
                  fit={badgeFit(
                    catalog.herbs.map((kind) => ({
                      found: herbs.get(kind.item) ?? 0,
                      total: kind.count,
                    })),
                  )}
                >
                  {catalog.herbs.map((kind) => {
                    const name = herbName(kind, strings);
                    const marked = herbs.get(kind.item);
                    const mark = ownedLine(owned.get(kind.item), t, i18n.language);
                    const label = t("catalog.herbFilter", { name });
                    return (
                      <FilterRow
                        key={kind.item}
                        name={name}
                        ariaLabel={mark ? t("items.withOwned", { label, owned: mark }) : label}
                        note={mark}
                        number={kind.count}
                        found={marked ?? 0}
                        hideCount={hideCounts}
                        icon={iconOf("Herb")}
                        shown={catalog.pickedHerbs.includes(kind.item)}
                        onToggle={() => catalog.toggleHerb(kind.item)}
                      />
                    );
                  })}
                </FilterGrid>
              </FilterGroup>
            )}
          </DisclosurePanel>
        </Disclosure>
      )}
      {counts.size === 0 ? null : (
        <FilterGroup labelledBy={merchantsId}>
          <FilterHeader id={merchantsId} name={t("catalog.merchants")} />
          <FilterGrid
            fit={badgeFit(
              Array.from(counts.values(), (count) => ({ found: count.marked, total: count.total })),
            )}
          >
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
          </FilterGrid>
        </FilterGroup>
      )}
    </>
  );
}
