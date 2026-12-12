import type { LoadedRegion } from "../data/atlas-data.ts";
import { isListedTile, tilePath } from "./tile-path.ts";

// Only a complete single-tile overview can stand in for the whole region.
export function firstTile({ manifest, baseUrl }: LoadedRegion): string | undefined {
  const layer = manifest.layers.find((each) => each.kind === "regional");
  if (layer?._tag !== "Available") return undefined;
  const level = layer.levels.find((candidate) => candidate.z === 0);
  if (
    level === undefined ||
    level.minX !== level.maxX ||
    level.minY !== level.maxY ||
    !isListedTile(layer, 0, level.minX, level.minY)
  )
    return undefined;
  return baseUrl + tilePath(layer.urlTemplate, 0, level.minX, level.minY);
}
