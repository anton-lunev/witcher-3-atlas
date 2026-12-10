import type { RegionId } from "../../src/data/schema.ts";
import { artworkOffsetOf, onWorld, parseTilePath, planOutdoor } from "../tiles/calibration.ts";
import type { Game } from "./game.ts";
import {
  type FitRegion,
  type InteriorSource,
  buildInteriorIndex,
  createInteriorCollector,
  fitAllPictures,
  interiorScaleOf,
  interiorTextures,
} from "./interiors.ts";
import { scanLayers } from "./layers.ts";
import { readMapSettings } from "./map-settings.ts";
import type { FitVerdict, PictureFix } from "./picture-fit.ts";
import type { RegionSource } from "./regions.ts";
import { minimapRoofs } from "./roofs.ts";
import type { TextureCache } from "./textures.ts";

/** What the picture pass found: each region's interior sources, and the picture corrections. */
export interface PicturePass {
  readonly sources: ReadonlyMap<RegionId, ReadonlyArray<InteriorSource>>;
  readonly fixes: ReadonlyMap<string, PictureFix>;
  readonly verdicts: ReadonlyMap<string, FitVerdict>;
}

/**
 * Scans the interiors of the `detail` regions before the region stages, so that each picture is
 * fitted once over its floors in every region (`fitAllPictures`), checked against each region's
 * minimap roofs with the artwork on the world. The scales are those of all `regions`.
 */
export function picturePass(
  game: Game,
  textures: TextureCache,
  regions: ReadonlyArray<RegionSource>,
  detail: ReadonlyArray<string>,
): PicturePass {
  const scales: Array<number> = [];
  const sources = new Map<RegionId, ReadonlyArray<InteriorSource>>();
  const fitRegions: Array<FitRegion> = [];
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
    fitRegions.push({ index, scale, ...(roofs === undefined ? {} : { roofs }) });
  }
  return { sources, ...fitAllPictures(textures, fitRegions, scales) };
}
