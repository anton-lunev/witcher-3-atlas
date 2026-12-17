import type { TileLevel } from "../data/schema.ts";

// Without OpenLayers: the Node tests load this module through `tests/extraction/helpers.ts`.

export function tilePath(urlTemplate: string, z: number, x: number, y: number): string {
  return urlTemplate.replace("{z}", `${z}`).replace("{x}", `${x}`).replace("{y}", `${y}`);
}

export function isListedTile(
  layer: { readonly levels: ReadonlyArray<TileLevel> },
  z: number,
  x: number,
  y: number,
): boolean {
  const level = layer.levels.find((candidate) => candidate.z === z);
  return (
    level !== undefined &&
    x >= level.minX &&
    x <= level.maxX &&
    y >= level.minY &&
    y <= level.maxY &&
    !level.absent.some((tile) => tile.x === x && tile.y === y)
  );
}

type Extent = readonly [number, number, number, number];

// Whether opaque tiles of the level fill the extent. Without a translucent list (extracts before
// 2026-12-17) nothing is known to be opaque.
export function opaqueOver(
  layer: {
    readonly origin: { readonly x: number; readonly y: number };
    readonly tileSize: number;
    readonly resolutions: ReadonlyArray<number>;
    readonly levels: ReadonlyArray<TileLevel>;
  },
  z: number,
  [west, south, east, north]: Extent,
): boolean {
  const level = layer.levels.find((candidate) => candidate.z === z);
  const resolution = layer.resolutions[z];
  const translucent = level?.translucent;
  if (translucent === undefined || resolution === undefined) return false;
  const span = layer.tileSize * resolution;
  const minX = Math.floor((west - layer.origin.x) / span);
  const maxX = Math.ceil((east - layer.origin.x) / span) - 1;
  const minY = Math.floor((layer.origin.y - north) / span);
  const maxY = Math.ceil((layer.origin.y - south) / span) - 1;
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      if (!isListedTile(layer, z, x, y) || translucent.some((tile) => tile.x === x && tile.y === y))
        return false;
    }
  }
  return true;
}
