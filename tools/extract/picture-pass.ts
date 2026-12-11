import type { InteriorIndex, RegionId } from "../../src/data/schema.ts";
import { type PlanePoint, RADIANS_PER_DEGREE, isMapped } from "../../src/interiors/model.ts";
import { artworkOffsetOf, onWorld, parseTilePath, planOutdoor } from "../tiles/calibration.ts";
import { readAreaFurniture } from "./furniture.ts";
import type { Game } from "./game.ts";
import {
  type FitRegion,
  type InteriorSource,
  applyPictureFixes,
  buildInteriorIndex,
  createInteriorCollector,
  fitAllPictures,
  interiorScaleOf,
  interiorTextures,
} from "./interiors.ts";
import { byKey } from "./json.ts";
import { scanLayers } from "./layers.ts";
import { readMapSettings } from "./map-settings.ts";
import type { FitVerdict, PictureFix } from "./picture-fit.ts";
import { type Picture, alphaOf } from "./plan-levels.ts";
import type { RegionSource } from "./regions.ts";
import { minimapRoofs } from "./roofs.ts";
import {
  MIN_FURNITURE,
  type RoomFix,
  type RoomInstance,
  type RoomVerdict,
  fitRoom,
  sameScale,
} from "./room-fit.ts";
import type { TextureCache } from "./textures.ts";
import { variantTwins } from "./variant-twins.ts";

/** What the picture pass found: each region's interior sources, the picture corrections, and the floors another variant draws better. */
export interface PicturePass {
  readonly sources: ReadonlyMap<RegionId, ReadonlyArray<InteriorSource>>;
  readonly fixes: ReadonlyMap<string, PictureFix>;
  readonly verdicts: ReadonlyMap<string, FitVerdict>;
  /** Per region, the floors `variantTwins` leaves out. */
  readonly skipFloors: ReadonlyMap<RegionId, ReadonlySet<string>>;
  /** Floors with a variant twin, over all regions. */
  readonly twinned: number;
  /** Per region, the floors placed by `fitRoom`, by floor ID. */
  readonly roomFixes: ReadonlyMap<RegionId, ReadonlyMap<string, RoomFix>>;
  /** The verdict of each picture `fitRoom` judged. */
  readonly roomVerdicts: ReadonlyMap<string, RoomVerdict>;
  /** Area GUIDs that two templates define with different furniture. */
  readonly furnitureCollisions: number;
}

// The room fit runs only where its tolerance was measured; elsewhere it would reach other templates
// (docs/data-sources.md, Interiors, Picture fit, Room fit).
export const ROOM_FIT_REGIONS: ReadonlySet<RegionId> = new Set(["toussaint" as RegionId]);

/** The area GUID of a floor ID: `<interior>.<area GUID>`, with `~<n>` after a GUID the interior repeats. */
const areaGuidOf = (floorId: string): string =>
  floorId.slice(floorId.indexOf(".") + 1).replace(/~\d+$/, "");

/**
 * Each component-kind floor of `index` with its picture placed as `fixes` correct it, and the
 * furniture of its template area in world positions, by picture name. The furniture is placed by
 * the area as stored: a picture's turn does not turn its building.
 */
export function roomInstances(
  index: InteriorIndex,
  fixes: ReadonlyMap<string, PictureFix>,
  furniture: ReadonlyMap<string, ReadonlyArray<PlanePoint>>,
  skip: ReadonlySet<string>,
  roofs: FitRegion["roofs"],
): ReadonlyMap<string, ReadonlyArray<RoomInstance & { readonly id: string }>> {
  const fitted = applyPictureFixes(index, fixes);
  const result = new Map<string, Array<RoomInstance & { readonly id: string }>>();
  for (const [at, interior] of index.interiors.entries()) {
    if (interior.kind !== "component") continue;
    const placed = fitted.interiors[at]?.floors ?? [];
    for (const [floorAt, area] of interior.floors.entries()) {
      const floor = placed[floorAt];
      if (floor === undefined || !isMapped(floor) || skip.has(floor.id)) continue;
      const cos = Math.cos(area.yaw * RADIANS_PER_DEGREE);
      const sin = Math.sin(area.yaw * RADIANS_PER_DEGREE);
      const meshes = (furniture.get(areaGuidOf(floor.id)) ?? []).map(({ x, y }) => ({
        x: area.centre.x + x * cos - y * sin,
        y: area.centre.y + x * sin + y * cos,
      }));
      const name = floor.name.toLowerCase();
      result.set(name, [
        ...(result.get(name) ?? []),
        {
          id: floor.id,
          floor,
          metresPerPixel: floor.metresPerPixel,
          furniture: meshes,
          ...(roofs === undefined ? {} : { roofs }),
        },
      ]);
    }
  }
  return result;
}

type GatedInstance = RoomInstance & { readonly id: string; readonly region: RegionId };

/**
 * The floors the room fit judges, by picture name: those of `ROOM_FIT_REGIONS`, without the floors
 * `skipFloors` leaves out, of pictures that `pictureFixes` does not correct and no other region draws.
 */
export function gatedRoomInstances(
  regions: ReadonlyArray<Pick<FitRegion, "index" | "roofs"> & { readonly region: RegionId }>,
  pictureFixes: ReadonlyMap<string, PictureFix>,
  skipFloors: ReadonlyMap<RegionId, ReadonlySet<string>>,
  furniture: ReadonlyMap<string, ReadonlyArray<PlanePoint>>,
): ReadonlyMap<string, ReadonlyArray<GatedInstance>> {
  const elsewhere = new Set(
    regions.flatMap(({ region, index }) =>
      ROOM_FIT_REGIONS.has(region)
        ? []
        : index.interiors.flatMap((interior) =>
            interior.floors.map((floor) => floor.name.toLowerCase()),
          ),
    ),
  );
  const byName = new Map<string, Array<GatedInstance>>();
  for (const { region, index, roofs } of regions) {
    if (!ROOM_FIT_REGIONS.has(region)) continue;
    const skip = skipFloors.get(region) ?? new Set<string>();
    for (const [name, instances] of roomInstances(index, pictureFixes, furniture, skip, roofs)) {
      if (elsewhere.has(name) || pictureFixes.has(name)) continue;
      byName.set(name, [
        ...(byName.get(name) ?? []),
        ...instances.map((instance) => ({ ...instance, region })),
      ]);
    }
  }
  return byName;
}

/**
 * One building, one scale: a picture's room fit stands only when every other picture of each
 * building that draws it ends at the same scale, within `SCALE_TOLERANCE`. A picture left as stored
 * keeps the scale it has. Otherwise the fitted pictures of that building are refused
 * (`building-refused`), and so on until no building is left with two scales.
 */
export function keepRoomBuildingsWhole(
  indexes: ReadonlyArray<Pick<InteriorIndex, "interiors">>,
  fixes: ReadonlyMap<string, RoomFix>,
  verdicts: ReadonlyMap<string, RoomVerdict>,
): {
  readonly fixes: ReadonlyMap<string, RoomFix>;
  readonly verdicts: ReadonlyMap<string, RoomVerdict>;
} {
  const kept = new Map(fixes);
  const judged = new Map(verdicts);
  const buildings = indexes.flatMap(({ interiors }) =>
    interiors.flatMap((interior) =>
      interior.kind === "component"
        ? [[...new Set(interior.floors.filter(isMapped).map((f) => f.name.toLowerCase()))]]
        : [],
    ),
  );
  const factorOf = (name: string) => kept.get(name)?.factor ?? 1;
  let changed = true;
  while (changed) {
    changed = false;
    for (const names of buildings) {
      const fitted = names.filter((name) => kept.has(name));
      if (fitted.length === 0) continue;
      if (
        names.every((name) => names.every((other) => sameScale(factorOf(name), factorOf(other))))
      ) {
        continue;
      }
      for (const name of fitted) {
        kept.delete(name);
        judged.set(name, "building-refused");
      }
      changed = true;
    }
  }
  return { fixes: kept, verdicts: judged };
}

/**
 * The room fit of each picture of `instances` with furniture, its buildings kept whole over
 * `indexes`; the fixes go, by region and floor ID, to the floors that took part in the fit.
 */
export function fitRooms(
  instances: ReadonlyMap<string, ReadonlyArray<GatedInstance>>,
  indexes: ReadonlyArray<Pick<InteriorIndex, "interiors">>,
  pictureOf: (name: string) => Picture | undefined,
): {
  readonly fixes: ReadonlyMap<RegionId, ReadonlyMap<string, RoomFix>>;
  readonly verdicts: ReadonlyMap<string, RoomVerdict>;
} {
  const byPicture = new Map<string, RoomFix>();
  const verdicts = new Map<string, RoomVerdict>();
  for (const [name, floors] of [...instances].toSorted(byKey)) {
    const picture = pictureOf(name);
    if (picture === undefined) continue;
    if (floors.every(({ furniture }) => furniture.length < MIN_FURNITURE)) continue;
    const { verdict, fix } = fitRoom(picture, floors);
    verdicts.set(name, verdict);
    if (fix !== undefined) byPicture.set(name, fix);
  }
  const whole = keepRoomBuildingsWhole(indexes, byPicture, verdicts);
  const fixes = new Map<RegionId, Map<string, RoomFix>>();
  for (const [name, fix] of whole.fixes) {
    for (const { region, id, furniture } of instances.get(name) ?? []) {
      if (furniture.length < MIN_FURNITURE) continue;
      fixes.set(region, (fixes.get(region) ?? new Map<string, RoomFix>()).set(id, fix));
    }
  }
  return { fixes, verdicts: whole.verdicts };
}

/**
 * Scans the interiors of the `detail` regions before the region stages, so that each picture is
 * fitted once over its floors in every region (`fitAllPictures`), checked against each region's
 * minimap roofs with the artwork on the world. The scales are those of all `regions`. With the
 * corrections applied, each region's floors that another variant of their building draws better
 * are found (`variantTwins`). Last, in `ROOM_FIT_REGIONS`, each picture no correction moved and
 * no other region draws is placed by its trigger outlines and its template's furniture where the
 * two agree (`fitRoom`).
 */
export function picturePass(
  game: Game,
  textures: TextureCache,
  regions: ReadonlyArray<RegionSource>,
  detail: ReadonlyArray<string>,
): PicturePass {
  const scales: Array<number> = [];
  const sources = new Map<RegionId, ReadonlyArray<InteriorSource>>();
  const fitRegions: Array<FitRegion & { readonly region: RegionId }> = [];
  const known = interiorTextures(textures);
  for (const region of regions) {
    const settings = readMapSettings(game, region);
    if (settings === undefined || settings.interiorTextureSize === 0) continue;
    const scale = interiorScaleOf(settings);
    if (!scales.includes(scale)) scales.push(scale);
    if (!detail.includes(region.id)) continue;
    const collector = createInteriorCollector(game);
    scanLayers(game, region.worldDirs, [collector.visitor]);
    sources.set(region.id, collector.sources());
    const { index } = buildInteriorIndex({
      region: region.id,
      metresPerPixel: scale,
      sources: collector.sources(),
      entrances: [],
      imageOf: (name) => {
        const entry = known.get(name.toLowerCase());
        return entry === undefined
          ? undefined
          : { path: `fit/${name}.webp`, width: entry.width, height: entry.height };
      },
    });
    const tiles = textures.entries.flatMap(
      (entry) => parseTilePath(entry.path, region.gameWorld) ?? [],
    );
    const plan = planOutdoor(settings, tiles);
    const roofs =
      plan === undefined
        ? undefined
        : minimapRoofs(onWorld(plan, artworkOffsetOf(region.id, "outdoor")), (path) =>
            textures.read(path),
          );
    fitRegions.push({ region: region.id, index, scale, ...(roofs === undefined ? {} : { roofs }) });
  }
  const fitted = fitAllPictures(textures, fitRegions, scales);
  const pictures = new Map<string, Picture | undefined>();
  const pictureOf = (name: string): Picture | undefined => {
    if (!pictures.has(name)) {
      const entry = known.get(name);
      pictures.set(name, entry === undefined ? undefined : alphaOf(textures.decode(entry)));
    }
    return pictures.get(name);
  };
  const skipFloors = new Map<RegionId, ReadonlySet<string>>();
  let twinned = 0;
  for (const { region, index } of fitRegions) {
    const twins = variantTwins(applyPictureFixes(index, fitted.fixes).interiors, pictureOf);
    twinned += twins.twinned;
    if (twins.dropped.length > 0) skipFloors.set(region, new Set(twins.dropped));
  }
  const gated = fitRegions.filter(({ region }) => ROOM_FIT_REGIONS.has(region));
  const furniture = gated.length > 0 ? readAreaFurniture(game) : undefined;
  const rooms =
    furniture === undefined
      ? { fixes: new Map(), verdicts: new Map(), collisions: 0 }
      : {
          ...fitRooms(
            gatedRoomInstances(fitRegions, fitted.fixes, skipFloors, furniture.byGuid),
            gated.map(({ index }) => index),
            pictureOf,
          ),
          collisions: furniture.collisions.length,
        };
  return {
    sources,
    ...fitted,
    skipFloors,
    twinned,
    roomFixes: rooms.fixes,
    roomVerdicts: rooms.verdicts,
    furnitureCollisions: rooms.collisions,
  };
}
