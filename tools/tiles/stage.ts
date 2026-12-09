import { Schema } from "effect";
import {
  type ControlPoint,
  type Feature,
  type LayerKind,
  RegionManifest,
  type TileLayer,
} from "../../src/data/schema.ts";
import { MissingResource } from "../extract/errors.ts";
import { type MapSettings, readMapSettings } from "../extract/map-settings.ts";
import type { RegionSource } from "../extract/regions.ts";
import type { ExtractContext } from "../extract/run.ts";
import { buildTileLayer } from "./build.ts";
import {
  type GameTile,
  type LayerPlan,
  boundsOf,
  parseTilePath,
  planOutdoor,
  planRegional,
} from "./calibration.ts";
import { controlPointsFor } from "./control-points.ts";

/** What the tile stage wrote for one region and what its manifest takes from it. */
export interface RegionTiles {
  readonly bounds: RegionManifest["bounds"];
  /** Always two: regional, then outdoor. */
  readonly layers: ReadonlyArray<TileLayer>;
  readonly controlPoints: ReadonlyArray<ControlPoint>;
}

const decodeBounds = Schema.decodeSync(RegionManifest.fields.bounds);

const FAMILY: Readonly<Record<LayerKind, string>> = {
  regional: "regional-tiles",
  outdoor: "outdoor-tiles",
};
const PLANNERS: Readonly<
  Record<
    LayerKind,
    (settings: MapSettings, tiles: ReadonlyArray<GameTile>) => LayerPlan | undefined
  >
> = {
  regional: planRegional,
  outdoor: planOutdoor,
};

/** The box around the features' positions, around the origin when there are none, grown by 1 m on every side. */
function featureBounds(features: ReadonlyArray<Feature>): RegionManifest["bounds"] {
  const xs = features.length === 0 ? [0] : features.map((feature) => feature.position.x);
  const ys = features.length === 0 ? [0] : features.map((feature) => feature.position.y);
  return decodeBounds({
    minX: Math.min(...xs) - 1,
    minY: Math.min(...ys) - 1,
    maxX: Math.max(...xs) + 1,
    maxY: Math.max(...ys) + 1,
  });
}

/**
 * The tile stage: the regional and the outdoor layer of `region`, planned from
 * the region's settings and its tile files in the texture cache, and written
 * under `regionDir` when `detail` is true. A layer without a plan or without a
 * written tile is unavailable as not in the build; a planned layer of a
 * region that is not `detail` is unavailable as not extracted, and nothing is
 * decoded. Bounds come from the settings' visibility rectangle; a region
 * without settings is reported as unresolved and gets a box around its
 * features. Adds a source row per layer kind, the overview tiles of a written
 * outdoor layer, an encoding row per written layer and an unresolved row per
 * control point tag without its signpost.
 *
 * Throws what the readers and `buildTileLayer` throw.
 */
export async function buildRegionTiles(
  context: ExtractContext,
  region: RegionSource,
  regionDir: string,
  features: ReadonlyArray<Feature>,
  detail: boolean,
): Promise<RegionTiles> {
  const { coverage, textures } = context;
  const tiles = textures.entries.flatMap(
    (entry) => parseTilePath(entry.path, region.gameWorld) ?? [],
  );
  const settings = readMapSettings(context.game, region);
  if (settings === undefined) {
    coverage.unresolved({
      kind: "map-settings",
      reference: region.gameWorld,
      reason: "no settings row and no world description",
    });
  }
  const builtPlans: Array<LayerPlan> = [];

  const layerOf = async (kind: LayerKind): Promise<TileLayer> => {
    const family = FAMILY[kind];
    const found = tiles.filter((tile) => tile.kind === kind).length;
    const plan = settings === undefined ? undefined : PLANNERS[kind](settings, tiles);
    if (plan === undefined) {
      coverage.source({ family, region: region.id, found, emitted: 0 });
      return { _tag: "Unavailable", kind, reason: "not-in-build" };
    }
    const outside = [
      { reason: "outside-grid", count: plan.outsideGrid },
      { reason: "outside-lod-range", count: plan.outsideLods },
    ];
    if (!detail) {
      coverage.source({
        family,
        region: region.id,
        found,
        emitted: 0,
        skipped: [...outside, { reason: "not-extracted", count: plan.tiles.length }],
      });
      return { _tag: "Unavailable", kind, reason: "not-extracted" };
    }
    const built = await buildTileLayer(
      {
        plan,
        decode: (path) => {
          const entry = textures.find(path);
          if (entry === undefined) {
            throw new MissingResource({ depotPath: path });
          }
          return textures.decode(entry);
        },
      },
      regionDir,
    );
    coverage.source({
      family,
      region: region.id,
      found,
      emitted: built.sourceTiles,
      skipped: [...outside, { reason: "transparent", count: built.transparentTiles }],
    });
    if (built.layer === undefined) {
      return { _tag: "Unavailable", kind, reason: "not-in-build" };
    }
    if (kind === "outdoor") {
      coverage.source({
        family: "outdoor-overview-tiles",
        region: region.id,
        found: built.overviewTiles,
        emitted: built.overviewTiles,
      });
    }
    coverage.encoding({
      region: region.id,
      layer: kind,
      setting: built.setting,
      bytes: built.bytes,
    });
    builtPlans.push(plan);
    return built.layer;
  };

  // One layer after the other, so the tiles of only one are decoded at a time.
  const regional = await layerOf("regional");
  const outdoor = await layerOf("outdoor");
  const controlPoints = controlPointsFor(region.gameWorld, features, builtPlans, (tag) => {
    coverage.unresolved({
      kind: "control-point",
      reference: `${region.gameWorld}/${tag}`,
      reason: "no RoadSign feature with this tag",
    });
  });
  return {
    bounds: settings === undefined ? featureBounds(features) : decodeBounds(boundsOf(settings)),
    layers: [regional, outdoor],
    controlPoints,
  };
}
