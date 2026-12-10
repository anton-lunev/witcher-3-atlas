import { memoize } from "effect/Function";
import { useState } from "react";
import type {
  Container,
  Feature,
  FeatureId,
  FloorId,
  HerbsFile,
  ItemId,
  LootNames,
  Merchant,
  MerchantPhase,
  MerchantsFile,
  ContainersFile,
  RegionId,
  StringsFile,
} from "./schema.ts";
import {
  containersAtom,
  featuredContainersAtom,
  floorContainersAtom,
  herbsAtom,
  isSettledFailure,
  lootAtom,
  lootNamesAtom,
  merchantsAtom,
  successOf,
  useDataAtom,
  useOptionalDataAtom,
} from "./atlas-data.ts";
import { floorContainerRows } from "./catalog-files.ts";
import {
  catalogFeature,
  containerDetails,
  containerId,
  containerPin,
  containerTitle,
  containerSymbol,
  featureId,
  filterKind,
  herbFeatures,
  herbName,
  herbRows,
  isContainerId,
  merchantKindName,
  merchantName,
  merchantPosition,
  merchantsOnFloors,
  type ContainerFilter,
  type ContainerDetails,
} from "./catalog.ts";
import { textOf } from "./names.ts";
import type { SearchEntry } from "../search/index.ts";
import { toggled } from "../ui/FilterRow.tsx";
import { containerProgressKey, featureProgressKey } from "../state/progress-model.ts";

const EMPTY_LABELS: ReadonlyMap<FeatureId, string> = new Map();
const EMPTY_PINS: ReadonlyArray<Feature> = [];

const phasesOf = (merchant: Merchant): ReadonlyArray<MerchantPhase> => [
  merchant,
  ...merchant.alternatives,
];

export function phaseId(merchant: Merchant, position: number): FeatureId {
  return featureId(position === 0 ? merchant.id : `${merchant.id}/phase/${position}`);
}

const phasesByFile = memoize(
  (file: MerchantsFile) =>
    new Map(
      file.merchants.flatMap((merchant) =>
        phasesOf(merchant).map(
          (phase, index) => [phaseId(merchant, index), { merchant, phase, index }] as const,
        ),
      ),
    ),
);
const emptyPhases: ReturnType<typeof phasesByFile> = new Map();

const aliasesByFiles = memoize((containers: ReadonlyMap<FeatureId, ContainerDetails>) =>
  memoize((merchants: ReturnType<typeof phasesByFile>) => {
    const aliases = new Map<FeatureId, string>();
    for (const [id, { container }] of containers)
      aliases.set(id, containerProgressKey(container.id));
    for (const [id, { merchant }] of merchants) aliases.set(id, featureProgressKey(merchant.id));
    return aliases;
  }),
);

// `memoize` for an argument that may be missing: the missing case is computed once.
function memoizeOptional<A extends object, O extends {} | null>(
  f: (a: A | undefined) => O,
): (a: A | undefined) => O {
  let missing: O | undefined;
  const present = memoize((a: A) => f(a));
  return (a) => (a === undefined ? (missing ??= f(undefined)) : present(a));
}

const isFeatured = (container: Container): boolean =>
  container.notable !== undefined && container.pins === undefined;
const featuredPins = memoize((file: ContainersFile) =>
  memoizeOptional((strings: StringsFile | undefined) =>
    file.containers.flatMap((container) =>
      isFeatured(container) ? [containerPin({ container, file }, strings)] : [],
    ),
  ),
);
const notableCount = memoize(
  (file: ContainersFile) => file.containers.filter((container) => isFeatured(container)).length,
);
const extraPins = memoize((file: ContainersFile) =>
  memoizeOptional((strings: StringsFile | undefined) =>
    memoize((hidden: ReadonlyArray<ContainerFilter>) =>
      file.containers.flatMap((container) =>
        container.notable !== undefined ||
        container.pins !== undefined ||
        hidden.includes(filterKind(container.kind))
          ? []
          : [containerPin({ container, file }, strings)],
      ),
    ),
  ),
);

function merchantPin(
  file: MerchantsFile,
  strings: StringsFile | undefined,
  id: FeatureId,
  merchant: Merchant,
  phase: MerchantPhase,
): Feature | undefined {
  const at = merchantPosition(phase.location);
  return at === undefined
    ? undefined
    : catalogFeature(
        id,
        merchant.pinType,
        merchantName(merchant, file, strings),
        at,
        phase.interior?.floorId,
        merchant.expansion,
      );
}

const merchantPins = memoize((file: MerchantsFile) => {
  const pins = (strings?: StringsFile) =>
    file.merchants.flatMap(
      (merchant) => merchantPin(file, strings, phaseId(merchant, 0), merchant, merchant) ?? [],
    );
  const withoutStrings = pins();
  const withStrings = memoize((strings: StringsFile) => pins(strings));
  return (strings: StringsFile | undefined) =>
    strings === undefined ? withoutStrings : withStrings(strings);
});

const EMPTY_SEARCH: ReadonlyArray<SearchEntry> = [];

// One entry array per input, so search keeps its index while the camera moves.
const containerSearch = memoizeOptional((file: ContainersFile | undefined) =>
  memoizeOptional((strings: StringsFile | undefined) =>
    memoizeOptional((names: LootNames | undefined): ReadonlyArray<SearchEntry> => {
      if (file === undefined) return EMPTY_SEARCH;
      return file.containers.flatMap((container) => {
        const aliases = [
          ...new Set(
            container.notable?.flatMap((reason) =>
              reason._tag === "GuaranteedTreasure"
                ? reason.entries.flatMap(({ item }) => textOf(strings, names?.[item]) ?? [])
                : [],
            ),
          ),
        ];
        return aliases.length === 0
          ? []
          : [
              {
                id: container.pins?.[0] ?? containerId(file.region, container.id),
                text: aliases.join(" · "),
                kind: "feature" as const,
              },
            ];
      });
    }),
  ),
);

const merchantSearch = memoizeOptional((file: MerchantsFile | undefined) =>
  memoizeOptional(
    (strings: StringsFile | undefined): ReadonlyArray<SearchEntry> =>
      file?.merchants.map((merchant): SearchEntry => ({
        id: merchant.id,
        text: merchantName(merchant, file, strings),
        aliases: merchant.pinTypes.map((kind) => merchantKindName(kind, file, strings)).join(" "),
        kind: "feature",
      })) ?? EMPTY_SEARCH,
  ),
);

const herbSearch = memoizeOptional((file: HerbsFile | undefined) =>
  memoizeOptional(
    (strings: StringsFile | undefined): ReadonlyArray<SearchEntry> =>
      file?.kinds.map((kind): SearchEntry => ({
        id: `herb:${kind.item}`,
        text: herbName(kind, strings),
        kind: "herb",
      })) ?? EMPTY_SEARCH,
  ),
);

// The place entries with the catalogue's: a container a place's pin owns lends it its items.
export const withCatalogSearch = memoize((entries: ReadonlyArray<SearchEntry>) =>
  memoize((containers: ReadonlyArray<SearchEntry>) =>
    memoize((merchants: ReadonlyArray<SearchEntry>) =>
      memoize((herbs: ReadonlyArray<SearchEntry>): ReadonlyArray<SearchEntry> => {
        if (containers.length + merchants.length + herbs.length === 0) return entries;
        const items = new Map(entries.map((entry) => [entry.id, entry]));
        for (const container of containers) {
          const existing = items.get(container.id);
          items.set(
            container.id,
            existing === undefined ? container : { ...existing, aliases: container.text },
          );
        }
        return [...items.values(), ...merchants, ...herbs];
      }),
    ),
  ),
);

const combinedPins = memoize((containers: ReadonlyArray<Feature>) =>
  memoize((merchants: ReadonlyArray<Feature>) => containers.concat(merchants)),
);

const selectionByPosition = new WeakMap<Feature["position"], readonly [Feature]>();
function pinsForSelection(pin: Feature | undefined): ReadonlyArray<Feature> {
  if (pin === undefined) return EMPTY_PINS;
  const cached = selectionByPosition.get(pin.position);
  const previous = cached?.[0];
  if (
    cached !== undefined &&
    previous?.id === pin.id &&
    previous.pinType === pin.pinType &&
    previous.sourceTag === pin.sourceTag &&
    previous.floorId === pin.floorId &&
    previous.expansion === pin.expansion
  )
    return cached;
  const next = [pin] as const;
  selectionByPosition.set(pin.position, next);
  return next;
}

export function useCatalog(
  region: RegionId,
  selected: FeatureId | undefined,
  strings: StringsFile | undefined,
  floorOpen: boolean,
) {
  const [allContainers, setAllContainers] = useState(false);
  const [hiddenKinds, setHiddenKinds] = useState<ReadonlyArray<ContainerFilter>>([]);
  const [pickedHerbs, setPickedHerbs] = useState<ReadonlyArray<ItemId>>([]);
  const featured = successOf(useDataAtom(featuredContainersAtom(region)));
  const herbs = successOf(useDataAtom(herbsAtom(region)));
  const merchants = successOf(useDataAtom(merchantsAtom(region)));
  const names = successOf(useOptionalDataAtom(featured !== undefined, lootNamesAtom));
  const floorContainers = successOf(useOptionalDataAtom(floorOpen, floorContainersAtom(region)));
  const featuredById = containerDetails(featured);
  const wantsContainer =
    selected !== undefined && (isContainerId(region, selected) || featuredById.has(selected));
  const fullResult = useOptionalDataAtom(allContainers || wantsContainer, containersAtom(region));
  const full = successOf(fullResult);
  const fullById = containerDetails(full);
  const container =
    selected === undefined ? undefined : (fullById.get(selected) ?? featuredById.get(selected));
  const rows = herbRows(herbs);
  const herb = selected === undefined ? undefined : rows.byId.get(selected);
  const merchantPhases = merchants === undefined ? emptyPhases : phasesByFile(merchants);
  const vendor = selected === undefined ? undefined : merchantPhases.get(selected);
  const progressAliases = aliasesByFiles(full === undefined ? featuredById : fullById)(
    merchantPhases,
  );
  const lootResult = useOptionalDataAtom(allContainers || wantsContainer, lootAtom);
  const loot = successOf(lootResult);
  const extraContainers =
    !allContainers || full === undefined ? EMPTY_PINS : extraPins(full)(strings)(hiddenKinds);
  const pins = combinedPins(featured === undefined ? EMPTY_PINS : featuredPins(featured)(strings))(
    merchants === undefined ? EMPTY_PINS : merchantPins(merchants)(strings),
  );
  const herbPins = herbFeatures(rows, pickedHerbs, strings);
  let selectionPin: Feature | undefined;
  if (
    merchants !== undefined &&
    vendor !== undefined &&
    vendor.index > 0 &&
    selected !== undefined
  ) {
    selectionPin = merchantPin(merchants, strings, selected, vendor.merchant, vendor.phase);
  } else if (herb !== undefined && !pickedHerbs.includes(herb.kind.item)) {
    selectionPin = catalogFeature(
      herb.id,
      "Herb",
      herbName(herb.kind, strings),
      herb.position,
      herb.floorId,
    );
  } else if (
    container !== undefined &&
    container.container.pins === undefined &&
    container.container.notable === undefined &&
    (!allContainers || hiddenKinds.includes(filterKind(container.container.kind)))
  ) {
    selectionPin = containerPin(container, strings);
  }
  const selectionPins = pinsForSelection(selectionPin);
  const searchContainers = containerSearch(featured)(strings)(names);
  const searchMerchants = merchantSearch(merchants)(strings);
  const searchHerbs = herbSearch(herbs)(strings);

  const floorRows = full === undefined ? (floorContainers ?? []) : floorContainerRows(full);
  function foundOn(floors: ReadonlyArray<FloorId>): ReadonlyArray<Feature> {
    const chosen = new Set(floors);
    const containers = floorRows.flatMap((row) =>
      chosen.has(row.floorId)
        ? [
            catalogFeature(
              row.pins?.[0] ?? containerId(region, row.id),
              containerSymbol(row.kind),
              containerTitle(row.kind, row.nameStringId, strings),
              row.position,
              row.floorId,
            ),
          ]
        : [],
    );
    const plants = floors.flatMap(
      (floor) =>
        rows.byFloor
          .get(floor)
          ?.map((point) =>
            catalogFeature(point.id, "Herb", herbName(point.kind, strings), point.position, floor),
          ) ?? [],
    );
    const vendors =
      merchants === undefined
        ? []
        : merchantsOnFloors(merchantPhases, chosen).map(({ id, merchant, at, floor }) =>
            catalogFeature(
              id,
              merchant.pinType,
              merchantName(merchant, merchants, strings),
              at,
              floor,
              merchant.expansion,
            ),
          );
    return containers.concat(plants, vendors);
  }

  return {
    allContainers,
    setAllContainers,
    hiddenKinds,
    toggleKind: (kind: ContainerFilter) => setHiddenKinds((hidden) => toggled(hidden, kind)),
    pickedHerbs,
    toggleHerb: (item: ItemId) => setPickedHerbs((picked) => toggled(picked, item)),
    selectHerb: (id: string) => {
      const kind = herbs?.kinds.find(({ item }) => `herb:${item}` === id);
      if (kind === undefined) return undefined;
      setPickedHerbs((picked) => (picked.includes(kind.item) ? picked : [...picked, kind.item]));
      return rows.byKind.get(kind.item)?.[0];
    },
    reset: () => {
      setAllContainers(false);
      setHiddenKinds([]);
      setPickedHerbs([]);
    },
    hasContainers: featured !== undefined,
    notableContainers: featured === undefined ? 0 : notableCount(featured),
    herbs: herbs?.kinds,
    herbRows: rows,
    containers: full ?? featured,
    allContainersLoaded: full !== undefined,
    containerTotal: full?.containers.length ?? featured?.total,
    progressAliases,
    merchants,
    pins,
    extraContainers,
    selectionPins,
    herbPins,
    herbLabels: EMPTY_LABELS,
    vendor,
    merchantPhases,
    herb,
    container,
    wantsContainer,
    loot,
    foundOn,
    failed: isSettledFailure(fullResult) || isSettledFailure(lootResult),
    searchContainers,
    searchMerchants,
    searchHerbs,
  };
}

export type Catalog = ReturnType<typeof useCatalog>;
