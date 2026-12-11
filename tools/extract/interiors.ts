import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";
import { Order, Schema } from "effect";
import sharp from "sharp";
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
  type PlanLevelImage,
  type RegionId,
  type WorldPosition,
} from "../../src/data/schema.ts";
import {
  ENTRANCE_NEAREST_METRES,
  type MappedFloor,
  type PlanePoint,
  distanceToPolygon,
  isMapped,
  pointInPolygon,
} from "../../src/interiors/model.ts";
import { isBuilding, plansOf } from "../../src/interiors/plans.ts";
import { encodesInFlight, forEachLimited } from "../concurrency.ts";
import { contentHash, publishHashedDir, writeHashed } from "../hash.ts";
import { type Cr2wChunk, parseResource } from "./cr2w.ts";
import { CorruptInput } from "./errors.ts";
import type { Game } from "./game.ts";
import { byKey, stableJson } from "./json.ts";
import type { LayerEntity, LayerVisitor } from "./layers.ts";
import { type MapSettings, readMapSettings } from "./map-settings.ts";
import {
  type FitVerdict,
  type PictureFix,
  type PictureInstance,
  type RoofSampler,
  fitPicture,
} from "./picture-fit.ts";
import { type RegionSource, expansionOf } from "./regions.ts";
import { type RoomPlacement, placeRoom } from "./room-fit.ts";
import {
  type Picture,
  type PlacedPicture,
  alphaOf,
  bakeLevel,
  levelsByPicture,
  locateOnPicture,
  standsIn,
} from "./plan-levels.ts";
import type { ExtractContext } from "./run.ts";
import { type StoredFields, chunkFields, storedFields } from "./stored-fields.ts";
import type { TextureCache, TextureEntry } from "./textures.ts";
import {
  type Transform,
  applyTransform,
  headingOf,
  multiply,
  rotationMatrix,
  transformOf,
} from "./transform.ts";

export { ENTRANCE_NEAREST_METRES };
/** The `height` of an interior area that does not store one. */
export const DEFAULT_AREA_HEIGHT = 2;

const ENTITY_KIND_CLASS = "CR4InteriorAreaEntity";
const AREA_CLASS = "CR4InteriorAreaComponent";
const ENTRANCE_PIN_TYPE = "Entrance";
/** Pin types that are outdoors by the game's design, whatever floor box holds them. */
const FAST_TRAVEL: ReadonlySet<string> = new Set(["RoadSign", "Harbor"]);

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
  /** Floor IDs to leave out, as `variantTwins` finds them; an interior left without floors goes too. */
  readonly skipFloors?: ReadonlySet<string>;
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
  readonly centre: PlanePoint;
  readonly yaw: number;
  readonly footprint: ReadonlyArray<PlanePoint>;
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

/** The game's picture name of an area whose fields are `fields`: the entity's `texture` for the entity kind, the area's own for the component kind; "" when not stored. */
const pictureName = (source: InteriorSource, fields: StoredFields): string =>
  (isEntityKind(source) ? entityFields(source) : fields).string("texture") ?? "";

/** The footprint and height range of an area: stored for an inline area, computed from the local outline for an area from a template. */
function volumeOf(
  source: InteriorSource,
  fields: StoredFields,
  file: string,
  chunk: number,
  areaTransform: Transform,
): Pick<AreaDraft, "footprint" | "minZ" | "maxZ"> {
  const { entity } = source;
  const corrupt = (reason: string): CorruptInput =>
    new CorruptInput({ file, offset: 0, reason: `chunk ${chunk}: ${reason}` });
  if (source.fromTemplate) {
    const local = fields.vectors("localPoints");
    if (local.length < 3) {
      throw corrupt(`localPoints has ${local.length} points, fewer than three`);
    }
    const world = local.map((point) =>
      applyTransform(entity.transform, applyTransform(areaTransform, point)),
    );
    const heights = world.map((point) => point.z);
    const height = fields.finite("height") ?? DEFAULT_AREA_HEIGHT;
    return {
      footprint: world.map(({ x, y }) => ({ x, y })),
      minZ: Math.min(...heights),
      maxZ: Math.max(...heights) + height * areaTransform.scale.z * entity.transform.scale.z,
    };
  }
  const outline = fields.vectors("worldPoints");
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
  const file = areaFile(source);
  const fields = chunkFields({ file }, area);
  const areaTransform = transformOf(area.properties["transform"], file);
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
    guid: fields.string("guid") ?? "",
    name: pictureName(source, fields),
    centre: { x: place.centre.x, y: place.centre.y },
    yaw: place.yaw,
    ...volumeOf(source, fields, file, area.index, areaTransform),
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
    // The area's file is asked for per area, so a source without areas is never refused, as in `buildInteriorIndex`.
    sources.flatMap((source) =>
      source.areas.map((area) =>
        pictureName(source, chunkFields({ file: areaFile(source) }, area)),
      ),
    ),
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
  const placed = input.sources.filter(({ entity }) => entity.transform.positionStored);
  const sources = numbered(placed.toSorted(bySourcePlace), ({ entity }) => entity.guid);
  const unmapped: Array<InteriorBuildResult["unmapped"][number]> = [];

  const skip = input.skipFloors ?? new Set<string>();
  const interiors = sources.flatMap(([source, id]): ReadonlyArray<InteriorJson> => {
    const { entity } = source;
    const areas = source.areas.map((area) => areaDraft(source, area)).toSorted(byHeight);
    const kept = numbered(areas, (area) => area.guid).filter(
      ([, areaId]) => !skip.has(`${id}.${areaId}`),
    );
    if (kept.length === 0 && areas.length > 0) return [];
    const floors = kept.map(([area, areaId]): FloorJson => {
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
    return [
      {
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
      },
    ];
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
    duplicates: [...groups].toSorted(byKey).map(([guid, members]) => ({
      guid,
      ids: members.map((member) => Schema.decodeSync(InteriorId)(member)),
    })),
    unmapped: unmapped.toSorted(Order.mapInput(Order.String, (entry) => entry.floor)),
    unlinkedEntrances: unlinkedEntrances.toSorted(Order.String),
  };
}

/** Finds the placed interiors among the entities of the layers its visitor is handed. */
export interface InteriorCollector {
  readonly visitor: LayerVisitor;
  /** The sources found so far, in the order they were found. */
  sources(): ReadonlyArray<InteriorSource>;
}

const isArea = (chunk: Cr2wChunk): boolean => chunk.className === AREA_CLASS;

/**
 * The `CR4InteriorAreaComponent` chunks of the template `bytes`; none, and
 * the bytes unparsed, when they do not contain the class name.
 */
function templateAreasOf(bytes: Uint8Array, path: string): ReadonlyArray<Cr2wChunk> {
  // Most placed templates hold no interior, and a text search is far cheaper than a parse.
  if (!Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).includes(AREA_CLASS)) {
    return [];
  }
  return parseResource(bytes, path).chunks.filter(isArea);
}

/**
 * A collector of the interiors of `game`. An entity with components of class
 * `CR4InteriorAreaComponent` is a source with those components. Otherwise an
 * entity with a `template` is a source when the template has chunks of that
 * class, which become its areas; a template the game does not have gives no
 * source. Each template is read at most once per collector, and the layer's
 * bytes are hashed once per layer that has a source.
 */
export function createInteriorCollector(game: Game): InteriorCollector {
  /** The areas of each template read so far, empty for a template without any. */
  const templates = new Map<string, ReadonlyArray<Cr2wChunk>>();
  const areasOfTemplate = (path: string): ReadonlyArray<Cr2wChunk> => {
    const known = templates.get(path);
    if (known !== undefined) {
      return known;
    }
    const areas = game.find(path) === undefined ? [] : templateAreasOf(game.read(path), path);
    templates.set(path, areas);
    return areas;
  };
  const found: Array<InteriorSource> = [];
  return {
    visitor: (entities, layer) => {
      let layerHash: string | undefined;
      for (const entity of entities) {
        if (!entity.transform.positionStored) continue;
        const own = entity.components.filter(isArea);
        const fromTemplate = own.length === 0;
        const areas = !fromTemplate
          ? own
          : entity.template === undefined
            ? []
            : areasOfTemplate(entity.template);
        if (areas.length === 0) {
          continue;
        }
        layerHash ??= contentHash(game.read(layer.entry.path));
        found.push({ entity, areas, fromTemplate, layerHash });
      }
    },
    sources: () => [...found],
  };
}

const INTERIOR_TEXTURE = /(^|\/)gameplay\/gui_new\/interiors\/[^/]+\.png$/;
/** A lower-cased picture name that can be a file name in the output. */
const PICTURE_NAME = /^[a-z0-9_-]+$/;

/**
 * The interior pictures of the texture cache by picture name: every entry
 * under a `gameplay/gui_new/interiors/` folder ending in `.png`, keyed by its
 * file name without `.png`, lower-cased. The first entry with a name wins.
 */
export function interiorTextures(textures: TextureCache): ReadonlyMap<string, TextureEntry> {
  const pictures = new Map<string, TextureEntry>();
  for (const entry of textures.entries) {
    if (INTERIOR_TEXTURE.test(entry.path)) {
      const name = posix.basename(entry.path, ".png").toLowerCase();
      if (!pictures.has(name)) {
        pictures.set(name, entry);
      }
    }
  }
  return pictures;
}

/**
 * Writes the picture of each of `names` that `interiorTextures` knows, looked
 * up lower-cased, as lossless WebP to `<regionDir>/floors-<hash>/<name>.webp`,
 * `<hash>` being the `directoryHash` of the files, and returns each written
 * picture by its lower-cased name. A name that is not a safe file name is not
 * written. Without a picture no folder is left.
 */
async function writeFloorPictures(
  textures: TextureCache,
  names: ReadonlyArray<string>,
  regionDir: string,
): Promise<ReadonlyMap<string, FloorImage>> {
  const known = interiorTextures(textures);
  const temporary = join(regionDir, "floors.tmp");
  // Left by an earlier run that failed.
  rmSync(temporary, { recursive: true, force: true });
  mkdirSync(temporary, { recursive: true });
  // Only the size and hash of each picture, so the encoded bytes are not all held at once.
  const written = new Map<
    string,
    { readonly width: number; readonly height: number; readonly hash: string }
  >();
  const wanted = [...new Set(names.map((name) => name.toLowerCase()))].flatMap((name) => {
    const entry = known.get(name);
    return entry !== undefined && PICTURE_NAME.test(name) ? [{ name, entry }] : [];
  });
  // In any order: `directoryHash` sorts its members, and the result is looked up by name.
  await forEachLimited(wanted, encodesInFlight(), async ({ name, entry }) => {
    const { width, height, rgba } = textures.decode(entry);
    const bytes = await sharp(rgba, { raw: { width, height, channels: 4 } })
      .webp({ lossless: true })
      .toBuffer();
    writeFileSync(join(temporary, `${name}.webp`), bytes);
    written.set(name, { width, height, hash: contentHash(bytes) });
  });
  if (written.size === 0) {
    rmSync(temporary, { recursive: true, force: true });
    return new Map();
  }
  const members = [...written].map(([name, { hash }]) => ({ path: `${name}.webp`, hash }));
  const folder = publishHashedDir(temporary, regionDir, "floors", members);
  return new Map(
    [...written].map(([name, { width, height }]) => [
      name,
      { path: `${folder}/${name}.webp`, width, height },
    ]),
  );
}

/** What the plan pass found: each mapped floor's level, the joined level pictures and the pins' floors. */
export interface PlanPass {
  readonly levels: ReadonlyMap<FloorId, number>;
  readonly images: ReadonlyArray<typeof PlanLevelImage.Encoded>;
  readonly pinFloors: ReadonlyMap<FeatureId, FloorId>;
  /** Pins inside a floor's footprint and height range, and how many of them stand on its picture. */
  readonly pinCandidates: number;
  /** The floor at a position by `locateOnPicture`, for the quest locations. */
  readonly floorAt: (position: WorldPosition) => FloorId | undefined;
  /** Levels of two or more pieces, and how many of them were joined into one picture. */
  readonly multiPieceLevels: number;
}

/**
 * The floor of each of `features` by `floorAt`, and how many stand inside any floor's
 * footprint and height range. Entrances and fast-travel points get none: an entrance belongs
 * to the map outside as much as to the plan, and a signpost or harbour is outdoors by design.
 */
export function floorsOfPins(
  index: InteriorIndex,
  features: ReadonlyArray<Feature>,
  floorAt: (position: WorldPosition) => FloorId | undefined,
): { readonly pinFloors: ReadonlyMap<FeatureId, FloorId>; readonly pinCandidates: number } {
  const floors = index.interiors.flatMap((interior) => interior.floors);
  const entrances = new Set(
    index.interiors.flatMap((interior) => interior.entrances.map(({ featureId }) => featureId)),
  );
  const pinFloors = new Map<FeatureId, FloorId>();
  let pinCandidates = 0;
  for (const feature of features) {
    if (entrances.has(feature.id) || FAST_TRAVEL.has(feature.pinType)) continue;
    const { position } = feature;
    const inside = floors.some(
      (floor) => standsIn(floor, position.z) && pointInPolygon(floor.footprint, position),
    );
    if (!inside) continue;
    pinCandidates += 1;
    const floor = floorAt(position);
    if (floor !== undefined) pinFloors.set(feature.id, floor);
  }
  return { pinFloors, pinCandidates };
}

/**
 * Reads the pictures of each plan of `index`, as `src/interiors/plans.ts`
 * groups them: the level of each mapped floor by `levelsByPicture`, each level
 * of two or more unturned pieces joined by `bakeLevel` and written as lossless
 * WebP under `<regionDir>/plans-<hash>`, and the floor of each of `features`
 * by `locateOnPicture`. A plan of one piece is not decoded for its levels; a
 * picture is decoded for the locator only when a position stands in its floor
 * and the plans did not decode it. A plan's pictures are dropped after its
 * levels; the locator, which the later stages keep, holds only their alpha.
 */
export async function readPlans(
  textures: TextureCache,
  index: InteriorIndex,
  features: ReadonlyArray<Feature>,
  regionDir: string,
): Promise<PlanPass> {
  const known = interiorTextures(textures);
  const floors = index.interiors.flatMap((interior) => interior.floors);
  const decode = (floor: MappedFloor): PlacedPicture | undefined => {
    const entry = known.get(floor.name.toLowerCase());
    return entry === undefined ? undefined : { floor, picture: textures.decode(entry) };
  };
  const alphas = new Map<FloorId, PlacedPicture | undefined>();
  const keepAlpha = (floor: MappedFloor, placed: PlacedPicture | undefined) => {
    const alpha = placed === undefined ? undefined : { floor, picture: alphaOf(placed.picture) };
    alphas.set(floor.id, alpha);
    return alpha;
  };
  const pictureOf = (floor: MappedFloor): PlacedPicture | undefined =>
    alphas.has(floor.id) ? alphas.get(floor.id) : keepAlpha(floor, decode(floor));
  const floorAt = (position: WorldPosition) => locateOnPicture(floors, pictureOf, position)?.id;

  const temporary = join(regionDir, "plans.tmp");
  rmSync(temporary, { recursive: true, force: true });
  mkdirSync(temporary, { recursive: true });
  const written = new Set<string>();
  const images: Array<typeof PlanLevelImage.Encoded> = [];
  const levels = new Map<FloorId, number>();
  let multiPieceLevels = 0;
  for (const plan of plansOf(index)) {
    const pieces = plan.levels.flat();
    if (pieces.length < 2) {
      for (const floor of pieces) levels.set(floor.id, 0);
      continue;
    }
    const placed = pieces.flatMap((floor): ReadonlyArray<PlacedPicture> => {
      const piece = decode(floor);
      keepAlpha(floor, piece);
      return piece === undefined ? [] : [piece];
    });
    const levelOf =
      placed.length < 2 ? new Map<string, number>() : levelsByPicture(placed, isBuilding(plan));
    for (const floor of pieces) levels.set(floor.id, levelOf.get(floor.id) ?? 0);
    const byLevel = new Map<number, Array<PlacedPicture>>();
    for (const piece of placed) {
      const level = levels.get(piece.floor.id) ?? 0;
      byLevel.set(level, [...(byLevel.get(level) ?? []), piece]);
    }
    for (const [level, group] of byLevel) {
      if (group.length < 2) continue;
      multiPieceLevels += 1;
      const baked = bakeLevel(group);
      if (baked === undefined) continue;
      const { width, height, rgba, centre } = baked;
      const bytes = await sharp(rgba, { raw: { width, height, channels: 4 } })
        .webp({ lossless: true })
        .toBuffer();
      const hash = contentHash(bytes);
      if (!written.has(hash)) {
        writeFileSync(join(temporary, `${hash}.webp`), bytes);
        written.add(hash);
      }
      images.push({
        interior: plan.id,
        level,
        image: { path: `${hash}.webp`, width, height },
        centre,
        metresPerPixel: group[0]?.floor.metresPerPixel ?? 0,
      });
    }
  }

  // After the plans, so the locator finds their pictures' alpha already kept.
  const { pinFloors, pinCandidates } = floorsOfPins(index, features, floorAt);

  let folder: string | undefined;
  if (written.size === 0) {
    rmSync(temporary, { recursive: true, force: true });
  } else {
    folder = publishHashedDir(
      temporary,
      regionDir,
      "plans",
      [...written].map((hash) => ({ path: `${hash}.webp`, hash })),
    );
  }
  return {
    levels,
    images: images
      .map((image) => ({
        ...image,
        image: { ...image.image, path: `${folder ?? "plans"}/${image.image.path}` },
      }))
      .toSorted(
        (a, b) =>
          (a.interior < b.interior ? -1 : a.interior > b.interior ? 1 : 0) || a.level - b.level,
      ),
    pinFloors,
    pinCandidates,
    floorAt,
    multiPieceLevels,
  };
}

/** What the interior stage wrote for one region. */
export interface RegionInteriors {
  /** `interiors.<hash>.json`, in the region's folder. */
  readonly file: string;
  readonly index: InteriorIndex;
  /** The floor of each pin that stands on one. */
  readonly pinFloors: ReadonlyMap<FeatureId, FloorId>;
  /** The floor at a position by the pins' rule, for the quest locations. */
  readonly floorAt: (position: WorldPosition) => FloorId | undefined;
  /** The picture names written, sorted. */
  readonly textures: ReadonlyArray<string>;
}

const encodeIndex = Schema.encodeSync(InteriorIndex);

/** `index` with each mapped floor's level and the joined level pictures of `plans`. */
export function withPlans(index: InteriorIndex, plans: PlanPass): InteriorIndex {
  const encoded = encodeIndex(index);
  return Schema.decodeSync(InteriorIndex)({
    ...encoded,
    interiors: encoded.interiors.map((interior) => ({
      ...interior,
      floors: interior.floors.map((floor) => {
        const level = plans.levels.get(Schema.decodeSync(FloorId)(floor.id));
        return level === undefined ? floor : { ...floor, level };
      }),
    })),
    ...(plans.images.length === 0 ? {} : { levelImages: plans.images }),
  });
}

/** The coverage rows of the plan pass: pins placed on a floor, and levels joined into one picture. */
function reportPlans(context: ExtractContext, region: RegionSource, plans: PlanPass): void {
  context.coverage.source({
    family: "indoor-pins",
    region: region.id,
    found: plans.pinCandidates,
    emitted: plans.pinFloors.size,
    skipped: [{ reason: "off-picture", count: plans.pinCandidates - plans.pinFloors.size }],
  });
  context.coverage.source({
    family: "plan-level-images",
    region: region.id,
    found: plans.multiPieceLevels,
    emitted: plans.images.length,
    skipped: [{ reason: "turned-pieces", count: plans.multiPieceLevels - plans.images.length }],
  });
}

/**
 * Adds the coverage rows of the interior index `result` of `region`, whose
 * features are `features`.
 */
function reportInteriors(
  context: ExtractContext,
  region: RegionSource,
  result: InteriorBuildResult,
  features: ReadonlyArray<Feature>,
  fixes: ReadonlyMap<string, PictureFix>,
): void {
  const { coverage } = context;
  const { interiors } = result.index;
  const floors = interiors.flatMap((interior) => interior.floors);
  const unmappedAs = (reason: InteriorBuildResult["unmapped"][number]["reason"]): number =>
    result.unmapped.filter((entry) => entry.reason === reason).length;
  coverage.source({
    family: "interiors",
    region: region.id,
    found: floors.length,
    emitted: floors.filter((floor) => floor.image !== undefined).length,
    skipped: [
      { reason: "missing-texture", count: unmappedAs("missing-texture") },
      { reason: "no-texture-name", count: unmappedAs("no-texture-name") },
    ],
  });
  const entrances = features.filter((feature) => feature.pinType === ENTRANCE_PIN_TYPE).length;
  const unlinked = result.unlinkedEntrances.length;
  coverage.source({
    family: "interior-entrances",
    region: region.id,
    found: entrances,
    emitted: entrances - unlinked,
    skipped: [{ reason: `farther-than-${ENTRANCE_NEAREST_METRES}-m`, count: unlinked }],
  });

  for (const { guid, ids } of result.duplicates) {
    coverage.unresolved({
      kind: "interior-duplicate-guid",
      reference: guid,
      reason: `shared by ${ids.length} entities`,
    });
  }
  const missing = new Map<string, number>();
  for (const { name, reason } of result.unmapped) {
    if (reason === "missing-texture") {
      missing.set(name, (missing.get(name) ?? 0) + 1);
    }
  }
  for (const [name, total] of missing) {
    coverage.unresolved({
      kind: "interior-texture",
      reference: name,
      reason: `not in the texture cache; floors: ${total}`,
    });
  }
  const plain = interiors
    .filter((interior) => interior.kind === "component")
    .reduce((sum, interior) => sum + interior.floors.length, 0);
  const fitted = new Set(
    interiors
      .filter((interior) => interior.kind === "component")
      .flatMap((interior) => interior.floors.map((floor) => floor.name.toLowerCase()))
      .filter((name) => fixes.has(name)),
  ).size;
  if (plain > 0) {
    coverage.unresolved({
      kind: "interior-scale",
      reference: region.gameWorld,
      reason: `${plain} floors of plain entities are placed at this world's scale unless their footprints fit another scale or a turn; pictures fitted: ${fitted}`,
    });
  }
}

/** The interior scale of `settings`, metres per picture pixel. */
export const interiorScaleOf = (settings: MapSettings): number =>
  settings.worldSize / settings.tileCount / settings.interiorTextureSize;

const byFloorId: Order.Order<MappedFloor> = Order.mapInput(Order.String, (floor) => floor.id);

/** One region's interiors as `fitAllPictures` reads them. */
export interface FitRegion {
  readonly index: InteriorIndex;
  /** The region's interior scale, metres per pixel. */
  readonly scale: number;
  readonly roofs?: RoofSampler;
}

/**
 * The correction of every picture of the component kind by `fitPicture`, fitted once over its
 * floors in all `regions`, a picture having one true scale wherever it is drawn. Each picture's
 * verdict is kept, the fixed ones' as `fitted`. The entity kind keeps its world-aligned pictures.
 */
export function fitAllPictures(
  textures: TextureCache,
  regions: ReadonlyArray<FitRegion>,
  scales: ReadonlyArray<number>,
): PictureFits {
  const known = interiorTextures(textures);
  const pictures = new Map<string, Picture | undefined>();
  return fitPictures(regions, scales, (name) => {
    if (!pictures.has(name)) {
      const entry = known.get(name);
      pictures.set(name, entry === undefined ? undefined : alphaOf(textures.decode(entry)));
    }
    return pictures.get(name);
  });
}

export interface PictureFits {
  readonly fixes: ReadonlyMap<string, PictureFix>;
  readonly verdicts: ReadonlyMap<string, FitVerdict>;
}

type FitResult = ReturnType<typeof fitPicture>;

/**
 * `fitAllPictures` over the pictures `pictureOf` decodes by lower-case name. A turn that the
 * building's other floors decide is judged twice: against them as stored, then as corrected.
 */
export function fitPictures(
  regions: ReadonlyArray<FitRegion>,
  scales: ReadonlyArray<number>,
  pictureOf: (name: string) => Picture | undefined,
): PictureFits {
  const interiors = regions.flatMap((region) => region.index.interiors);
  // The instances of each picture with its siblings placed as `fixes` correct them, and the
  // pictures with a corrected sibling.
  const instancesOf = (fixes: ReadonlyMap<string, PictureFix>) => {
    const byName = new Map<string, Array<PictureInstance>>();
    const moved = new Set<string>();
    for (const region of regions) {
      for (const interior of region.index.interiors) {
        if (interior.kind !== "component") continue;
        const floors = interior.floors.filter(isMapped).toSorted(byFloorId);
        for (const floor of floors) {
          const name = floor.name.toLowerCase();
          if (pictureOf(name) === undefined) continue;
          const siblings = floors.flatMap((other) => {
            const otherName = other.name.toLowerCase();
            const picture = other === floor ? undefined : pictureOf(otherName);
            if (picture === undefined) return [];
            const fix = fixes.get(otherName);
            if (fix !== undefined) moved.add(name);
            const placement = {
              centre: other.centre,
              yaw: other.yaw + (fix?.turn ?? 0),
              metresPerPixel: fix?.metresPerPixel ?? region.scale,
            };
            return [{ placement, picture }];
          });
          const instance = {
            floor,
            scale: region.scale,
            siblings,
            ...(region.roofs === undefined ? {} : { roofs: region.roofs }),
          };
          byName.set(name, [...(byName.get(name) ?? []), instance]);
        }
      }
    }
    return { byName, moved };
  };
  const decide = (results: ReadonlyMap<string, FitResult>): PictureFits => {
    const fixes = new Map<string, PictureFix>();
    const verdicts = new Map<string, FitVerdict>();
    const proposals = new Map<string, PictureFix>();
    for (const [name, { verdict, fix, proposal }] of results) {
      verdicts.set(name, verdict);
      if (fix !== undefined) fixes.set(name, fix);
      if (proposal !== undefined) proposals.set(name, proposal);
    }
    return adoptBuildingScale(interiors, keepBuildingsWhole(interiors, fixes, verdicts), proposals);
  };
  const fitEach = (
    byName: ReadonlyMap<string, ReadonlyArray<PictureInstance>>,
    again: (name: string) => FitResult | undefined,
  ) =>
    new Map(
      [...byName].toSorted(byKey).flatMap(([name, instances]) => {
        const picture = pictureOf(name);
        if (picture === undefined) return [];
        return [[name, again(name) ?? fitPicture(picture, instances, scales)] as const];
      }),
    );
  const stored = fitEach(instancesOf(new Map()).byName, () => undefined);
  // A later correction may move the floors a turn was judged against; only pictures with a
  // corrected sibling can change. One more pass, not a loop: a turn decided on corrected floors stands.
  const corrected = instancesOf(decide(stored).fixes);
  return decide(
    fitEach(corrected.byName, (name) => (corrected.moved.has(name) ? undefined : stored.get(name))),
  );
}

/**
 * The floors of one building were drawn together: when the roofs refuse one picture of a
 * component-kind building, no picture drawn with it changes scale, so its floors keep one scale.
 * A picture that so loses its scale refuses the other buildings it is drawn in, until none changes.
 */
export function keepBuildingsWhole(
  interiors: ReadonlyArray<{
    readonly kind: Interior["kind"];
    readonly floors: ReadonlyArray<{ readonly name: string }>;
  }>,
  fixes: ReadonlyMap<string, PictureFix>,
  verdicts: ReadonlyMap<string, FitVerdict>,
): PictureFits {
  const kept = new Map(fixes);
  const judged = new Map(verdicts);
  const refused = new Set(
    [...verdicts].flatMap(([name, verdict]) => (verdict === "roofs-worse" ? [name] : [])),
  );
  let changed = true;
  while (changed) {
    changed = false;
    for (const interior of interiors) {
      if (interior.kind !== "component") continue;
      const names = interior.floors.map((floor) => floor.name.toLowerCase());
      if (!names.some((name) => refused.has(name))) continue;
      for (const name of names) {
        if (kept.get(name)?.metresPerPixel === undefined) continue;
        kept.delete(name);
        judged.set(name, "building-refused");
        refused.add(name);
        changed = true;
      }
    }
  }
  return { fixes: kept, verdicts: judged };
}

/**
 * A picture whose outlines chose a scale that the roofs only left unconfirmed (`no-roofs`,
 * `roofs-flat`) takes it, unturned, when every other drawn floor of each building it is drawn in
 * was corrected to that same scale (`building-scale`). Otherwise a building would keep one floor
 * at its stored scale under floors drawn at another.
 */
export function adoptBuildingScale(
  interiors: ReadonlyArray<{
    readonly kind: Interior["kind"];
    readonly floors: ReadonlyArray<{ readonly name: string; readonly image?: unknown }>;
  }>,
  fits: PictureFits,
  proposals: ReadonlyMap<string, PictureFix>,
): PictureFits {
  const fixes = new Map(fits.fixes);
  const verdicts = new Map(fits.verdicts);
  const buildings = interiors.flatMap((interior) =>
    interior.kind === "component"
      ? [
          new Set(
            interior.floors
              .filter((floor) => floor.image !== undefined)
              .map((floor) => floor.name.toLowerCase()),
          ),
        ]
      : [],
  );
  for (const [name, proposal] of proposals) {
    const verdict = fits.verdicts.get(name);
    if (verdict !== "no-roofs" && verdict !== "roofs-flat") continue;
    if (proposal.turn !== 0 || proposal.metresPerPixel === undefined) continue;
    const others = buildings
      .filter((names) => names.has(name))
      .flatMap((names) => [...names].filter((other) => other !== name));
    // Judged on the fits before any adoption, so one adopted picture never carries another.
    if (
      others.length > 0 &&
      others.every((other) => fits.fixes.get(other)?.metresPerPixel === proposal.metresPerPixel)
    ) {
      fixes.set(name, proposal);
      verdicts.set(name, "building-scale");
    }
  }
  return { fixes, verdicts };
}

/** `index` with each component-kind floor whose picture `fixes` names turned by the fix and drawn at its scale. */
export function applyPictureFixes(
  index: InteriorIndex,
  fixes: ReadonlyMap<string, PictureFix>,
): InteriorIndex {
  if (fixes.size === 0) return index;
  const encoded = encodeIndex(index);
  return Schema.decodeSync(InteriorIndex)({
    ...encoded,
    interiors: encoded.interiors.map((interior) =>
      interior.kind !== "component"
        ? interior
        : {
            ...interior,
            floors: interior.floors.map((floor) => {
              const fix =
                floor.image === undefined ? undefined : fixes.get(floor.name.toLowerCase());
              return fix === undefined
                ? floor
                : {
                    ...floor,
                    yaw: (((floor.yaw + fix.turn) % 360) + 360) % 360,
                    metresPerPixel: fix.metresPerPixel ?? floor.metresPerPixel,
                  };
            }),
          },
    ),
  });
}

/** `index` with each floor that `fixes` names by floor ID drawn at the fix's scale and shifted by its pixels. */
export function applyRoomFixes(
  index: InteriorIndex,
  fixes: ReadonlyMap<string, RoomPlacement>,
): InteriorIndex {
  if (fixes.size === 0) return index;
  const encoded = encodeIndex(index);
  return Schema.decodeSync(InteriorIndex)({
    ...encoded,
    interiors: encoded.interiors.map((interior) => ({
      ...interior,
      floors: interior.floors.map((floor) => {
        const fix = fixes.get(floor.id);
        if (fix === undefined) return floor;
        const { centre, metresPerPixel } = placeRoom(
          { floor, metresPerPixel: floor.metresPerPixel },
          fix,
        );
        return { ...floor, centre, metresPerPixel };
      }),
    })),
  });
}

/**
 * The interior stage of a region: the floor pictures of `sources` under
 * `<regionDir>/floors-<hash>`, and the interior index, linked to the entrance
 * pins of `features`, as `interiors.<hash>.json` in `regionDir`, at the
 * region's scale of world size ÷ tile count ÷ interior texture size metres per
 * pixel, each picture of the component kind corrected by `fixes` from
 * `fitAllPictures` and each floor `roomFixes` names placed by it, without the floors of
 * `skipFloors`. Adds the stage's coverage rows. Without
 * map settings, or with an interior texture size of 0, it writes nothing, adds
 * an unresolved row and returns `undefined`.
 *
 * Throws what `buildInteriorIndex`, the readers and sharp throw.
 */
export async function buildInteriors(
  context: ExtractContext,
  region: RegionSource,
  regionDir: string,
  sources: ReadonlyArray<InteriorSource>,
  features: ReadonlyArray<Feature>,
  fixes: ReadonlyMap<string, PictureFix>,
  skipFloors: ReadonlySet<string> = new Set(),
  roomFixes: ReadonlyMap<string, RoomPlacement> = new Map(),
): Promise<RegionInteriors | undefined> {
  const settings = readMapSettings(context.game, region);
  if (settings === undefined || settings.interiorTextureSize === 0) {
    context.coverage.unresolved({
      kind: "interior-scale",
      reference: region.gameWorld,
      reason: "no map settings; interiors not extracted",
    });
    return undefined;
  }
  const pictures = await writeFloorPictures(context.textures, textureNames(sources), regionDir);
  const result = buildInteriorIndex({
    region: region.id,
    metresPerPixel: interiorScaleOf(settings),
    sources,
    entrances: features,
    imageOf: (name) => pictures.get(name.toLowerCase()),
    skipFloors,
  });
  const fitted = applyRoomFixes(applyPictureFixes(result.index, fixes), roomFixes);
  const plans = await readPlans(context.textures, fitted, features, regionDir);
  const index = withPlans(fitted, plans);
  const file = writeHashed(regionDir, "interiors", "json", stableJson(encodeIndex(index)));
  reportInteriors(context, region, result, features, fixes);
  reportPlans(context, region, plans);
  return {
    file,
    index,
    pinFloors: plans.pinFloors,
    floorAt: plans.floorAt,
    textures: [...pictures.keys()].toSorted(Order.String),
  };
}
