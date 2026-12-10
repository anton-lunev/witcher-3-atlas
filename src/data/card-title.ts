// No browser import: the unit tests run this module in Node.
import i18next from "i18next";
import { plainGameText, textOf } from "./names.ts";
import type { Feature, StringId, StringsFile, WorldPoint } from "./schema.ts";

// The game's named places: its signposts and harbours, whose names the map writes (docs/ui.md §6.8).
export const PLACE_PIN_TYPES: ReadonlySet<string> = new Set(["RoadSign", "Harbor"]);
// Past this a place's name would mislead more than help (docs/ui.md §6.8).
const NEAREST_PLACE_METRES = 600;

export interface NamedPlace {
  readonly x: number;
  readonly y: number;
  readonly name: string;
}

const placesByFeatures = new WeakMap<
  ReadonlyArray<Feature>,
  WeakMap<StringsFile, ReadonlyArray<NamedPlace>>
>();

export function namedPlaces(
  features: ReadonlyArray<Feature>,
  strings: StringsFile | undefined,
): ReadonlyArray<NamedPlace> {
  if (strings === undefined) return [];
  let byStrings = placesByFeatures.get(features);
  if (byStrings === undefined) {
    byStrings = new WeakMap();
    placesByFeatures.set(features, byStrings);
  }
  const known = byStrings.get(strings);
  if (known !== undefined) return known;
  const places = features.flatMap((feature) => {
    const text = PLACE_PIN_TYPES.has(feature.pinType)
      ? textOf(strings, feature.nameStringId)
      : undefined;
    return text === undefined
      ? []
      : [{ x: feature.position.x, y: feature.position.y, name: plainGameText(text) }];
  });
  byStrings.set(strings, places);
  return places;
}

export function nearestPlace(
  places: ReadonlyArray<NamedPlace>,
  position: WorldPoint | undefined,
): string | undefined {
  if (position === undefined) return undefined;
  let best: NamedPlace | undefined;
  let distance = NEAREST_PLACE_METRES ** 2;
  for (const place of places) {
    const squared = (place.x - position.x) ** 2 + (place.y - position.y) ** 2;
    if (squared <= distance) {
      best = place;
      distance = squared;
    }
  }
  return best?.name;
}

// A character's own name where only one of the game's characters carries it, else its kind:
// "Merchant" names dozens of people, so a card says "Blacksmith" (docs/ui.md §6.8).
function ownName(
  name: string | undefined,
  nameStringId: StringId | undefined,
  kind: string,
  shared: ReadonlyArray<StringId> | undefined,
): string {
  return name === undefined ||
    name === kind ||
    (nameStringId !== undefined && shared?.includes(nameStringId) === true)
    ? kind
    : name;
}

// A card's title: a place pin's own name; else its kind or own name and the nearest place, as
// "Blacksmith, Lindenvale"; a notice board's own name is its village (docs/ui.md §6.8).
export function cardTitle(props: {
  readonly label: string;
  readonly pinType: string | undefined;
  readonly kind: string | undefined;
  readonly name: string | undefined;
  readonly nameStringId: StringId | undefined;
  readonly shared: ReadonlyArray<StringId> | undefined;
  readonly place: string | undefined;
}): string {
  const { kind, place } = props;
  if (props.pinType !== undefined && PLACE_PIN_TYPES.has(props.pinType)) return props.label;
  if (kind === undefined) return place === undefined ? props.label : titleAt(props.label, place);
  if (props.pinType === "NoticeBoard") {
    const village = props.name;
    if (village?.toLocaleLowerCase().includes(kind.toLocaleLowerCase()) === true) return village;
    const at = village ?? place;
    return at === undefined ? kind : titleAt(kind, at);
  }
  const name = ownName(props.name, props.nameStringId, kind, props.shared);
  return place === undefined || place === name ? name : titleAt(name, place);
}

const titleAt = (name: string, place: string): string =>
  i18next.t("feature.titleAt", { name, place });
