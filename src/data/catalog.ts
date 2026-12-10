import { Schema } from "effect";
import i18next from "i18next";
import { plainGameText, textOf } from "./names.ts";
import {
  FeatureId,
  type Container,
  type ContainerKind,
  type ContainersFile,
  type Expansion,
  type Feature,
  type FloorId,
  type HerbKind,
  type HerbsFile,
  type ItemId,
  type Merchant,
  type MerchantLocation,
  type MerchantPhase,
  type MerchantsFile,
  type RegionId,
  type StringId,
  type StringsFile,
  type WorldPosition,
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

export const containerName = (kind: ContainerKind): string => i18next.t(CONTAINER_NAMES[kind]);

// The game's name for a container's template where it has one, else the atlas's word for its kind.
// Hollow trees and beehives keep their legend names.
export function containerTitle(
  kind: ContainerKind,
  nameStringId: StringId | undefined,
  strings: StringsFile | undefined,
): string {
  const name =
    kind === "hollow-tree" || kind === "beehive" ? undefined : textOf(strings, nameStringId);
  return name === undefined ? containerName(kind) : plainGameText(name);
}

// The game's Container pin: the notable containers no other pin owns are drawn with it, and the
// Notable containers row is its pin type override.
export const CONTAINER_PIN = "Container";

export const containerSymbol = (kind: ContainerKind): string => {
  if (kind === "hollow-tree") return "HollowTree";
  if (kind === "beehive") return "Beehive";
  return CONTAINER_PIN;
};

export const featureId = Schema.decodeSync(FeatureId);
const containerIdPrefix = (region: RegionId) => `${region}/Container/`;
export const isContainerId = (region: RegionId, id: string | undefined): boolean =>
  id?.startsWith(containerIdPrefix(region)) === true;

export const containerId = (region: RegionId, raw: Container["id"]): FeatureId =>
  featureId(containerIdPrefix(region) + raw.slice(region.length + 1));

const itemName = (
  strings: StringsFile | undefined,
  item: ItemId,
  nameStringId: StringId | undefined,
): string => plainGameText(textOf(strings, nameStringId) ?? item);

export const herbName = (kind: HerbKind, strings: StringsFile | undefined): string =>
  itemName(strings, kind.item, kind.nameStringId);

export function merchantKindName(
  pinType: string,
  file: MerchantsFile | undefined,
  strings: StringsFile | undefined,
): string {
  const row = file?.pinTypes.find((kind) => kind.pinType === pinType);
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

// One row per merchant, at its first phase on the floors: a plan of several floors would otherwise
// list a merchant once for each story position on it.
export function merchantsOnFloors(
  phases: ReadonlyMap<FeatureId, { readonly merchant: Merchant; readonly phase: MerchantPhase }>,
  floors: ReadonlySet<FloorId>,
): ReadonlyArray<{
  readonly id: FeatureId;
  readonly merchant: Merchant;
  readonly at: WorldPosition;
  readonly floor: FloorId;
}> {
  const listed = new Set<Merchant["id"]>();
  return [...phases].flatMap(([id, { merchant, phase }]) => {
    const floor = phase.interior?.floorId;
    const at = merchantPosition(phase.location);
    if (floor === undefined || at === undefined || !floors.has(floor) || listed.has(merchant.id)) {
      return [];
    }
    listed.add(merchant.id);
    return [{ id, merchant, at, floor }];
  });
}

// The map layer shares geometry and selection between extracted features and catalogue pins.
export function catalogFeature(
  id: FeatureId,
  pinType: string,
  label: string,
  position: WorldPosition,
  floorId?: FloorId,
  expansion: Expansion = "base",
): Feature {
  return {
    id,
    kind: "catalog",
    pinType,
    position,
    sourceTag: label,
    expansion,
    source: { bundle: "", depotPath: "", recordIndex: 0, contentHash: "" },
    ...(floorId === undefined ? {} : { floorId }),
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

export function containerDetails(
  file: ContainersFile | undefined,
): ReadonlyMap<FeatureId, ContainerDetails> {
  if (file === undefined) return emptyContainers;
  const existing = containersByFile.get(file);
  if (existing !== undefined) return existing;
  const result = new Map<FeatureId, ContainerDetails>();
  for (const container of file.containers) {
    const details = { file, container };
    result.set(containerId(file.region, container.id), details);
    for (const pin of container.pins ?? []) result.set(pin, details);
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
  const inside = new Map(file.inside);
  let row = 0;
  for (const kind of file.kinds) {
    const points: Array<HerbPoint> = [];
    const end = row + kind.count;
    for (; row < end; row += 1) {
      const { x, y, z } = file.points;
      const east = x[row];
      const north = y[row];
      const height = z[row];
      if (east === undefined || north === undefined || height === undefined) continue;
      const floorIndex = inside.get(row);
      const floorId = floorIndex === undefined ? undefined : file.floors[floorIndex]?.floor;
      const id = featureId(`${file.region}/W3Herb/${kind.item}/${east}/${north}/${height}`);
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
  const points = picks.flatMap((kind) => rows.byKind.get(kind) ?? []);
  const pins = points.map((point) =>
    catalogFeature(point.id, "Herb", herbName(point.kind, strings), point.position, point.floorId),
  );
  pinsByPick.set(picks, { rows, strings, pins });
  return pins;
}
