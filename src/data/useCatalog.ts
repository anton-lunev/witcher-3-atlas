import { memoize } from "effect/Function";
import { AsyncResult } from "effect/reactivity";
import { useAtom } from "@effect/atom-react";
import type {
  Feature,
  FeatureId,
  ItemId,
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
  merchantsAtom,
  successOf,
  useDataAtom,
  useDeferredDataAtom,
  useOptionalDataAtom,
} from "./atlas-data.ts";
import {
  catalogFeature,
  containerDetails,
  containerId,
  containerPin,
  featureId,
  filterKind,
  herbFeatures,
  herbName,
  herbRows,
  isContainerId,
  isFeatured,
  isHerbId,
  merchantName,
  merchantPosition,
  type ContainerFilter,
  type ContainerDetails,
} from "./catalog.ts";
import { toggled } from "../ui/FilterRow.tsx";
import { mineChestFloor, sceneContainers } from "../interiors/scene-mine.ts";
import { containerProgressKey, featureProgressKey } from "../state/progress-model.ts";
import {
  allContainersAtom,
  hiddenContainerKindsAtom,
  pickedHerbsAtom,
} from "../state/preferences.ts";

const EMPTY_LABELS: ReadonlyMap<FeatureId, string> = new Map();
const EMPTY_PINS: ReadonlyArray<Feature> = [];

export function phaseId(merchant: Merchant, position: number): FeatureId {
  return featureId(position === 0 ? merchant.id : `${merchant.id}/phase/${position}`);
}

const phasesByFile = memoize((file: MerchantsFile) => {
  const phases = new Map<
    FeatureId,
    { readonly merchant: Merchant; readonly phase: MerchantPhase; readonly index: number }
  >();
  for (const merchant of file.merchants) {
    phases.set(featureId(merchant.id), { merchant, phase: merchant, index: 0 });
    for (let index = 0; index < merchant.alternatives.length; index++) {
      const phase = merchant.alternatives[index]!;
      phases.set(phaseId(merchant, index + 1), { merchant, phase, index: index + 1 });
    }
  }
  return phases;
});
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

const featuredPins = memoize((file: ContainersFile) =>
  memoizeOptional((strings: StringsFile | undefined) => {
    const pins: Array<Feature> = [];
    for (const container of file.containers) {
      if (isFeatured(container)) pins.push(containerPin({ container, file }, strings));
    }
    return pins;
  }),
);
const notableCount = memoize((file: ContainersFile) => {
  let count = 0;
  for (const container of file.containers) if (isFeatured(container)) count++;
  return count;
});
const extraPins = memoize((file: ContainersFile) =>
  memoizeOptional((strings: StringsFile | undefined) =>
    memoize((hidden: ReadonlyArray<ContainerFilter>) => {
      const pins: Array<Feature> = [];
      const hiddenSet = hidden.length > 0 ? new Set(hidden) : undefined;
      for (const container of file.containers) {
        if (
          container.notable !== undefined ||
          container.pins !== undefined ||
          hiddenSet?.has(filterKind(container.kind)) === true
        )
          continue;
        pins.push(containerPin({ container, file }, strings));
      }
      return pins;
    }),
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

const merchantPins = memoize((file: MerchantsFile) =>
  memoizeOptional((strings: StringsFile | undefined) => {
    const pins: Array<Feature> = [];
    for (const merchant of file.merchants) {
      const pin = merchantPin(file, strings, featureId(merchant.id), merchant, merchant);
      if (pin !== undefined) pins.push(pin);
    }
    return pins;
  }),
);

const combinedPins = memoize((containers: ReadonlyArray<Feature>) =>
  memoize((merchants: ReadonlyArray<Feature>) =>
    containers.length === 0
      ? merchants
      : merchants.length === 0
        ? containers
        : containers.concat(merchants),
  ),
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

export interface CatalogHerbOptions {
  readonly hasHerbs: boolean;
  readonly canPrefetchHerbs: boolean;
  readonly herbsWanted: boolean;
}

export function useCatalog(
  region: RegionId,
  selected: FeatureId | undefined,
  strings: StringsFile | undefined,
  herbOptions: CatalogHerbOptions,
  scene = false,
) {
  const [allContainers, setAllContainers] = useAtom(allContainersAtom);
  const [hiddenKinds, setHiddenKinds] = useAtom(hiddenContainerKindsAtom);
  const [pickedHerbs, setPickedHerbs] = useAtom(pickedHerbsAtom);
  const featured = successOf(useDataAtom(featuredContainersAtom(region)));
  const wantsHerb = isHerbId(region, selected);
  const herbsImmediate = pickedHerbs.length > 0 || wantsHerb || herbOptions.herbsWanted;
  const herbsResult = useDeferredDataAtom(
    herbsImmediate,
    herbOptions.canPrefetchHerbs,
    herbsAtom(region),
  );
  const herbs = successOf(herbsResult);
  const merchants = successOf(useDataAtom(merchantsAtom(region)));
  const featuredById = containerDetails(featured);
  const wantsContainer =
    selected !== undefined && (isContainerId(region, selected) || featuredById.has(selected));
  const fullResult = useOptionalDataAtom(allContainers || wantsContainer, containersAtom(region));
  const loaded = successOf(fullResult);
  const full = scene && loaded ? sceneContainers(loaded) : loaded;
  const fullById = containerDetails(full);
  const container =
    selected === undefined ? undefined : (fullById.get(selected) ?? featuredById.get(selected));
  const needsFloorRow = wantsContainer && container === undefined && isSettledFailure(fullResult);
  const floorRows = successOf(useOptionalDataAtom(needsFloorRow, floorContainersAtom(region)));
  const row = needsFloorRow
    ? floorRows?.find(({ id }) => containerId(region, id) === selected)
    : undefined;
  const containerFloorRow =
    scene && row ? { ...row, floorId: mineChestFloor(row.id, row.floorId) } : row;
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

  const toggleKind = (kind: ContainerFilter) => setHiddenKinds((hidden) => toggled(hidden, kind));
  const toggleHerb = (item: ItemId) => setPickedHerbs((picked) => toggled(picked, item));
  const reset = () => {
    setAllContainers(false);
    setHiddenKinds([]);
    setPickedHerbs([]);
  };
  const hide = () => {
    setAllContainers(false);
    setPickedHerbs([]);
  };
  // Filter-only slice: excludes selection fields so opening a pin card keeps CatalogFilters memoized.
  const filterState = {
    allContainers,
    setAllContainers,
    hiddenKinds,
    toggleKind,
    pickedHerbs,
    toggleHerb,
    hasContainers: featured !== undefined,
    notableContainers: featured === undefined ? 0 : notableCount(featured),
    hasHerbs: herbs !== undefined ? herbs.kinds.length > 0 : herbOptions.hasHerbs,
    herbs: herbs?.kinds,
    herbsFailed: isSettledFailure(herbsResult),
    herbRows: rows,
    containers: full ?? featured,
    allContainersLoaded: full !== undefined,
    containerTotal: full?.containers.length ?? featured?.total,
    merchants,
  };

  return {
    ...filterState,
    filterState,
    selectHerb: (item: ItemId) => {
      setPickedHerbs((picked) => (picked.includes(item) ? picked : [...picked, item]));
      return rows.byKind.get(item)?.[0];
    },
    reset,
    hide,
    // Loaded or failed: what waits for the plants stops waiting either way.
    herbsSettled: AsyncResult.isSuccess(herbsResult) || isSettledFailure(herbsResult),
    progressAliases,
    pins,
    extraContainers,
    selectionPins,
    herbPins,
    herbLabels: EMPTY_LABELS,
    vendor,
    merchantPhases,
    herb,
    container,
    containerFloorRow,
    wantsContainer,
    loot,
    failed: isSettledFailure(fullResult) || isSettledFailure(lootResult),
  };
}

export type Catalog = ReturnType<typeof useCatalog>;
export type CatalogFilterState = Catalog["filterState"];
