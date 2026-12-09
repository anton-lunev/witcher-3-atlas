import { Order, Schema } from "effect";
import {
  type Feature,
  type FeatureId,
  FloorId,
  type FloorImage,
  type Interior,
  type InteriorEntrance,
  type InteriorFloor,
  InteriorId,
  InteriorIndex,
  type RegionId,
} from "../../src/data/schema.ts";
import { distanceToPolygon, pointInPolygon } from "../../src/interiors/model.ts";
import type { Cr2wChunk } from "./cr2w.ts";
import { CorruptInput } from "./errors.ts";
import type { LayerEntity } from "./layers.ts";
import { expansionOf } from "./regions.ts";
import { type StoredFields, storedFields } from "./stored-fields.ts";
import {
  type Transform,
  type Vec3,
  applyTransform,
  headingOf,
  multiply,
  rotationMatrix,
  transformOf,
} from "./transform.ts";

/** How far an entrance pin outside every volume may be from the nearest one and still be linked: the atlas's own choice, not game data. */
export const ENTRANCE_NEAREST_METRES = 15;
/** The `height` of an interior area that does not store one. */
export const DEFAULT_AREA_HEIGHT = 2;

const ENTITY_KIND_CLASS = "CR4InteriorAreaEntity";
const ENTRANCE_PIN_TYPE = "Entrance";

/** A placed interior: an entity and its `CR4InteriorAreaComponent` chunks. */
export interface InteriorSource {
  readonly entity: LayerEntity;
  /** Its `CR4InteriorAreaComponent` chunks: its own, or its template's. */
  readonly areas: ReadonlyArray<Cr2wChunk>;
  readonly fromTemplate: boolean;
  /** `contentHash` of the layer's bytes. */
  readonly layerHash: string;
}

export interface InteriorBuildInput {
  readonly region: RegionId;
  readonly metresPerPixel: number;
  readonly sources: ReadonlyArray<InteriorSource>;
  /** The region's features; only pin type Entrance is used. */
  readonly entrances: ReadonlyArray<Feature>;
  readonly imageOf: (textureName: string) => FloorImage | undefined;
}

export interface InteriorBuildResult {
  readonly index: InteriorIndex;
  readonly duplicates: ReadonlyArray<{
    readonly guid: string;
    readonly ids: ReadonlyArray<InteriorId>;
  }>;
  readonly unmapped: ReadonlyArray<{
    readonly floor: FloorId;
    readonly name: string;
    readonly reason: "missing-texture" | "no-texture-name";
  }>;
  readonly unlinkedEntrances: ReadonlyArray<FeatureId>;
}

type FloorJson = typeof InteriorFloor.Encoded;
type EntranceJson = typeof InteriorEntrance.Encoded;
type InteriorJson = typeof Interior.Encoded;

/** One area of a source, read: everything a floor needs but its ID and picture. */
interface AreaDraft {
  readonly chunk: number;
  readonly guid: string;
  readonly name: string;
  readonly centre: { readonly x: number; readonly y: number };
  readonly yaw: number;
  readonly footprint: ReadonlyArray<{ readonly x: number; readonly y: number }>;
  readonly minZ: number;
  readonly maxZ: number;
}

const isEntityKind = ({ entity }: InteriorSource): boolean =>
  entity.className === ENTITY_KIND_CLASS;

const entityFields = ({ entity }: InteriorSource): StoredFields =>
  storedFields(entity.layer, `chunk ${entity.chunk}`, entity.properties);

/** The file an area of `source` is stored in: the layer, or the template for an area from a template. */
function areaFile(source: InteriorSource): string {
  const { entity } = source;
  if (!source.fromTemplate) {
    return entity.layer;
  }
  if (entity.template === undefined) {
    throw new CorruptInput({
      file: entity.layer,
      offset: 0,
      reason: `chunk ${entity.chunk}: its areas come from a template, but it names none`,
    });
  }
  return entity.template;
}

const areaFields = (source: InteriorSource, area: Cr2wChunk): StoredFields =>
  storedFields(areaFile(source), `chunk ${area.index}`, area.properties);

/** The game's picture name of an area: the entity's `texture` for the entity kind, the area's own for the component kind; "" when not stored. */
const pictureName = (source: InteriorSource, area: Cr2wChunk): string =>
  (isEntityKind(source) ? entityFields(source) : areaFields(source, area)).string("texture") ?? "";

/** X, Y and Z of each record of `field`, a component that is not stored counting as 0. */
const pointsOf = (fields: StoredFields, field: string): ReadonlyArray<Vec3> =>
  fields.records(field).map((point) => ({
    x: point.number("X") ?? 0,
    y: point.number("Y") ?? 0,
    z: point.number("Z") ?? 0,
  }));

/** The footprint and height range of an area: stored for an inline area, computed from the local outline for an area from a template. */
function volumeOf(
  source: InteriorSource,
  area: Cr2wChunk,
  areaTransform: Transform,
): Pick<AreaDraft, "footprint" | "minZ" | "maxZ"> {
  const { entity } = source;
  const fields = areaFields(source, area);
  const file = areaFile(source);
  const corrupt = (reason: string): CorruptInput =>
    new CorruptInput({ file, offset: 0, reason: `chunk ${area.index}: ${reason}` });
  if (source.fromTemplate) {
    const local = pointsOf(fields, "localPoints");
    if (local.length < 3) {
      throw corrupt(`localPoints has ${local.length} points, fewer than three`);
    }
    const world = local.map((point) =>
      applyTransform(entity.transform, applyTransform(areaTransform, point)),
    );
    const heights = world.map((point) => point.z);
    const height = fields.number("height") ?? DEFAULT_AREA_HEIGHT;
    return {
      footprint: world.map(({ x, y }) => ({ x, y })),
      minZ: Math.min(...heights),
      maxZ: Math.max(...heights) + height * areaTransform.scale.z * entity.transform.scale.z,
    };
  }
  const outline = pointsOf(fields, "worldPoints");
  if (outline.length < 3) {
    throw corrupt(`worldPoints has ${outline.length} points, fewer than three`);
  }
  const box = fields.struct("boundingBox");
  if (box === undefined) {
    throw corrupt("boundingBox is missing");
  }
  return {
    footprint: outline.map(({ x, y }) => ({ x, y })),
    minZ: box.required("Min", box.vector).z,
    maxZ: box.required("Max", box.vector).z,
  };
}

function areaDraft(source: InteriorSource, area: Cr2wChunk): AreaDraft {
  const { entity } = source;
  const areaTransform = transformOf(area.properties["transform"], areaFile(source));
  const place = isEntityKind(source)
    ? { centre: entity.transform.position, yaw: 0 }
    : {
        centre: applyTransform(entity.transform, areaTransform.position),
        yaw: headingOf(
          multiply(
            rotationMatrix(entity.transform.rotation),
            rotationMatrix(areaTransform.rotation),
          ),
        ),
      };
  return {
    chunk: area.index,
    guid: areaFields(source, area).string("guid") ?? "",
    name: pictureName(source, area),
    centre: { x: place.centre.x, y: place.centre.y },
    yaw: place.yaw,
    ...volumeOf(source, area, areaTransform),
  };
}

/** Each item with its `key`, followed by `~1`, `~2` and so on, in the given order, for a key that occurs more than once. */
function numbered<A>(
  items: ReadonlyArray<A>,
  key: (item: A) => string,
): ReadonlyArray<readonly [A, string]> {
  const total = new Map<string, number>();
  for (const item of items) {
    total.set(key(item), (total.get(key(item)) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  return items.map((item) => {
    const plain = key(item);
    if (total.get(plain) === 1) {
      return [item, plain];
    }
    const number = (seen.get(plain) ?? 0) + 1;
    seen.set(plain, number);
    return [item, `${plain}~${number}`];
  });
}

const bySourcePlace: Order.Order<InteriorSource> = Order.combineAll([
  Order.mapInput(Order.String, (source: InteriorSource) => source.entity.layer),
  Order.mapInput(Order.Number, (source: InteriorSource) => source.entity.chunk),
]);

const byHeight: Order.Order<AreaDraft> = Order.combineAll([
  Order.mapInput(Order.Number, (area: AreaDraft) => area.minZ),
  Order.mapInput(Order.Number, (area: AreaDraft) => area.maxZ),
  Order.mapInput(Order.Number, (area: AreaDraft) => area.chunk),
]);

const byFeatureThenFloor = Order.Struct({ featureId: Order.String, floorId: Order.String });

/** The distinct non-empty picture names of all areas, sorted by code unit. */
export function textureNames(sources: ReadonlyArray<InteriorSource>): ReadonlyArray<string> {
  const names = new Set(
    sources.flatMap((source) => source.areas.map((area) => pictureName(source, area))),
  );
  names.delete("");
  return [...names].toSorted(Order.String);
}

interface PlacedFloor {
  readonly interior: number;
  readonly floor: FloorJson;
}

/** A floor measured against an entrance pin. */
interface Measured {
  readonly placed: PlacedFloor;
  /** Inside the footprint and the height range. */
  readonly inside: boolean;
  readonly distance: number;
}

const byDistanceThenFloor: Order.Order<Measured> = Order.combine(
  Order.mapInput(Order.Number, (entry: Measured) => entry.distance),
  Order.mapInput(Order.String, (entry: Measured) => entry.placed.floor.id),
);

/**
 * The links of one entrance pin: an `inside` link to every floor whose
 * footprint and height range contain it; failing that, a `nearest` link to the
 * nearest floor within `ENTRANCE_NEAREST_METRES`; failing that, none.
 */
function linksOf(
  pin: Feature,
  floors: ReadonlyArray<PlacedFloor>,
): ReadonlyArray<PlacedFloor & { readonly entrance: EntranceJson }> {
  const { position } = pin;
  const measured = floors.map((placed): Measured => {
    const { footprint, minZ, maxZ } = placed.floor;
    const inside = pointInPolygon(footprint, position);
    const dz = Math.max(minZ - position.z, position.z - maxZ, 0);
    const distance = Math.hypot(inside ? 0 : distanceToPolygon(footprint, position), dz);
    return { placed, inside: inside && dz === 0, distance };
  });
  const link = (placed: PlacedFloor, kind: EntranceJson["link"], distance: number) => ({
    ...placed,
    entrance: {
      featureId: pin.id,
      floorId: placed.floor.id,
      position,
      link: kind,
      distance: Math.round(distance * 1000) / 1000,
    },
  });
  const inside = measured.filter((entry) => entry.inside);
  if (inside.length > 0) {
    return inside.map((entry) => link(entry.placed, "inside", 0));
  }
  const nearest = measured.toSorted(byDistanceThenFloor).at(0);
  return nearest !== undefined && nearest.distance <= ENTRANCE_NEAREST_METRES
    ? [link(nearest.placed, "nearest", nearest.distance)]
    : [];
}

/**
 * The interior index of a region from its placed interiors and its entrance
 * pins: the rules of Plan 04, Task 3. Throws `CorruptInput` for an area whose
 * outline or height cannot be read.
 */
export function buildInteriorIndex(input: InteriorBuildInput): InteriorBuildResult {
  const sources = numbered(input.sources.toSorted(bySourcePlace), ({ entity }) => entity.guid);
  const unmapped: Array<InteriorBuildResult["unmapped"][number]> = [];

  const interiors = sources.map(([source, id]): InteriorJson => {
    const { entity } = source;
    const areas = source.areas.map((area) => areaDraft(source, area)).toSorted(byHeight);
    const floors = numbered(areas, (area) => area.guid).map(([area, areaId]): FloorJson => {
      const floorId = `${id}.${areaId}`;
      const image = area.name === "" ? undefined : input.imageOf(area.name);
      if (image === undefined) {
        unmapped.push({
          floor: Schema.decodeSync(FloorId)(floorId),
          name: area.name,
          reason: area.name === "" ? "no-texture-name" : "missing-texture",
        });
      }
      return {
        id: floorId,
        name: area.name,
        ...(image === undefined ? {} : { image }),
        centre: area.centre,
        yaw: area.yaw,
        metresPerPixel: input.metresPerPixel,
        footprint: area.footprint,
        minZ: area.minZ,
        maxZ: area.maxZ,
      };
    });
    return {
      id,
      kind: isEntityKind(source) ? "entity" : "component",
      tags: entity.tags,
      position: entity.transform.position,
      expansion: expansionOf(entity.layer),
      floors,
      entrances: [],
      source: {
        bundle: entity.bundle,
        depotPath: entity.layer,
        recordIndex: entity.chunk,
        contentHash: source.layerHash,
      },
      evidence: {
        placement: isEntityKind(source) ? "entity-position" : "component-position",
        footprint: source.fromTemplate ? "computed" : "stored",
        entrances: "position",
      },
    };
  });

  const floors = interiors.flatMap((interior, at) =>
    interior.floors.map((floor): PlacedFloor => ({ interior: at, floor })),
  );
  const entrances = interiors.map((): Array<EntranceJson> => []);
  const unlinkedEntrances: Array<FeatureId> = [];
  for (const pin of input.entrances) {
    if (pin.pinType !== ENTRANCE_PIN_TYPE) {
      continue;
    }
    const links = linksOf(pin, floors);
    if (links.length === 0) {
      unlinkedEntrances.push(pin.id);
    }
    for (const { interior, entrance } of links) {
      entrances[interior]?.push(entrance);
    }
  }

  const index = Schema.decodeSync(InteriorIndex)({
    region: input.region,
    interiors: interiors
      .map((interior, at) => ({
        ...interior,
        entrances: (entrances[at] ?? []).toSorted(byFeatureThenFloor),
      }))
      .toSorted(Order.mapInput(Order.String, (interior: InteriorJson) => interior.id)),
  });

  const groups = new Map<string, Array<string>>();
  for (const [{ entity }, id] of sources) {
    if (id !== entity.guid) {
      groups.set(entity.guid, [...(groups.get(entity.guid) ?? []), id]);
    }
  }

  return {
    index,
    duplicates: [...groups]
      .toSorted(Order.mapInput(Order.String, ([guid]: readonly [string, unknown]) => guid))
      .map(([guid, members]) => ({
        guid,
        ids: members.map((member) => Schema.decodeSync(InteriorId)(member)),
      })),
    unmapped: unmapped.toSorted(Order.mapInput(Order.String, (entry) => entry.floor)),
    unlinkedEntrances: unlinkedEntrances.toSorted(Order.String),
  };
}
