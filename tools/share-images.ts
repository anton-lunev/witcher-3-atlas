import { mkdirSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { Schema } from "effect";
import sharp, { type OverlayOptions, type Sharp } from "sharp";
import { RegionManifest, type AtlasEntry, type WorldViewFile } from "../src/data/schema.ts";
import { isListedTile, tilePath } from "../src/map/tile-path.ts";
import { SHARE_IMAGE, WORLD_SHARE } from "../src/seo/page-data.ts";
import { readJson } from "./read-json.ts";

// The panels' solid fill, behind tiles the game leaves transparent.
const BACKGROUND = "#0e0d0c";

type Art = { readonly input: Sharp } | undefined;

// The coarsest level that still fills the image, cropped to the region's bounds.
async function regionArt(dist: string, manifestPath: string): Promise<Art> {
  const manifest = Schema.decodeUnknownSync(RegionManifest)(readJson(join(dist, manifestPath)));
  const layers = manifest.layers.flatMap((layer) => (layer._tag === "Available" ? [layer] : []));
  const layer = layers.find((each) => each.kind === "regional") ?? layers[0];
  if (layer === undefined) return undefined;
  const { bounds } = manifest;
  const { origin, tileSize } = layer;
  const box = (resolution: number) => ({
    left: (bounds.minX - origin.x) / resolution,
    top: (origin.y - bounds.maxY) / resolution,
    width: (bounds.maxX - bounds.minX) / resolution,
    height: (bounds.maxY - bounds.minY) / resolution,
  });
  const index = layer.levels.findIndex((level) => {
    const size = box(layer.resolutions[level.z] ?? Infinity);
    return size.width >= SHARE_IMAGE.width && size.height >= SHARE_IMAGE.height;
  });
  const level = layer.levels[index === -1 ? layer.levels.length - 1 : index];
  const resolution = level === undefined ? undefined : layer.resolutions[level.z];
  if (level === undefined || resolution === undefined) return undefined;
  const width = (level.maxX - level.minX + 1) * tileSize;
  const height = (level.maxY - level.minY + 1) * tileSize;
  const tiles: Array<OverlayOptions> = [];
  for (let y = level.minY; y <= level.maxY; y++)
    for (let x = level.minX; x <= level.maxX; x++)
      if (isListedTile(layer, level.z, x, y))
        tiles.push({
          input: join(
            dist,
            posix.dirname(manifestPath),
            tilePath(layer.urlTemplate, level.z, x, y),
          ),
          left: (x - level.minX) * tileSize,
          top: (y - level.minY) * tileSize,
        });
  const mosaic = await sharp({ create: { width, height, channels: 4, background: BACKGROUND } })
    .composite(tiles)
    .png()
    .toBuffer();
  const area = box(resolution);
  const left = Math.max(0, Math.round(area.left - level.minX * tileSize));
  const top = Math.max(0, Math.round(area.top - level.minY * tileSize));
  const crop = {
    left,
    top,
    width: Math.max(1, Math.min(width - left, Math.round(area.width))),
    height: Math.max(1, Math.min(height - top, Math.round(area.height))),
  };
  return { input: sharp(mosaic).extract(crop) };
}

// The share images the hubs name (src/seo/page-data.ts): the world map's backdrop, or a region's
// own map. Written at build from the build's art, never kept in the repository. A palette keeps
// each under a megabyte; full colour made them up to 2 MB.
export async function writeShareImages(
  dist: string,
  out: string,
  entry: AtlasEntry,
  world: WorldViewFile | undefined,
  images: ReadonlySet<string>,
): Promise<void> {
  for (const image of images) {
    const key = posix.basename(image, ".png");
    const manifest = entry.regions.find((region) => region.id === key)?.manifest;
    const backdrop = world?.backdrop.files[0];
    const art: Art =
      manifest !== undefined
        ? await regionArt(dist, manifest)
        : key === WORLD_SHARE && backdrop !== undefined
          ? { input: sharp(join(dist, backdrop)) }
          : undefined;
    if (art === undefined) throw new Error(`No art for the share image ${image}`);
    const file = join(out, image);
    mkdirSync(dirname(file), { recursive: true });
    await art.input
      .resize(SHARE_IMAGE.width, SHARE_IMAGE.height, { fit: "cover" })
      .flatten({ background: BACKGROUND })
      .png({ palette: true, quality: 90, effort: 10 })
      .toFile(file);
  }
}
