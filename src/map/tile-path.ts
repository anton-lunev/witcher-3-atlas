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
