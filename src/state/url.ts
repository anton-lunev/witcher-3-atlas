import { Option, Schema } from "effect";
import { LayerKind } from "../data/schema.ts";
import type { Camera } from "../map/camera.ts";

/**
 * The search params of a region's page, each decoded on its own. A new param
 * is one entry here plus one line in `parseRegionSearch`; the type check fails
 * until that line exists.
 */
export const SEARCH_FIELDS = {
  x: Schema.Finite,
  y: Schema.Finite,
  res: Schema.Finite.check(Schema.isGreaterThan(0)),
  layer: LayerKind,
} as const;

export type RegionSearch = {
  readonly [K in keyof typeof SEARCH_FIELDS]: (typeof SEARCH_FIELDS)[K]["Type"] | undefined;
};

const pick = <S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  value: unknown,
): S["Type"] | undefined => Option.getOrUndefined(Schema.decodeUnknownOption(schema)(value));

/**
 * The region's search params, an absent or invalid one as `undefined`. Every
 * key is present: TanStack Router lays the result over the raw search, so a
 * missing key would keep its raw, invalid value. Never throws.
 */
export function parseRegionSearch(input: Record<string, unknown>): RegionSearch {
  return {
    x: pick(SEARCH_FIELDS.x, input["x"]),
    y: pick(SEARCH_FIELDS.y, input["y"]),
    res: pick(SEARCH_FIELDS.res, input["res"]),
    layer: pick(SEARCH_FIELDS.layer, input["layer"]),
  };
}

/** The camera the search asks for; `undefined` unless `x`, `y` and `res` are all there. */
export function cameraOf(search: RegionSearch): Camera | undefined {
  const { x, y, res } = search;
  return x === undefined || y === undefined || res === undefined ? undefined : { x, y, res };
}
