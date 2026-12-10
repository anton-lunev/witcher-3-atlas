// No browser import: the unit tests run this module in Node.
import i18next from "i18next";
import { pinTypeName, plainGameText, textOf } from "./names.ts";
import type { Feature, LegendFile, StringId, StringsFile, WorldPoint } from "./schema.ts";

// The game's signposts and harbours, whose names the map writes (docs/ui.md §6.8).
export const PLACE_PIN_TYPES: ReadonlySet<string> = new Set(["RoadSign", "Harbor"]);
// A settlement, named by its notice board, wins over a nearer signpost or harbour, so a merchant
// by a town gate is in the town (docs/ui.md §6.8).
const PLACE_RANKS = [
  { pinTypes: new Set(["NoticeBoard"]), metres: 250 },
  { pinTypes: PLACE_PIN_TYPES, metres: 600 },
] as const;

export interface NamedPlace {
  readonly x: number;
  readonly y: number;
  readonly name: string;
  readonly rank: number;
}

// A board named "Mulbrydale notice board" names its village "Mulbrydale"; the kind comes from the
// legend, so the rule holds in any language.
export function boardVillage(
  name: string | undefined,
  kind: string | undefined,
): string | undefined {
  if (name === undefined || kind === undefined || kind === "") return name;
  const at = name.toLocaleLowerCase().indexOf(kind.toLocaleLowerCase());
  if (at === -1) return name;
  const village = `${name.slice(0, at)} ${name.slice(at + kind.length)}`
    .replace(/\s+/g, " ")
    .replace(/^[\s.,]+|[\s.,]+$/g, "");
  return village === "" ? undefined : village;
}

const placesByFeatures = new WeakMap<
  ReadonlyArray<Feature>,
  WeakMap<StringsFile, ReadonlyArray<NamedPlace>>
>();

export function namedPlaces(
  features: ReadonlyArray<Feature>,
  strings: StringsFile | undefined,
  legend: LegendFile | undefined,
): ReadonlyArray<NamedPlace> {
  if (strings === undefined) return [];
  let byStrings = placesByFeatures.get(features);
  if (byStrings === undefined) {
    byStrings = new WeakMap();
    placesByFeatures.set(features, byStrings);
  }
  const known = byStrings.get(strings);
  if (known !== undefined) return known;
  const boardKind = pinTypeName("NoticeBoard", strings, legend);
  const places = features.flatMap((feature) => {
    const rank = PLACE_RANKS.findIndex((row) => row.pinTypes.has(feature.pinType));
    const text = rank === -1 ? undefined : textOf(strings, feature.nameStringId);
    const name =
      text === undefined
        ? undefined
        : feature.pinType === "NoticeBoard"
          ? boardVillage(plainGameText(text), boardKind)
          : plainGameText(text);
    return name === undefined ? [] : [{ x: feature.position.x, y: feature.position.y, name, rank }];
  });
  byStrings.set(strings, places);
  return places;
}

export function nearestPlace(
  places: ReadonlyArray<NamedPlace>,
  position: WorldPoint | undefined,
): string | undefined {
  if (position === undefined) return undefined;
  for (const [rank, { metres }] of PLACE_RANKS.entries()) {
    let best: NamedPlace | undefined;
    let distance = metres ** 2;
    for (const place of places) {
      if (place.rank !== rank) continue;
      const squared = (place.x - position.x) ** 2 + (place.y - position.y) ** 2;
      if (squared <= distance) {
        best = place;
        distance = squared;
      }
    }
    if (best !== undefined) return best.name;
  }
  return undefined;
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
// "Blacksmith, Lindenvale"; a notice board's own name is its village, "Notice board, Mulbrydale"
// (docs/ui.md §6.8).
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
    const at = boardVillage(props.name, kind) ?? place;
    return at === undefined ? kind : titleAt(kind, at);
  }
  const name = ownName(props.name, props.nameStringId, kind, props.shared);
  return place === undefined || place === name ? name : titleAt(name, place);
}

const titleAt = (name: string, place: string): string =>
  i18next.t("feature.titleAt", { name, place });
