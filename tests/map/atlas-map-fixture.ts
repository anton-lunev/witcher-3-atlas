import { Schema } from "effect";
import type { LoadedRegion } from "../../src/data/atlas-data.ts";
import { RegionManifest } from "../../src/data/schema.ts";
import { layerOf, LEVELS, manifestOf, NO_ARTWORK, POINT_BOUNDS } from "../serve.ts";

export const regionOf = (
  layers: ReadonlyArray<unknown>,
  bounds?: typeof POINT_BOUNDS,
): LoadedRegion => ({
  baseUrl: "/data/regions/fixture-land/",
  manifest: Schema.decodeUnknownSync(RegionManifest)(manifestOf("fixture-land", layers, bounds)),
});
export const BOTH = regionOf([layerOf("regional"), layerOf("outdoor")]);
export const NONE = regionOf(NO_ARTWORK);
export const POINT = regionOf(NO_ARTWORK, POINT_BOUNDS);

// A minimap with one finer level than the regional art, 2 m per pixel, over all four cells.
export const FINER_LAYERS = [
  layerOf("regional"),
  {
    ...layerOf("outdoor"),
    resolutions: [8, 4, 2],
    levels: [...LEVELS, { z: 2, minX: 0, maxX: 3, minY: 0, maxY: 3, absent: [] }],
  },
];
export const FINER = regionOf(FINER_LAYERS);
