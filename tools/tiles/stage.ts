import { Schema } from "effect";
import {
  type ControlPoint,
  type Feature,
  type LayerKind,
  RegionManifest,
  type TileLayer,
} from "../../src/data/schema.ts";
import { readMapSettings } from "../extract/map-settings.ts";
import type { RegionSource } from "../extract/regions.ts";
import type { SourceCount } from "../extract/report.ts";
import type { ExtractContext } from "../extract/run.ts";
import { buildTileLayer } from "./build.ts";
import {
  type LayerPlan,
  boundsOf,
  parseTilePath,
  artworkOffsetOf,
  onWorld,
  planOutdoor,
  planRegional,
  withoutBlankLevels,
  withScreenLevel,
} from "./calibration.ts";
import { controlPointsFor } from "./control-points.ts";
import { isBlank } from "./downsample.ts";

/** What the tile stage wrote for one region and what its manifest takes from it. */
export interface RegionTiles {
  readonly bounds: RegionManifest["bounds"];
  /** Always two: regional, then outdoor. */
  readonly layers: ReadonlyArray<TileLayer>;
  readonly controlPoints: ReadonlyArray<ControlPoint>;
}

const decodeBounds = Schema.decodeSync(RegionManifest.fields.bounds);

const planners = {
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
 * features.
 *
 * A level of a `detail` region whose every tile is blank, black or
 * transparent, is not published: the game's level 0 of `wyzima_castle` is a
 * black square. The regional layer then gets the level between its first two
 * that `withScreenLevel` adds.
 *
 * Adds a source row per layer kind, whose skipped tile files are the planner's
 * `outside-grid` and `outside-lod-range`, then `blank-level` and `transparent`
 * for a written layer or `not-extracted` for the planned tiles of a region
 * that is not `detail`. Without a plan every tile file is skipped: as `no-map-settings`
 * when the region has no settings, otherwise as `no-tile-in-grid`, because no
 * file is inside the grid of a level the layer publishes. Also adds the
 * overview tiles of a written outdoor layer, an encoding row per written
 * layer and an unresolved row per control point tag without its signpost.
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

  /** The layer of `kind`, and its plan when the layer was written. */
  const layerOf = async (
    kind: LayerKind,
  ): Promise<{ readonly layer: TileLayer; readonly plan?: LayerPlan }> => {
    const family = `${kind}-tiles`;
    const found = tiles.filter((tile) => tile.kind === kind).length;
    const report = (emitted: number, skipped: SourceCount["skipped"] = []): void => {
      coverage.source({ family, region: region.id, found, emitted, skipped });
    };
    const planned = settings === undefined ? undefined : planners[kind](settings, tiles);
    const onTheWorld =
      planned === undefined ? undefined : onWorld(planned, artworkOffsetOf(region.id, kind));
    // Only a region whose tiles are decoded checks for blank levels.
    const { plan: kept, blankTiles } =
      onTheWorld === undefined || !detail
        ? { plan: onTheWorld, blankTiles: 0 }
        : withoutBlankLevels(onTheWorld, (path) => {
            const { width, height, rgba } = textures.read(path);
            // Leave malformed tiles for buildTileLayer to report with their path and dimensions.
            return width === onTheWorld.tileSize && height === onTheWorld.tileSize && isBlank(rgba);
          });
    const plan = kept === undefined || kind !== "regional" ? kept : withScreenLevel(kept);
    if (onTheWorld === undefined) {
      const reason = settings === undefined ? "no-map-settings" : "no-tile-in-grid";
      report(0, [{ reason, count: found }]);
      return { layer: { _tag: "Unavailable", kind, reason: "not-in-build" } };
    }
    const outside = [
      { reason: "outside-grid", count: onTheWorld.outsideGrid },
      { reason: "outside-lod-range", count: onTheWorld.outsideLods },
      { reason: "blank-level", count: blankTiles },
    ];
    if (plan === undefined) {
      report(0, outside);
      return { layer: { _tag: "Unavailable", kind, reason: "not-in-build" } };
    }
    if (!detail) {
      report(0, [...outside, { reason: "not-extracted", count: plan.tiles.length }]);
      return { layer: { _tag: "Unavailable", kind, reason: "not-extracted" } };
    }
    const built = await buildTileLayer({ plan, decode: (path) => textures.read(path) }, regionDir);
    report(built.sourceTiles, [
      ...outside,
      { reason: "transparent", count: built.transparentTiles },
    ]);
    if (built.layer === undefined) {
      return { layer: { _tag: "Unavailable", kind, reason: "not-in-build" } };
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
    return { layer: built.layer, plan };
  };

  // One layer after the other, so the tiles of only one are decoded at a time.
  const results = [await layerOf("regional"), await layerOf("outdoor")];
  const plans = results.flatMap((result) => result.plan ?? []);
  const controlPoints = controlPointsFor(region.gameWorld, features, plans, (tag) => {
    coverage.unresolved({
      kind: "control-point",
      reference: `${region.gameWorld}/${tag}`,
      reason: "no RoadSign feature with this tag",
    });
  });
  return {
    bounds: settings === undefined ? featureBounds(features) : decodeBounds(boundsOf(settings)),
    layers: results.map((result) => result.layer),
    controlPoints,
  };
}
