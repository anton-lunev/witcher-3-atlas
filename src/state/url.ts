import { defaultParseSearch, getRouteApi, useRouter, useRouterState } from "@tanstack/react-router";
import { Option, Schema } from "effect";
import {
  BestiaryId,
  FeatureId,
  FloorId,
  QuestId,
  RegionId,
  StringId,
  type ObjectiveId,
} from "../data/schema.ts";
import { MAP_ITEMS_MAX } from "../items/browse.ts";
import type { Camera } from "../map/camera.ts";

// By ID, not the route object: this file does not import the router, so no cycle forms.
const regionApi = getRouteApi("/$region");
const decodeRegionId = Schema.decodeSync(RegionId);
const itemId = Schema.Finite.check(Schema.isUint32());

// JSON parsing erases the difference between 1, 1.0 and 1e0. Check the spelling before validation.
export function parseAtlasSearch(query: string): Record<string, unknown> {
  const parsed: Record<string, unknown> = defaultParseSearch(query);
  if (parsed["item"] !== undefined || parsed["items"] !== undefined) {
    const raw = new URLSearchParams(query);
    const item = raw.get("item");
    const items = raw.get("items");
    if (item !== null && !/^(?:0|[1-9]\d*)$/u.test(item)) delete parsed["item"];
    if (items !== null && !/^\s*\[[\d,\s]*\]\s*$/u.test(items)) delete parsed["items"];
  }
  return parsed;
}

// A new param is one entry here plus one line in `parseRegionSearch`; the type check fails until then.
export const SEARCH_FIELDS = {
  x: Schema.Finite,
  y: Schema.Finite,
  res: Schema.Finite.check(Schema.isGreaterThan(0)),
  sel: FeatureId,
  floor: FloorId,
  quest: QuestId,
  // A quest-start pin chosen on the map; never together with `sel`.
  start: QuestId,
  // The item whose sources the map shows, by its name's string ID (docs/ui.md section 6.22). A
  // number, as the router reads a bare `item=1077`; a string would be written quoted.
  item: itemId,
  // The items whose places Show on map draws together, as `item` names one (docs/ui.md section
  // 6.25); never together with `item`.
  items: Schema.Array(itemId).check(Schema.isMinLength(1), Schema.isMaxLength(MAP_ITEMS_MAX)),
  monster: BestiaryId,
  // The entity whose full entry lies open over the map, as `bestiary/griffins`. The address bar
  // shows its own path instead (src/seo/site-rewrite.ts).
  entity: Schema.String.check(Schema.isPattern(/^(?:bestiary|items)\/[a-z0-9]+(?:-[a-z0-9]+)*$/u)),
} as const;

export type RegionSearch = {
  readonly [K in keyof typeof SEARCH_FIELDS]: (typeof SEARCH_FIELDS)[K]["Type"] | undefined;
} & {
  // Retired with the layer switch: an old link still opens, and the next write drops it.
  readonly layer: undefined;
};

export interface RegionHistory {
  // A multi-start quest can have an outdoor marker (null) and markers on different floors.
  readonly startFloor?: FloorId | null | undefined;
  readonly listedItem?: StringId | undefined;
  readonly listedSet?: ReadonlyArray<StringId> | undefined;
  readonly listedEquipped?: boolean | undefined;
  readonly focusedObjective?: ObjectiveId | undefined;
  // Who wrote the URL's floor: a selection (its plan hides with it) or, when absent, the player
  // (docs/ui.md, 6.17, Ruling: a plan follows its selection).
  readonly floorBy?: "selection" | undefined;
  // The floor of a plan the player deselected away; it stays hidden while the view is over it.
  readonly hiddenFloor?: FloorId | undefined;
}

// An open entry's history state: the map under its public address, since two visits to one
// address can cover different selections.
interface EntryView {
  readonly session: number;
  readonly entity: string;
  readonly mapHref: string;
  // Opened over the map by this visit, so closing it steps back.
  readonly pushed: boolean;
}

// History state survives reload, while this document's time origin does not.
export const liveEntryView = (
  view: EntryView | undefined,
  entity: string | undefined,
): EntryView | undefined =>
  view?.session === performance.timeOrigin && view.entity === entity ? view : undefined;

interface SearchWriteOptions {
  readonly replace?: boolean;
  readonly state?: RegionHistory;
}

declare module "@tanstack/react-router" {
  interface HistoryState {
    readonly atlasRegion?: RegionHistory;
    readonly atlasEntry?: EntryView | undefined;
  }
}

const pick = <S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  value: unknown,
): S["Type"] | undefined =>
  value === undefined ? undefined : Option.getOrUndefined(Schema.decodeOption(schema)(value));

// Every key is present. TanStack Router lays this over the raw search, so a missing key would keep its raw value.
export function parseRegionSearch(input: Record<string, unknown>): RegionSearch {
  const sel = pick(SEARCH_FIELDS.sel, input["sel"]);
  const item = pick(SEARCH_FIELDS.item, input["item"]);
  return {
    x: pick(SEARCH_FIELDS.x, input["x"]),
    y: pick(SEARCH_FIELDS.y, input["y"]),
    res: pick(SEARCH_FIELDS.res, input["res"]),
    sel,
    floor: pick(SEARCH_FIELDS.floor, input["floor"]),
    quest: pick(SEARCH_FIELDS.quest, input["quest"]),
    start: sel === undefined ? pick(SEARCH_FIELDS.start, input["start"]) : undefined,
    item,
    items: item === undefined ? pick(SEARCH_FIELDS.items, input["items"]) : undefined,
    monster: pick(SEARCH_FIELDS.monster, input["monster"]),
    entity: pick(SEARCH_FIELDS.entity, input["entity"]),
    layer: undefined,
  };
}

// A pin and a quest start are never selected together: choosing one drops the other.
export function oneSelection(patch: Partial<RegionSearch>): Partial<RegionSearch> {
  if (patch.sel !== undefined) return { ...patch, start: undefined };
  if (patch.start !== undefined) return { ...patch, sel: undefined };
  return patch;
}

const decodeStringId = Schema.decodeSync(StringId);
export const itemOf = (search: Pick<RegionSearch, "item">): StringId | undefined =>
  search.item === undefined ? undefined : decodeStringId(String(search.item));
export const itemParam = (name: StringId): number | undefined => {
  const id = Number(name);
  return String(id) === name ? pick(itemId, id) : undefined;
};
export const itemsParam = (names: ReadonlyArray<StringId>) =>
  pick(SEARCH_FIELDS.items, names.map(itemParam));
export const itemsOf = (search: Pick<RegionSearch, "items">): ReadonlyArray<StringId> | undefined =>
  search.items?.map((name) => decodeStringId(String(name)));

// The search without the camera: the page reads this, so a camera write renders only the map.
export type PlaceSearch = Omit<RegionSearch, "x" | "y" | "res">;

export function cameraOf(search: Pick<RegionSearch, "x" | "y" | "res">): Camera | undefined {
  const { x, y, res } = search;
  return x === undefined || y === undefined || res === undefined ? undefined : { x, y, res };
}

export function useRegionParam(): RegionId {
  return decodeRegionId(regionApi.useParams().region);
}

// The URL's camera, for the few parts that follow it. The router compares selections by reference,
// so each key is selected alone, here and in `useRegionSearch`: a camera write renders no more.
export function useRegionCamera(): Camera | undefined {
  return cameraOf({
    x: regionApi.useSearch({ select: (search) => search.x }),
    y: regionApi.useSearch({ select: (search) => search.y }),
    res: regionApi.useSearch({ select: (search) => search.res }),
  });
}

// Whether the URL has a camera: it changes once, when the map writes its first.
export function useHasCamera(): boolean {
  return regionApi.useSearch({ select: (search) => cameraOf(search) !== undefined });
}

// The URL's camera when an event asks, without following it.
export function useReadCamera(): () => Camera | undefined {
  const router = useRouter();
  return () => cameraOf(parseRegionSearch(router.state.location.search));
}

// Each parse makes a new array, so the page selects the list as text and gets one array per text.
const itemLists = new Map<string, ReadonlyArray<number>>();
function sameItems(text: string | undefined): ReadonlyArray<number> | undefined {
  if (text === undefined) return undefined;
  const known = itemLists.get(text);
  if (known !== undefined) return known;
  const list = text.split(",").map(Number);
  itemLists.clear();
  itemLists.set(text, list);
  return list;
}

// A key set to `undefined` leaves the URL. A new history entry unless `replace` is set.
export function useRegionSearch(): {
  readonly search: PlaceSearch;
  readonly historyState: RegionHistory | undefined;
  readonly setSearch: (patch: Partial<RegionSearch>, options?: SearchWriteOptions) => void;
  // The same write, for a caller that acts once the URL has it.
  readonly writeSearch: (
    patch: Partial<RegionSearch>,
    options?: SearchWriteOptions,
  ) => Promise<void>;
} {
  const search: PlaceSearch = {
    sel: regionApi.useSearch({ select: (search) => search.sel }),
    floor: regionApi.useSearch({ select: (search) => search.floor }),
    quest: regionApi.useSearch({ select: (search) => search.quest }),
    start: regionApi.useSearch({ select: (search) => search.start }),
    item: regionApi.useSearch({ select: (search) => search.item }),
    items: sameItems(regionApi.useSearch({ select: (search) => search.items?.join(",") })),
    monster: regionApi.useSearch({ select: (search) => search.monster }),
    entity: regionApi.useSearch({ select: (search) => search.entity }),
    layer: undefined,
  };
  const navigate = regionApi.useNavigate();
  const region = useRegionParam();
  const router = useRouter();
  // Every write spreads a new state object, a camera write too, so each key is selected alone.
  const historyState: RegionHistory = {
    startFloor: useRouterState({
      select: ({ location }) => location.state.atlasRegion?.startFloor,
    }),
    listedItem: useRouterState({
      select: ({ location }) => location.state.atlasRegion?.listedItem,
    }),
    listedSet: useRouterState({ select: ({ location }) => location.state.atlasRegion?.listedSet }),
    listedEquipped: useRouterState({
      select: ({ location }) => location.state.atlasRegion?.listedEquipped,
    }),
    focusedObjective: useRouterState({
      select: ({ location }) => location.state.atlasRegion?.focusedObjective,
    }),
    floorBy: useRouterState({ select: ({ location }) => location.state.atlasRegion?.floorBy }),
    hiddenFloor: useRouterState({
      select: ({ location }) => location.state.atlasRegion?.hiddenFloor,
    }),
  };

  const navigateSearch = (patch: Partial<RegionSearch>, options?: SearchWriteOptions) => {
    // TanStack resolves search before state, including earlier writes in the same tick.
    let nextSearch: RegionSearch | undefined;
    const replace = options?.replace ?? false;
    return navigate({
      search: (prev) => {
        nextSearch = parseRegionSearch({ ...prev, ...oneSelection(patch) });
        return nextSearch;
      },
      replace,
      state: (prev) => {
        let atlasEntry: EntryView | undefined;
        if (nextSearch?.entity !== undefined)
          atlasEntry = {
            session: performance.timeOrigin,
            entity: nextSearch.entity,
            mapHref: `/${region}${router.options.stringifySearch(nextSearch)}`,
            pushed:
              (patch.entity !== undefined && !replace) ||
              liveEntryView(prev.atlasEntry, nextSearch.entity)?.pushed === true,
          };
        return { atlasEntry, atlasRegion: { ...prev.atlasRegion, ...options?.state } };
      },
    });
  };

  return {
    search,
    historyState,
    setSearch: (patch, options) => void navigateSearch(patch, options),
    writeSearch: (patch, options) => navigateSearch(patch, options),
  };
}
