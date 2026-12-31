import i18next, { type TFunction } from "i18next";
import { itemName, pinTypeLookup, plainGameText, textOf } from "./names.ts";
import type {
  Container,
  ContainerKind,
  ContainersFile,
  Expansion,
  Feature,
  FeatureId,
  FloorId,
  HerbKind,
  HerbsFile,
  ItemId,
  Merchant,
  MerchantLocation,
  MerchantsFile,
  RegionId,
  StringId,
  StringsFile,
  WorldPosition,
} from "./schema.ts";

export const containerFilters = ["chest", "barrel", "sack", "crate", "corpse", "other"] as const;
export type ContainerFilter = (typeof containerFilters)[number];
export const filterKind = (kind: ContainerKind): ContainerFilter =>
  kind === "beehive" || kind === "hollow-tree" ? "other" : kind;

const CONTAINER_NAMES = {
  chest: "catalog.kind.chest",
  barrel: "catalog.kind.barrel",
  sack: "catalog.kind.sack",
  crate: "catalog.kind.crate",
  corpse: "catalog.kind.corpse",
  other: "catalog.kind.other",
  "hollow-tree": "pin.hollowTree",
  beehive: "catalog.kind.beehive",
} as const satisfies Record<ContainerKind, string>;

export const containerName = (kind: ContainerKind, t: TFunction = i18next.t): string =>
  t(CONTAINER_NAMES[kind]);

// The game's name for a container's template where it has one, else the atlas's word for its kind.
// The extractor leaves out a name that names another kind (docs/data-sources.md, Container loot, Name).
export function containerTitle(
  kind: ContainerKind,
  nameStringId: StringId | undefined,
  strings: StringsFile | undefined,
  t: TFunction = i18next.t,
): string {
  const name = textOf(strings, nameStringId);
  return name === undefined ? containerName(kind, t) : plainGameText(name);
}

// The game's Container pin: the notable containers no other pin owns are drawn with it, and the
// Notable containers row is its pin type override.
export const CONTAINER_PIN = "Container";

export const containerSymbol = (kind: ContainerKind): string => {
  if (kind === "hollow-tree") return "HollowTree";
  if (kind === "beehive") return "Beehive";
  if (kind === "corpse") return "Corpse";
  return CONTAINER_PIN;
};

// FeatureId is a plain branded string; avoid running Effect Schema decoding in pin-building loops.
export const featureId = (id: string): FeatureId => id as FeatureId;
const herbIdPrefix = (region: RegionId) => `${region}/W3Herb/`;
export const isHerbId = (region: RegionId, id: string | undefined): boolean =>
  id?.startsWith(herbIdPrefix(region)) === true;
export const herbId = (file: HerbsFile, item: ItemId, x: number, y: number, z: number) =>
  featureId(`${herbIdPrefix(file.region)}${item}/${x}/${y}/${z}`);
const containerIdPrefix = (region: RegionId) => `${region}/Container/`;
export const isContainerId = (region: RegionId, id: string | undefined): boolean =>
  id?.startsWith(containerIdPrefix(region)) === true;

export const containerId = (region: RegionId, raw: Container["id"]): FeatureId =>
  featureId(containerIdPrefix(region) + raw.slice(region.length + 1));

export const herbName = (kind: HerbKind, strings: StringsFile | undefined): string =>
  itemName(strings, kind);

const merchantPinType = pinTypeLookup<MerchantsFile["pinTypes"][number]>();

export function merchantKindName(
  pinType: string,
  file: MerchantsFile | undefined,
  strings: StringsFile | undefined,
): string {
  const row = merchantPinType(file?.pinTypes, pinType);
  return plainGameText(
    textOf(strings, row?.nameStringId) ?? pinType.replace(/([a-z])([A-Z])/gu, "$1 $2"),
  );
}

export const merchantName = (
  merchant: Merchant,
  file: MerchantsFile,
  strings: StringsFile | undefined,
): string =>
  plainGameText(
    textOf(strings, merchant.nameStringId) ?? merchantKindName(merchant.pinType, file, strings),
  );

export function merchantPosition(location: MerchantLocation): WorldPosition | undefined {
  switch (location._tag) {
    case "ActionPoint":
    case "Cached":
      return location.position;
    case "EncounterArea":
      return location.centre;
    case "Unresolved":
      return undefined;
  }
}

const EMPTY_SOURCE: Feature["source"] = {
  bundle: "",
  depotPath: "",
  recordIndex: 0,
  contentHash: "",
};

// The map layer shares geometry and selection between extracted features and catalogue pins.
export function catalogFeature(
  id: FeatureId,
  pinType: string,
  label: string,
  position: WorldPosition,
  floorId?: FloorId,
  expansion: Expansion = "base",
): Feature {
  if (floorId === undefined) {
    return {
      id,
      kind: "catalog",
      pinType,
      position,
      sourceTag: label,
      expansion,
      source: EMPTY_SOURCE,
    };
  }
  return {
    id,
    kind: "catalog",
    pinType,
    position,
    sourceTag: label,
    expansion,
    source: EMPTY_SOURCE,
    floorId,
  };
}

export interface ContainerDetails {
  readonly container: Container;
  readonly file: ContainersFile;
}

export const containerDetailsTitle = (
  { container, file }: ContainerDetails,
  strings: StringsFile | undefined,
): string =>
  containerTitle(container.kind, file.templates[container.template]?.nameStringId, strings);

export function containerPin(details: ContainerDetails, strings: StringsFile | undefined): Feature {
  const { container, file } = details;
  const floor = container.floor === undefined ? undefined : file.floors[container.floor]?.floor;
  return catalogFeature(
    containerId(file.region, container.id),
    containerSymbol(container.kind),
    containerDetailsTitle(details, strings),
    container.position,
    floor,
    container.expansion,
  );
}

const containersByFile = new WeakMap<ContainersFile, ReadonlyMap<FeatureId, ContainerDetails>>();
const emptyContainers: ReadonlyMap<FeatureId, ContainerDetails> = new Map();

// A notable container that no pin of the features file stands for: the map draws its own pin.
export const isFeatured = (container: Container): boolean =>
  container.notable !== undefined && container.pins === undefined;

export function containerDetails(
  file: ContainersFile | undefined,
): ReadonlyMap<FeatureId, ContainerDetails> {
  if (file === undefined) return emptyContainers;
  const existing = containersByFile.get(file);
  if (existing !== undefined) return existing;
  const result = new Map<FeatureId, ContainerDetails>();
  const prefix = containerIdPrefix(file.region);
  const cut = file.region.length + 1;
  for (const container of file.containers) {
    const details = { file, container };
    result.set(featureId(prefix + container.id.slice(cut)), details);
    if (container.pins !== undefined) {
      for (const pin of container.pins) result.set(pin, details);
    }
  }
  containersByFile.set(file, result);
  return result;
}

export interface HerbPoint {
  readonly kind: HerbKind;
  readonly position: WorldPosition;
  readonly id: FeatureId;
  readonly floorId: FloorId | undefined;
}

export interface HerbRows {
  readonly byKind: ReadonlyMap<ItemId, ReadonlyArray<HerbPoint>>;
  readonly byId: ReadonlyMap<FeatureId, HerbPoint>;
  readonly byFloor: ReadonlyMap<FloorId, ReadonlyArray<HerbPoint>>;
}

const rowsByFile = new WeakMap<HerbsFile, HerbRows>();
const emptyHerbs: HerbRows = { byKind: new Map(), byId: new Map(), byFloor: new Map() };

export function herbRows(file: HerbsFile | undefined): HerbRows {
  if (file === undefined) return emptyHerbs;
  const existing = rowsByFile.get(file);
  if (existing !== undefined) return existing;
  const byKind = new Map<ItemId, Array<HerbPoint>>();
  const byId = new Map<FeatureId, HerbPoint>();
  const byFloor = new Map<FloorId, Array<HerbPoint>>();
  const inside = file.inside.length > 0 ? new Map(file.inside) : undefined;
  const { x, y, z } = file.points;
  const prefix = herbIdPrefix(file.region);
  let row = 0;
  for (const kind of file.kinds) {
    const points: Array<HerbPoint> = [];
    const kindPrefix = `${prefix}${kind.item}/`;
    const end = row + kind.count;
    for (; row < end; row += 1) {
      const east = x[row];
      const north = y[row];
      const height = z[row];
      if (east === undefined || north === undefined || height === undefined) continue;
      const floorIndex = inside?.get(row);
      const floorId = floorIndex === undefined ? undefined : file.floors[floorIndex]?.floor;
      const id = featureId(`${kindPrefix}${east}/${north}/${height}`);
      const point = { kind, position: { x: east, y: north, z: height }, id, floorId };
      points.push(point);
      byId.set(id, point);
      if (floorId !== undefined) {
        const floor = byFloor.get(floorId);
        if (floor === undefined) byFloor.set(floorId, [point]);
        else floor.push(point);
      }
    }
    byKind.set(kind.item, points);
  }
  const rows = { byKind, byId, byFloor };
  rowsByFile.set(file, rows);
  return rows;
}

const pinsByPick = new WeakMap<
  ReadonlyArray<ItemId>,
  {
    readonly rows: HerbRows;
    readonly strings: StringsFile | undefined;
    readonly pins: ReadonlyArray<Feature>;
  }
>();

export function herbFeatures(
  rows: HerbRows,
  picks: ReadonlyArray<ItemId>,
  strings: StringsFile | undefined,
): ReadonlyArray<Feature> {
  const cached = pinsByPick.get(picks);
  if (cached?.rows === rows && cached.strings === strings) return cached.pins;
  const pins: Array<Feature> = [];
  for (const kind of picks) {
    const points = rows.byKind.get(kind);
    if (points === undefined) continue;
    for (const point of points) {
      pins.push(
        catalogFeature(
          point.id,
          "Herb",
          herbName(point.kind, strings),
          point.position,
          point.floorId,
        ),
      );
    }
  }
  pinsByPick.set(picks, { rows, strings, pins });
  return pins;
}
