import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react";
import { memoize } from "effect/Function";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  CONTAINER_PIN,
  containerFilters,
  containerName,
  containerSymbol,
  filterKind,
  herbName,
  isFeatured,
  merchantPosition,
  type ContainerFilter,
  type HerbRows,
} from "../data/catalog.ts";
import type { CatalogFilterState } from "../data/useCatalog.ts";
import type { ContainersFile, MerchantsFile, ItemId, StringsFile } from "../data/schema.ts";
import { pinTypeShown } from "../map/filters.ts";
import type { PinArtSet } from "../map/pin-art.ts";
import {
  filtersAtom,
  hiddenContainerKindsAtom,
  hideLegendCountsAtom,
  pickedHerbsAtom,
} from "../state/preferences.ts";
import {
  containerProgressKey,
  featureProgressKey,
  found,
  progressOf,
  type Progress,
  regionContainerPrefix,
} from "../state/progress-model.ts";
import { progressAtom } from "../state/progress-storage.ts";
import { ownedItemsAtom, shownSaveAtom } from "../saves/save-view.ts";
import { useOwnedBadges } from "../saves/owned-words.ts";
import { FilterGrid, FilterHeader, FilterRow, LegendIcon } from "./FilterRow.tsx";
import { FilterSection, groupShown } from "./FilterSection.tsx";

type Count = { total: number; marked: number | null };
function tally<K>(counts: Map<K, Count>, kind: K, marked: boolean | undefined): void {
  const count = counts.get(kind) ?? { total: 0, marked: 0 };
  count.total += 1;
  if (marked === undefined) count.marked = null;
  else if (marked && count.marked !== null) count.marked += 1;
  counts.set(kind, count);
}

export const merchantCounts = memoize((file: MerchantsFile) =>
  memoize((progress: Progress) => {
    const counts = new Map<string, Count>();
    // Only merchants the map can place, so the badge counts the pins the map draws.
    for (const merchant of file.merchants) {
      if (merchantPosition(merchant.location) === undefined) continue;
      tally(counts, merchant.pinType, progressOf(progress, featureProgressKey(merchant.id)));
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
      const marked = progressOf(progress, containerProgressKey(container.id));
      tally(counts, filterKind(container.kind), marked);
      if (marked) markedTotal += 1;
    }
    return { counts, markedTotal };
  }),
);

// Either file knows which containers are notable, so the count shows before the full file loads.
const notableMarks = memoize((file: ContainersFile) =>
  memoize((progress: Progress) => {
    let marked = 0;
    for (const container of file.containers) {
      if (!isFeatured(container)) continue;
      const state = progressOf(progress, containerProgressKey(container.id));
      if (state === undefined) return null;
      if (state) marked += 1;
    }
    return marked;
  }),
);

const herbCounts = memoize((rows: HerbRows) =>
  memoize((progress: Progress) => {
    const counts = new Map<ItemId, number | null>();
    for (const [kind, points] of rows.byKind) {
      let marked: number | null = 0;
      for (const { id } of points) {
        const state = progressOf(progress, featureProgressKey(id));
        if (state === undefined) {
          marked = null;
          break;
        }
        if (state) marked += 1;
      }
      counts.set(kind, marked);
    }
    return counts;
  }),
);

const iconFor = (art: PinArtSet | undefined) => (id: string) => {
  const symbol = art?.symbols.get(id);
  return symbol === undefined ? undefined : <LegendIcon symbol={symbol} />;
};

// Notable containers and All containers, with its kinds while it is on (docs/ui.md section 6.5).
export function ContainerFilters(props: {
  readonly catalog: CatalogFilterState;
  readonly art: PinArtSet | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const [filters, setFilters] = useAtom(filtersAtom);
  const setHiddenKinds = useAtomSet(hiddenContainerKindsAtom);
  const hideCounts = useAtomValue(hideLegendCountsAtom);
  const progress = useAtomValue(progressAtom);
  const { catalog } = props;
  const iconOf = iconFor(props.art);
  const unknown = useAtomValue(shownSaveAtom, (source) => {
    const region = catalog.containers?.region;
    const prefix = region && regionContainerPrefix(region);
    return source?.unreadContainers?.some(
      (key) => (!prefix || key.startsWith(prefix)) && !found(progress, key),
    );
  });
  if (!catalog.hasContainers) return null;
  const containers =
    catalog.containers === undefined ? undefined : containerProgress(catalog.containers)(progress);
  const containersFound = unknown
    ? null
    : catalog.containers === undefined
      ? 0
      : catalog.allContainersLoaded
        ? (containers?.markedTotal ?? 0)
        : regionContainerMarks(progress)(catalog.containers);
  const notable = catalog.notableContainers > 0;
  const notableShown = pinTypeShown(CONTAINER_PIN, filters);
  return (
    <FilterSection
      id="containers"
      name={t("filters.group.containers")}
      {...(catalog.containerTotal === undefined
        ? {}
        : { count: { found: containersFound, total: catalog.containerTotal } })}
      shown={groupShown([
        ...(notable ? [notableShown] : []),
        catalog.allContainers,
        ...(catalog.allContainers
          ? containerFilters.map((kind) => !catalog.hiddenKinds.includes(kind))
          : []),
      ])}
      onShownChange={(shown) => {
        if (notable)
          setFilters((current) => ({
            ...current,
            pinTypeOverrides: { ...current.pinTypeOverrides, [CONTAINER_PIN]: shown },
          }));
        catalog.setAllContainers(shown);
        if (shown) setHiddenKinds([]);
      }}
    >
      <FilterGrid>
        {notable ? (
          <FilterRow
            name={t("catalog.notableContainers")}
            ariaLabel={t("catalog.notableFilter")}
            number={catalog.notableContainers}
            found={
              catalog.containers === undefined ? 0 : notableMarks(catalog.containers)(progress)
            }
            hideCount={hideCounts}
            shown={notableShown}
            onToggle={(shown) =>
              setFilters((current) => ({
                ...current,
                pinTypeOverrides: { ...current.pinTypeOverrides, [CONTAINER_PIN]: shown },
              }))
            }
            icon={iconOf(CONTAINER_PIN)}
          />
        ) : null}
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
      </FilterGrid>
      {catalog.allContainers ? (
        <>
          <FilterHeader name={t("catalog.containerKinds")} />
          <FilterGrid>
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
        </>
      ) : null}
    </FilterSection>
  );
}

// The herb kinds of the region, folded by default: the rows need the herbs file, which opening the
// group loads (docs/ui.md section 6.5).
export function HerbFilters(props: {
  readonly catalog: CatalogFilterState;
  readonly strings: StringsFile | undefined;
  readonly art: PinArtSet | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const { line: ownedLine } = useOwnedBadges();
  const owned = useAtomValue(ownedItemsAtom);
  const setPicked = useAtomSet(pickedHerbsAtom);
  const hideCounts = useAtomValue(hideLegendCountsAtom);
  const progress = useAtomValue(progressAtom);
  const { catalog, strings } = props;
  const iconOf = iconFor(props.art);
  if (!catalog.hasHerbs) return null;
  const herbs = herbCounts(catalog.herbRows)(progress);
  const kinds = catalog.herbs;
  const items = kinds?.map((kind) => kind.item) ?? [];
  return (
    <FilterSection
      id="herbs"
      name={t("catalog.herbs")}
      {...(kinds === undefined
        ? {}
        : {
            count: {
              found: [...herbs.values()].includes(null)
                ? null
                : kinds.reduce((sum, kind) => sum + (herbs.get(kind.item) ?? 0), 0),
              total: kinds.reduce((sum, kind) => sum + kind.count, 0),
            },
          })}
      shown={
        kinds === undefined
          ? catalog.pickedHerbs.length > 0
            ? "mixed"
            : false
          : groupShown(items.map((item) => catalog.pickedHerbs.includes(item)))
      }
      disabled={kinds === undefined}
      onShownChange={(shown) =>
        setPicked((current) => [
          ...current.filter((item) => !items.includes(item)),
          ...(shown ? items : []),
        ])
      }
    >
      {kinds === undefined ? (
        <p role="status" className="px-2 text-w3-body w3-type-counter">
          {catalog.herbsFailed ? t("catalog.detailsUnavailable") : t("catalog.loading")}
        </p>
      ) : (
        <FilterGrid>
          {kinds.map((kind) => {
            const name = herbName(kind, strings);
            const mark = ownedLine(owned.get(kind.item));
            const label = t("catalog.herbFilter", { name });
            return (
              <FilterRow
                key={kind.item}
                name={name}
                ariaLabel={mark ? t("items.withOwned", { label, owned: mark }) : label}
                note={mark}
                number={kind.count}
                found={herbs.get(kind.item)}
                hideCount={hideCounts}
                icon={iconOf("Herb")}
                shown={catalog.pickedHerbs.includes(kind.item)}
                onToggle={() => catalog.toggleHerb(kind.item)}
              />
            );
          })}
        </FilterGrid>
      )}
    </FilterSection>
  );
}
