import {
  getRouteApi,
  useRouter,
  useRouterState,
  type HistoryLocation,
} from "@tanstack/react-router";
import { Option, Schema } from "effect";
import { useRef } from "react";
import { FeatureId, FloorId, QuestId, RegionId, type ObjectiveId } from "../data/schema.ts";
import type { Camera } from "../map/camera.ts";

// By ID, not the route object: this file does not import the router, so no cycle forms.
const regionApi = getRouteApi("/$region");
const decodeRegionId = Schema.decodeSync(RegionId);

// A new param is one entry here plus one line in `parseRegionSearch`; the type check fails until then.
export const SEARCH_FIELDS = {
  x: Schema.Finite,
  y: Schema.Finite,
  res: Schema.Finite.check(Schema.isGreaterThan(0)),
  sel: FeatureId,
  floor: FloorId,
  quest: QuestId,
} as const;

export type RegionSearch = {
  readonly [K in keyof typeof SEARCH_FIELDS]: (typeof SEARCH_FIELDS)[K]["Type"] | undefined;
} & {
  // Retired with the layer switch: an old link still opens, and the next write drops it.
  readonly layer: undefined;
};

interface RegionHistory {
  readonly floorOpened?: boolean | undefined;
  readonly focusedObjective?: ObjectiveId | undefined;
}

interface SearchWriteOptions {
  readonly replace?: boolean;
  readonly state?: RegionHistory;
}

declare module "@tanstack/react-router" {
  interface HistoryState {
    readonly atlasRegion?: RegionHistory;
  }
}

const pick = <S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  value: unknown,
): S["Type"] | undefined => Option.getOrUndefined(Schema.decodeUnknownOption(schema)(value));

// Every key is present. TanStack Router lays this over the raw search, so a missing key would keep its raw value.
export function parseRegionSearch(input: Record<string, unknown>): RegionSearch {
  return {
    x: pick(SEARCH_FIELDS.x, input["x"]),
    y: pick(SEARCH_FIELDS.y, input["y"]),
    res: pick(SEARCH_FIELDS.res, input["res"]),
    sel: pick(SEARCH_FIELDS.sel, input["sel"]),
    floor: pick(SEARCH_FIELDS.floor, input["floor"]),
    quest: pick(SEARCH_FIELDS.quest, input["quest"]),
    layer: undefined,
  };
}

export function cameraOf(search: RegionSearch): Camera | undefined {
  const { x, y, res } = search;
  return x === undefined || y === undefined || res === undefined ? undefined : { x, y, res };
}

export function useRegionParam(): RegionId {
  return decodeRegionId(regionApi.useParams().region);
}

// A key set to `undefined` leaves the URL. A new history entry unless `replace` is set.
export function useRegionSearch(): {
  readonly search: RegionSearch;
  readonly historyState: RegionHistory | undefined;
  readonly setSearch: (patch: Partial<RegionSearch>, options?: SearchWriteOptions) => void;
  // The same write, for a caller that acts once the URL has it.
  readonly writeSearch: (
    patch: Partial<RegionSearch>,
    options?: SearchWriteOptions,
  ) => Promise<void>;
  readonly openFloor: (floor: FloorId, feature?: FeatureId) => void;
  readonly closeFloor: () => void;
} {
  const search = regionApi.useSearch();
  const navigate = regionApi.useNavigate();
  const { history } = useRouter();
  const historyState = useRouterState({ select: ({ location }) => location.state.atlasRegion });
  const closingFloor = useRef<HistoryLocation>(undefined);

  const navigateSearch = (patch: Partial<RegionSearch>, options?: SearchWriteOptions) =>
    navigate({
      // Parsing writes keys in SEARCH_FIELDS order, however the URL got here.
      search: (prev) => parseRegionSearch({ ...prev, ...patch }),
      replace: options?.replace ?? false,
      state: (prev) => ({ atlasRegion: { ...prev.atlasRegion, ...options?.state } }),
    });

  async function openFloor(floor: FloorId, feature?: FeatureId): Promise<void> {
    const { pathname } = history.location;
    // TanStack batches writes in the same microtask, so let the selection replace commit first.
    if (feature !== undefined) await navigateSearch({ sel: feature }, { replace: true });
    if (history.location.pathname === pathname) {
      await navigateSearch({ floor }, { state: { floorOpened: true } });
    }
  }

  return {
    search,
    historyState,
    setSearch: (patch, options) => void navigateSearch(patch, options),
    writeSearch: (patch, options) => navigateSearch(patch, options),
    openFloor: (floor, feature) => void openFloor(floor, feature),
    closeFloor: () => {
      const { location } = history;
      // Back leaves the old location current until popstate arrives.
      if (closingFloor.current === location) return;
      closingFloor.current = location;
      if (location.state.atlasRegion?.floorOpened) history.back();
      else void navigateSearch({ floor: undefined }, { replace: true });
    },
  };
}
