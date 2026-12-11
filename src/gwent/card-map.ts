// No browser import: the unit tests run this module in Node.
import { Schema } from "effect";
import { memoize } from "effect/Function";
import { containerSymbol } from "../data/catalog.ts";
import {
  WorldPosition,
  type Feature,
  type GwentCard,
  type GwentFile,
  type RegionId,
  type SearchFile,
} from "../data/schema.ts";
import { cardPlaces, placePinIds, type CardPlace, type CardPlaces } from "./checklist.ts";

export interface PlacesHere {
  readonly places: ReadonlyArray<CardPlace>;
  // The region's own pins that stand for these places, which leave the normal layers.
  readonly ids: ReadonlySet<string>;
  readonly points: ReadonlyArray<readonly [number, number]>;
}

const positionOf = Schema.decodeSync(WorldPosition);
const EMPTY_HERE: PlacesHere = { places: [], ids: new Set(), points: [] };

// Memoized per input, so the map keeps one array, and its pins, while the page re-renders.
const placesOf = memoize((search: SearchFile) =>
  memoize((card: GwentCard) => cardPlaces(card, search)),
);

export const chosenPlaces = (
  card: GwentCard | undefined,
  search: SearchFile | undefined,
): CardPlaces | undefined =>
  card === undefined || search === undefined ? undefined : placesOf(search)(card);

const hereOf = memoize((places: CardPlaces) =>
  memoize((gwent: GwentFile) => {
    const regions = new Map<RegionId, PlacesHere>();
    return (region: RegionId): PlacesHere => {
      const known = regions.get(region);
      if (known !== undefined) return known;
      const here = places.places.filter((place) => place.region === region);
      const made = {
        places: here,
        ids: placePinIds(here, gwent),
        points: here.flatMap(({ spot }) =>
          spot.x === undefined || spot.y === undefined ? [] : [[spot.x, spot.y] as const],
        ),
      };
      regions.set(region, made);
      return made;
    };
  }),
);

export const placesHere = (
  places: CardPlaces | undefined,
  gwent: GwentFile | undefined,
  region: RegionId,
): PlacesHere =>
  places === undefined || gwent === undefined ? EMPTY_HERE : hereOf(places)(gwent)(region);

const withoutIds = memoize((pins: ReadonlyArray<Feature>) =>
  memoize((ids: ReadonlySet<string>) =>
    ids.size === 0 ? pins : pins.filter((pin) => !ids.has(pin.id)),
  ),
);

export const pinsWithout = (
  pins: ReadonlyArray<Feature>,
  ids: ReadonlySet<string>,
): ReadonlyArray<Feature> => withoutIds(pins)(ids);

// A place drawn by its own pin where the region has one, else a pin made from its search spot.
const sourcePinsOf = memoize((here: PlacesHere) =>
  memoize((pins: ReadonlyArray<Feature>) => {
    const byId = new Map(pins.map((pin) => [pin.id, pin]));
    return here.places.flatMap(({ spot }): ReadonlyArray<Feature> => {
      const own = byId.get(spot.sel);
      if (own !== undefined) return [own];
      if (spot.x === undefined || spot.y === undefined || spot._tag === "Herb") return [];
      return [
        {
          id: spot.sel,
          kind: "card-source",
          pinType: spot._tag === "Container" ? containerSymbol(spot.kind) : spot.pinType,
          position: positionOf({ x: spot.x, y: spot.y, z: 0 }),
          sourceTag: "",
          expansion: "base",
          source: { bundle: "", depotPath: "", recordIndex: 0, contentHash: "" },
          ...(spot.name === undefined ? {} : { nameStringId: spot.name }),
          ...(spot.floor === undefined ? {} : { floorId: spot.floor }),
        },
      ];
    });
  }),
);

export const sourcePins = (
  here: PlacesHere,
  pins: ReadonlyArray<Feature>,
): ReadonlyArray<Feature> => sourcePinsOf(here)(pins);
