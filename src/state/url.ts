import { getRouteApi } from "@tanstack/react-router";
import { Option, Schema } from "effect";
import { FeatureId, FloorId, LayerKind, QuestId, RegionId } from "../data/schema.ts";
import type { Camera } from "../map/camera.ts";

// By ID, not the route object: this file does not import the router, so no cycle forms.
const regionApi = getRouteApi("/$region");
const decodeRegionId = Schema.decodeSync(RegionId);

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
  sel: FeatureId,
  floor: FloorId,
  quest: QuestId,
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
    sel: pick(SEARCH_FIELDS.sel, input["sel"]),
    floor: pick(SEARCH_FIELDS.floor, input["floor"]),
    quest: pick(SEARCH_FIELDS.quest, input["quest"]),
  };
}

/** The camera the search asks for; `undefined` unless `x`, `y` and `res` are all there. */
export function cameraOf(search: RegionSearch): Camera | undefined {
  const { x, y, res } = search;
  return x === undefined || y === undefined || res === undefined ? undefined : { x, y, res };
}

/** The region of the page; the router types the param as a plain string. */
export function useRegionParam(): RegionId {
  return decodeRegionId(regionApi.useParams().region);
}

/**
 * The region page's search and a function that lays a patch over it. A key set
 * to `undefined` leaves the URL. A new history entry unless `replace` is set.
 */
export function useRegionSearch(): {
  readonly search: RegionSearch;
  readonly setSearch: (
    patch: Partial<RegionSearch>,
    options?: { readonly replace?: boolean },
  ) => void;
} {
  const search = regionApi.useSearch();
  const navigate = regionApi.useNavigate();
  return {
    search,
    setSearch: (patch, options) => {
      void navigate({
        // `prev` holds only the keys the URL has, in its order; parsing the merge
        // writes every key in the order of SEARCH_FIELDS, however the URL got here.
        search: (prev) => parseRegionSearch({ ...prev, ...patch }),
        replace: options?.replace ?? false,
        // The page stays where it is scrolled: on a phone a selection scrolls its card into
        // view, and the router's reset to the top would undo that at the next camera write.
        resetScroll: false,
      });
    },
  };
}
