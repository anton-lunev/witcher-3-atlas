import type { RegionId } from "../../src/data/schema.ts";
import { artworkOffsetOf, onWorld, parseTilePath, planOutdoor } from "../tiles/calibration.ts";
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
import { scanLayers } from "./layers.ts";
import { readMapSettings } from "./map-settings.ts";
import type { FitVerdict, PictureFix } from "./picture-fit.ts";
import { type Picture, alphaOf } from "./plan-levels.ts";
import type { RegionSource } from "./regions.ts";
import { minimapRoofs } from "./roofs.ts";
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
}

/**
 * Scans the interiors of the `detail` regions before the region stages, so that each picture is
 * fitted once over its floors in every region (`fitAllPictures`), checked against each region's
 * minimap roofs with the artwork on the world. The scales are those of all `regions`. With the
 * corrections applied, each region's floors that another variant of their building draws better
 * are found (`variantTwins`).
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
  return { sources, ...fitted, skipFloors, twinned };
}
