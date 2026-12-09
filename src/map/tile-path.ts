import type { TileLevel } from "../data/schema.ts";

// Without OpenLayers: tests and the data checker load this module in Node, where `ol` does not resolve.

/** The path of tile (`z`, `x`, `y`): `urlTemplate` with `{z}`, `{x}` and `{y}` replaced, relative to the region's folder. */
export function tilePath(urlTemplate: string, z: number, x: number, y: number): string {
  return urlTemplate.replace("{z}", `${z}`).replace("{x}", `${x}`).replace("{y}", `${y}`);
}

/**
 * Whether the layer lists tile (`z`, `x`, `y`): it has a level `z`, the cell is
 * inside that level's range, and the cell is not in its absent list. Only a
 * listed tile has a file.
 */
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
