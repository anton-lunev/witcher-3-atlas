// No browser import: the unit tests run this module in Node.
import i18next from "i18next";
import { pinTypeName, plainGameText, textOf } from "./names.ts";
import type { Feature, LegendFile, StringId, StringsFile, WorldPoint } from "./schema.ts";

// The game's signposts and harbours, whose names the map writes (docs/ui.md §6.8).
export const PLACE_PIN_TYPES: ReadonlySet<string> = new Set(["RoadSign", "Harbor"]);
// Past this a place's name would mislead more than help (docs/ui.md §6.8).
const NEAREST_PLACE_METRES = 600;
// Nearer the signpost than an eighth of its way to the board, a pin stands at it (docs/ui.md §6.8).
const AT_SIGNPOST_SHARE = 8;

export interface NamedPlace {
  readonly x: number;
  readonly y: number;
  readonly name: string;
  // A settlement, named by its notice board, else a signpost or harbour.
  readonly settlement: boolean;
}

export interface NamedPlaces {
  readonly places: ReadonlyArray<NamedPlace>;
  readonly boards: ReadonlyArray<NamedPlace>;
  // How far apart the region's named places usually are: the median distance from a signpost or
  // harbour to the nearest one of another name.
  readonly spacing: number;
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

const NO_PLACES: NamedPlaces = { places: [], boards: [], spacing: 0 };
const placesByFeatures = new WeakMap<
  ReadonlyArray<Feature>,
  WeakMap<StringsFile, WeakMap<LegendFile, NamedPlaces>>
>();

const distance = (a: { readonly x: number; readonly y: number }, b: typeof a): number =>
  Math.hypot(a.x - b.x, a.y - b.y);

// Cached per legend too: the legend's board kind changes the names (docs/ui.md §6.8).
export function namedPlaces(
  features: ReadonlyArray<Feature>,
  strings: StringsFile | undefined,
  legend: LegendFile | undefined,
): NamedPlaces {
  if (strings === undefined) return NO_PLACES;
  if (legend === undefined) return placesOf(features, strings, undefined);
  let byStrings = placesByFeatures.get(features);
  if (byStrings === undefined) {
    byStrings = new WeakMap();
    placesByFeatures.set(features, byStrings);
  }
  let byLegend = byStrings.get(strings);
  if (byLegend === undefined) {
    byLegend = new WeakMap();
    byStrings.set(strings, byLegend);
  }
  const known = byLegend.get(legend);
  if (known !== undefined) return known;
  const places = placesOf(features, strings, legend);
  byLegend.set(legend, places);
  return places;
}

function placesOf(
  features: ReadonlyArray<Feature>,
  strings: StringsFile,
  legend: LegendFile | undefined,
): NamedPlaces {
  const boardKind = pinTypeName("NoticeBoard", strings, legend);
  const places: Array<NamedPlace> = [];
  const boards: Array<NamedPlace> = [];
  const signposts: Array<NamedPlace> = [];
  for (const feature of features) {
    const settlement = feature.pinType === "NoticeBoard";
    if (!settlement && !PLACE_PIN_TYPES.has(feature.pinType)) continue;
    const text = textOf(strings, feature.nameStringId);
    if (text === undefined) continue;
    const name = settlement ? boardVillage(plainGameText(text), boardKind) : plainGameText(text);
    if (name === undefined) continue;
    const place: NamedPlace = { x: feature.position.x, y: feature.position.y, name, settlement };
    places.push(place);
    if (settlement) boards.push(place);
    else signposts.push(place);
  }
  const gaps: Array<number> = [];
  for (let i = 0; i < signposts.length; i++) {
    const place = signposts[i]!;
    let nearestSq = Number.POSITIVE_INFINITY;
    for (let j = 0; j < signposts.length; j++) {
      const other = signposts[j]!;
      if (other.name === place.name) continue;
      const dx = place.x - other.x;
      const dy = place.y - other.y;
      const sq = dx * dx + dy * dy;
      if (sq < nearestSq) nearestSq = sq;
    }
    if (Number.isFinite(nearestSq)) gaps.push(Math.sqrt(nearestSq));
  }
  gaps.sort((a, b) => a - b);
  return {
    places,
    boards,
    spacing: gaps.length === 0 ? 0 : (gaps[Math.floor((gaps.length - 1) / 2)] ?? 0),
  };
}

// The nearest named place; a signpost gives way to its town's board when the pin stands inside
// the town: the signpost is near its board, as named places go, and the pin is on the board's
// side of it, not at it (docs/ui.md §6.8).
export function nearestPlace(
  named: NamedPlaces,
  position: WorldPoint | undefined,
): string | undefined {
  if (position === undefined) return undefined;
  let nearest: NamedPlace | undefined;
  let nearestDistance = NEAREST_PLACE_METRES;
  for (const place of named.places) {
    const away = distance(place, position);
    if (away <= nearestDistance) {
      nearest = place;
      nearestDistance = away;
    }
  }
  if (nearest === undefined || nearest.settlement) return nearest?.name;
  const signpost = nearest;
  const toBoards = named.boards.map((board) => distance(board, signpost));
  const ownBoard = Math.min(...toBoards);
  if (!(ownBoard <= named.spacing)) return signpost.name;
  let town: NamedPlace | undefined;
  let townDistance = Number.POSITIVE_INFINITY;
  for (const [index, board] of named.boards.entries()) {
    const boardToSignpost = toBoards[index] ?? Number.POSITIVE_INFINITY;
    const away = distance(board, position);
    // The signpost's own board, give or take the pin's own step from the signpost.
    const owns = boardToSignpost <= ownBoard + nearestDistance;
    const inside = away < boardToSignpost;
    const atSignpost = nearestDistance * AT_SIGNPOST_SHARE < boardToSignpost;
    if (owns && inside && !atSignpost && away < townDistance) {
      town = board;
      townDistance = away;
    }
  }
  return (town ?? signpost).name;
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
