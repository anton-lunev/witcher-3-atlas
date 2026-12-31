import { Schema } from "effect";
import { RegionId } from "./schema.ts";

// The 3D pack of one region (docs/3d-integration.md). Paths are relative to the manifest.
const file = Schema.String.check(Schema.isMinLength(1));
const positive = Schema.Finite.check(Schema.isGreaterThan(0));
const count = Schema.Int.check(Schema.isGreaterThan(0));
const natural = Schema.Natural;

const Sheet = Schema.Struct({ size: count, count: natural, files: Schema.Array(file) });

export const SceneChunk = Schema.Struct({
  id: Schema.String,
  // West, south, east and north edges in overview cells, east and north exclusive.
  cells: Schema.Tuple([natural, natural, natural, natural]),
  file,
  libraries: Schema.Array(natural),
  // Metres from the eye at which the chunk loads; always loaded without it.
  range: Schema.optionalKey(positive),
});
export type SceneChunk = typeof SceneChunk.Type;

export const SceneManifest = Schema.Struct({
  version: Schema.Literal(1),
  region: RegionId,
  world: Schema.Struct({ minX: Schema.Finite, minY: Schema.Finite, size: positive }),
  // The lowest and highest ground or structure, in metres.
  relief: Schema.Struct({ min: Schema.Finite, max: Schema.Finite }),
  overview: Schema.Struct({
    file,
    cells: count,
    heightMin: Schema.Finite,
    heightStep: positive,
    roads: count,
    cover: count,
  }),
  // Rows and columns each refined cell is split into, and the metres of one height unit.
  patches: Schema.Struct({ split: count, step: positive }),
  // One level for the region, or `grid` when the overview file holds a level per grid point.
  water: Schema.optionalKey(
    Schema.Union([
      Schema.Struct({ level: Schema.Finite }),
      Schema.Struct({ grid: Schema.Literal(true) }),
    ]),
  ),
  ground: file,
  surfaces: file,
  materials: Schema.Struct({
    roof: Sheet,
    facade: Sheet,
    prop: Sheet,
    // How the roof sheet is lit and the band of the texture that shows through its holes.
    roofTint: Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite]),
    roofUnderlay: Schema.optionalKey(Schema.Tuple([Schema.Finite, Schema.Finite])),
  }),
  libraries: Schema.Array(
    Schema.Struct({ file, first: natural, count, preview: Schema.optionalKey(file) }),
  ),
  trees: Schema.optionalKey(
    Schema.Struct({
      file,
      species: Schema.Array(
        Schema.Struct({ name: Schema.String, height: positive, span: positive, step: positive }),
      ),
    }),
  ),
  chunks: Schema.Array(SceneChunk),
  // Placement-only packs. They share the base chunk's footprint without owning any ground.
  details: Schema.optionalKey(
    Schema.Array(Schema.Struct({ ...SceneChunk.fields, tier: Schema.Literals([1, 2]) })),
  ),
});
export type SceneManifest = typeof SceneManifest.Type;
