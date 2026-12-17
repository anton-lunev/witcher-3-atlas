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

// A minimap of 128 px tiles at 4, 2 and 1 m per pixel. At 2 m per pixel it is opaque over the whole
// region; at 1 m per pixel its cell 0/3 is missing and its cell 3/3 has transparent pixels, so of the
// regional cells there only 1/0/0 is covered by opaque tiles.
export const COVERED = regionOf([
  layerOf("regional"),
  {
    ...layerOf("outdoor"),
    tileSize: 128,
    resolutions: [4, 2, 1],
    levels: [
      { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [], translucent: [{ x: 0, y: 0 }] },
      { z: 1, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [], translucent: [] },
      {
        z: 2,
        minX: 0,
        maxX: 3,
        minY: 0,
        maxY: 3,
        absent: [{ x: 0, y: 3 }],
        translucent: [{ x: 3, y: 3 }],
      },
    ],
  },
]);
