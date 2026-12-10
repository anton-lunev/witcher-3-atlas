import { useState } from "react";
import type {
  Feature,
  FeatureId,
  FloorId,
  ItemId,
  Merchant,
  MerchantPhase,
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
  containerName,
  containerPin,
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
  type ContainerFilter,
} from "./catalog.ts";
import { textOf } from "./names.ts";
import type { SearchEntry } from "../search/index.ts";
import { toggled } from "../ui/FilterRow.tsx";
import { containerProgressKey, featureProgressKey } from "../state/progress-model.ts";

const EMPTY_LABELS: ReadonlyMap<FeatureId, string> = new Map();

const phasesOf = (merchant: Merchant): ReadonlyArray<MerchantPhase> => [
  merchant,
  ...merchant.alternatives,
];

export function phaseId(merchant: Merchant, position: number): FeatureId {
  return featureId(position === 0 ? merchant.id : `${merchant.id}/phase/${position}`);
}

export function useCatalog(
  region: RegionId,
  selected: FeatureId | undefined,
  strings: StringsFile | undefined,
  floorOpen: boolean,
  countContainers = false,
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
  const fullResult = useOptionalDataAtom(
    allContainers || wantsContainer || countContainers,
    containersAtom(region),
  );
  const full = successOf(fullResult);
  const fullById = containerDetails(full);
  const container =
    selected === undefined ? undefined : (fullById.get(selected) ?? featuredById.get(selected));
  const rows = herbRows(herbs);
  const herb = selected === undefined ? undefined : rows.byId.get(selected);
  const merchantPhases = new Map(
    merchants?.merchants.flatMap((merchant) =>
      phasesOf(merchant).map(
        (phase, index) => [phaseId(merchant, index), { merchant, phase, index }] as const,
      ),
    ),
  );
  const vendor = selected === undefined ? undefined : merchantPhases.get(selected);
  const progressAliases = new Map<FeatureId, string>();
  for (const [id, { container }] of full === undefined ? featuredById : fullById) {
    progressAliases.set(id, containerProgressKey(container.id));
  }
  for (const [id, { merchant }] of merchantPhases) {
    progressAliases.set(id, featureProgressKey(merchant.id));
  }
  const lootResult = useOptionalDataAtom(allContainers || wantsContainer, lootAtom);
  const loot = successOf(lootResult);
  const containerPins =
    featured?.containers.flatMap((container) =>
      container.notable === undefined || container.pins !== undefined
        ? []
        : [containerPin({ container, file: featured })],
    ) ?? [];
  const extraContainers =
    !allContainers || full === undefined
      ? []
      : full.containers.flatMap((container) =>
          container.notable !== undefined ||
          container.pins !== undefined ||
          hiddenKinds.includes(filterKind(container.kind))
            ? []
            : [containerPin({ container, file: full })],
        );
  const merchantPin = (
    id: FeatureId,
    merchant: Merchant,
    phase: MerchantPhase,
  ): Feature | undefined => {
    if (merchants === undefined) return undefined;
    const at = merchantPosition(phase.location);
    const name = merchantName(merchant, merchants, strings);
    return at === undefined
      ? undefined
      : catalogFeature(id, merchant.pinType, name, at, phase.interior?.floorId, merchant.expansion);
  };
  const merchantPins =
    merchants?.merchants.flatMap(
      (merchant) => merchantPin(phaseId(merchant, 0), merchant, merchant) ?? [],
    ) ?? [];
  const pins = containerPins.concat(merchantPins);
  const herbPins = herbFeatures(rows, pickedHerbs, strings);
  let selectionPin: Feature | undefined;
  if (vendor !== undefined && vendor.index > 0 && selected !== undefined) {
    selectionPin = merchantPin(selected, vendor.merchant, vendor.phase);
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
    selectionPin = containerPin(container);
  }
  const selectionPins = selectionPin === undefined ? [] : [selectionPin];
  const searchContainers =
    featured?.containers.flatMap((container) => {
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
              id: container.pins?.[0] ?? containerId(region, container.id),
              text: aliases.join(" · "),
              kind: "feature" as const,
            },
          ];
    }) ?? [];
  const searchMerchants =
    merchants?.merchants.map((merchant): SearchEntry => ({
      id: merchant.id,
      text: merchantName(merchant, merchants, strings),
      aliases: merchant.pinTypes
        .map((kind) => merchantKindName(kind, merchants, strings))
        .join(" "),
      kind: "feature",
    })) ?? [];
  const searchHerbs =
    herbs?.kinds.map((kind): SearchEntry => ({
      id: `herb:${kind.item}`,
      text: herbName(kind, strings),
      kind: "herb",
    })) ?? [];

  const floorRows = full === undefined ? (floorContainers ?? []) : floorContainerRows(full);
  function foundOn(floors: ReadonlyArray<FloorId>): ReadonlyArray<Feature> {
    const chosen = new Set(floors);
    const containers = floorRows.flatMap((row) =>
      chosen.has(row.floorId)
        ? [
            catalogFeature(
              row.pins?.[0] ?? containerId(region, row.id),
              containerSymbol(row.kind),
              containerName(row.kind),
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
    const vendors: Array<Feature> = [];
    const listed = new Set<string>();
    for (const [id, { merchant, phase }] of merchantPhases) {
      const floor = phase.interior?.floorId;
      if (merchants === undefined || floor === undefined || !chosen.has(floor)) continue;
      const at = merchantPosition(phase.location);
      const key = `${merchant.id}/${floor}`;
      if (at === undefined || listed.has(key)) continue;
      listed.add(key);
      vendors.push(
        catalogFeature(
          id,
          merchant.pinType,
          merchantName(merchant, merchants, strings),
          at,
          floor,
          merchant.expansion,
        ),
      );
    }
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
    herbs: herbs?.kinds,
    herbRows: rows,
    containers: full ?? featured,
    allContainersLoaded: full !== undefined,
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
