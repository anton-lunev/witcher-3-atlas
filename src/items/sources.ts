import { catalogFeature, containerSymbol, containerTitle, featureId } from "../data/catalog.ts";
import type { HerbRows } from "../data/catalog.ts";
import { pinTypeLabel, plainGameText, textOf } from "../data/names.ts";
import { Schema } from "effect";
import type { TFunction } from "i18next";
import { memoize } from "effect/Function";
import { firstBy } from "../data/by-id.ts";
import {
  WorldPosition,
  type Feature,
  type ItemIconFile,
  type LegendFile,
  type SearchFile,
  type SearchSpot,
  type StringId,
  type StringsFile,
} from "../data/schema.ts";

const position = Schema.decodeSync(WorldPosition);

// How a place gives the thing, by the list of the search file that names it (docs/data-sources.md,
// Search index): the verb follows the list, never the spot's kind. "random": a player whose win may
// give a random card, for a card of the random list. "may": a pinned container whose random tables
// may give the item, never one that always does.
export type SourceHow = "sold" | "found" | "picked" | "won" | "random" | "may";

export interface Source {
  readonly at: number;
  readonly spot: SearchSpot;
  readonly how: SourceHow;
}

export interface ItemSources {
  readonly kind: "item" | "card";
  readonly name: StringId;
  readonly icon: ItemIconFile | undefined;
  readonly quality: number | undefined;
  readonly sources: ReadonlyArray<Source>;
  // The diagrams and formulae that craft it, as indexes in the file's `items`.
  readonly crafted: ReadonlyArray<number>;
  // The quests that reward it, as indexes in the file's `quests`; only a Gwent card has any.
  readonly quests: ReadonlyArray<number>;
  // The base diagram's name, for a New Game+ diagram the game swaps in where the base is held.
  readonly ngPlusOf?: StringId | undefined;
}

export interface RegionTotal {
  readonly region: number;
  readonly sold: number;
  readonly found: number;
  // Plants, not herb kinds: a kind's spot counts every plant of it in its region.
  readonly picked: number;
  readonly won: number;
  readonly random: number;
  readonly may: number;
}

export const totalOf = (total: RegionTotal): number =>
  total.sold + total.found + total.picked + total.won + total.random + total.may;

const byFile = new WeakMap<SearchFile, Map<StringId, ItemSources>>();

// The item of that name, else the Gwent card of that name: an item line knows only its name.
// Cached per file and name, so the result keeps its identity across renders.
export function findSources(file: SearchFile, name: StringId): ItemSources | undefined {
  const cached = byFile.get(file);
  const known = cached?.get(name);
  if (known !== undefined) return known;
  const found = resolve(file, name);
  // A URL can name any number. Only names from the file belong in its cache.
  if (found !== undefined) {
    if (cached === undefined) byFile.set(file, new Map([[name, found]]));
    else cached.set(name, found);
  }
  return found;
}

export const itemsByName = memoize((items: SearchFile["items"]) =>
  firstBy(items, ({ nameStringId }) => nameStringId),
);
const cardsByName = memoize((cards: SearchFile["cards"]) =>
  firstBy(cards, ({ nameStringId }) => nameStringId),
);

function resolve(file: SearchFile, name: StringId): ItemSources | undefined {
  const listed = (lists: ReadonlyArray<readonly [SourceHow, ReadonlyArray<number>]>) =>
    lists.flatMap(([how, spots]) =>
      spots.flatMap((at) => {
        const spot = file.spots[at];
        return spot === undefined ? [] : [{ at, spot, how }];
      }),
    );
  const item = itemsByName(file.items).get(name);
  if (item !== undefined) {
    return {
      kind: "item",
      name,
      icon: item.icon,
      quality: item.quality,
      sources: listed([
        ["picked", item.picked],
        ["found", item.found],
        ["sold", item.sold],
        ["may", item.mayHold ?? []],
      ]),
      crafted: item.crafted ?? [],
      quests: [],
      ngPlusOf: item.ngPlusOf === undefined ? undefined : file.items[item.ngPlusOf]?.nameStringId,
    };
  }
  const card = cardsByName(file.cards).get(name);
  if (card === undefined) return undefined;
  return {
    kind: "card",
    name,
    icon: card.picture,
    quality: undefined,
    sources: listed([
      ["won", card.won],
      ["found", card.found],
      ["sold", card.sold],
      ["random", card.random === true ? file.random : []],
    ]),
    crafted: [],
    quests: card.quests,
  };
}

// Each region with a source, in the file's order; cached per ItemSources across row renders.
export const regionTotals = memoize((found: ItemSources): ReadonlyArray<RegionTotal> => {
  const totals = new Map<number, Record<SourceHow, number>>();
  for (const { spot, how } of found.sources) {
    const total = totals.get(spot.region) ?? {
      sold: 0,
      found: 0,
      picked: 0,
      won: 0,
      random: 0,
      may: 0,
    };
    totals.set(spot.region, total);
    total[how] += spot._tag === "Herb" ? spot.count : 1;
  }
  return [...totals]
    .toSorted(([one], [other]) => one - other)
    .map(([region, total]) => ({ region, ...total }));
});

// The region with the most sources, the first in the file's order on a tie.
export function busiestRegion(totals: ReadonlyArray<RegionTotal>): number | undefined {
  let best: RegionTotal | undefined;
  for (const total of totals)
    if (best === undefined || totalOf(total) > totalOf(best)) best = total;
  return best?.region;
}

// Where a choice without a page region lands: the item's busiest region, else for an item only a
// craft gives the busiest region of its diagrams' sources, else the busiest region of the quests
// that give it (docs/ui.md 6.22).
export function itemHome(file: SearchFile, found: ItemSources): number | undefined {
  const own = busiestRegion(regionTotals(found));
  if (own !== undefined) return own;
  return craftedHome(file, found) ?? questsHome(file, found);
}

function questsHome(file: SearchFile, found: ItemSources): number | undefined {
  const counts = new Map<number, number>();
  for (const at of found.quests) {
    const region = file.quests[at]?.region;
    if (region !== undefined) counts.set(region, (counts.get(region) ?? 0) + 1);
  }
  let best: number | undefined;
  for (const [region, count] of [...counts].toSorted(([one], [other]) => one - other))
    if (best === undefined || count > (counts.get(best) ?? 0)) best = region;
  return best;
}

function craftedHome(file: SearchFile, found: ItemSources): number | undefined {
  const merged = new Map<number, RegionTotal>();
  for (const at of found.crafted) {
    const diagram = file.items[at];
    const sources = diagram === undefined ? undefined : findSources(file, diagram.nameStringId);
    for (const total of sources === undefined ? [] : regionTotals(sources)) {
      const sum = merged.get(total.region);
      merged.set(
        total.region,
        sum === undefined
          ? total
          : {
              region: total.region,
              sold: sum.sold + total.sold,
              found: sum.found + total.found,
              picked: sum.picked + total.picked,
              won: sum.won + total.won,
              random: sum.random + total.random,
              may: sum.may + total.may,
            },
      );
    }
  }
  return busiestRegion([...merged.values()].toSorted((one, other) => one.region - other.region));
}

export interface PinSources {
  readonly features: ReadonlyArray<Feature>;
  readonly catalog: ReadonlyArray<Feature>;
  readonly herbs: HerbRows;
  readonly spotName: (spot: SearchSpot) => string;
}

// The region's sources as pins: the page's own pin where it has one, every plant of a herb kind,
// and a pin made from the spot for the rest (a merchant's later place, a card's container).
export function sourcePins(
  found: ItemSources,
  region: number,
  from: PinSources,
): ReadonlyArray<Feature> {
  const byId = new Map<string, Feature>();
  for (const pin of from.catalog) byId.set(pin.id, pin);
  for (const pin of from.features) byId.set(pin.id, pin);
  const pins = new Map<string, Feature>();
  for (const { spot } of found.sources) {
    if (spot.region !== region) continue;
    if (spot._tag === "Herb") {
      for (const point of from.herbs.byKind.get(spot.item) ?? []) {
        pins.set(
          point.id,
          catalogFeature(point.id, "Herb", from.spotName(spot), point.position, point.floorId),
        );
      }
      continue;
    }
    const own = byId.get(spot.sel);
    if (own !== undefined) {
      pins.set(own.id, own);
      continue;
    }
    if (spot.x === undefined || spot.y === undefined) continue;
    pins.set(
      spot.sel,
      catalogFeature(
        featureId(spot.sel),
        spot._tag === "Container" ? containerSymbol(spot.kind) : spot.pinType,
        from.spotName(spot),
        position({ x: spot.x, y: spot.y, z: 0 }),
        spot.floor,
      ),
    );
  }
  return [...pins.values()];
}

// A spot's name as search shows it: its own, else its kind's.
export function spotName(
  spot: SearchSpot,
  strings: StringsFile | undefined,
  legend: LegendFile | undefined,
  t?: TFunction,
): string {
  if (spot._tag === "Container") return containerTitle(spot.kind, spot.name, strings, t);
  const own = textOf(strings, spot.name);
  if (own !== undefined) return plainGameText(own);
  return spot._tag === "Herb" ? spot.item : pinTypeLabel(spot.pinType, strings, legend, t);
}

// The last answer while every argument is the same object, so the map's layer keeps its pins.
function lastCall<A extends ReadonlyArray<unknown>, R>(f: (...args: A) => R): (...args: A) => R {
  let last: { readonly args: A; readonly result: R } | undefined;
  return (...args) => {
    if (last !== undefined && args.every((arg, at) => arg === last?.args[at])) return last.result;
    const result = f(...args);
    last = { args, result };
    return result;
  };
}

export const regionSourcePins = lastCall(
  (
    found: ItemSources,
    region: number,
    features: ReadonlyArray<Feature>,
    catalog: ReadonlyArray<Feature>,
    herbs: HerbRows,
    strings: StringsFile | undefined,
    legend: LegendFile | undefined,
  ): ReadonlyArray<Feature> =>
    sourcePins(found, region, {
      features,
      catalog,
      herbs,
      spotName: (spot) => spotName(spot, strings, legend),
    }),
);
