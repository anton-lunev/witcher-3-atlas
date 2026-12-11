// No browser import: the unit tests run this module in Node.
import { plainGameText, textOf } from "../data/names.ts";
import type {
  FeatureId,
  GwentCard,
  GwentCardId,
  GwentFaction,
  GwentFile,
  RegionId,
  SearchFile,
  SearchQuest,
  SearchSpot,
  StringsFile,
} from "../data/schema.ts";

// The deck builder's order of the decks, the neutral cards last (docs/ui.md §6.21).
export const FACTION_ORDER: ReadonlyArray<GwentFaction> = [
  "NorthernRealms",
  "Nilfgaard",
  "Scoiatael",
  "Monsters",
  "Skellige",
  "Neutral",
];

export interface ChecklistGroup {
  readonly faction: GwentFaction;
  readonly cards: ReadonlyArray<GwentCard>;
  readonly owned: number;
}

// Every card by deck, in the game's own numbering, with how many of each deck are owned.
export function checklistGroups(
  gwent: GwentFile,
  owned: (card: GwentCardId) => boolean,
): ReadonlyArray<ChecklistGroup> {
  return FACTION_ORDER.flatMap((faction) => {
    const cards = gwent.cards
      .filter((card) => card.faction === faction)
      .toSorted((one, other) => one.index - other.index);
    if (cards.length === 0) return [];
    return [{ faction, cards, owned: cards.filter((card) => owned(card.id)).length }];
  });
}

// The game's card names break a leader's title with <br>, which a list shows as a space.
export function cardName(card: GwentCard, strings: StringsFile | undefined): string {
  const text = textOf(strings, card.nameStringId);
  return text === undefined ? card.id : plainGameText(text.replaceAll("<br>", " ")).trim();
}

// Two cards of one name, such as the two Ballistae, are numbered in the game's order, so each
// control keeps a name of its own.
export function cardLabels(
  cards: ReadonlyArray<GwentCard>,
  nameOf: (card: GwentCard) => string,
  numbered: (name: string, number: number) => string,
): ReadonlyMap<GwentCardId, string> {
  const byName = new Map<string, Array<GwentCard>>();
  for (const card of cards.toSorted((one, other) => one.index - other.index)) {
    const name = nameOf(card);
    byName.set(name, [...(byName.get(name) ?? []), card]);
  }
  const labels = new Map<GwentCardId, string>();
  for (const [name, same] of byName) {
    same.forEach((card, at) =>
      labels.set(card.id, same.length < 2 ? name : numbered(name, at + 1)),
    );
  }
  return labels;
}

// card_sources.csv marks with "Random" exactly the cards GiveMerchantRandomGwintCardToPlayerQuest
// draws from (docs/data-sources.md, Search index).
export const isRandomCard = (card: GwentCard): boolean =>
  card.origins.some(({ area }) => area === "Random");

export type SourceKind = "won" | "sold" | "found" | "quest" | "random";

// How a card is had, from its own sources, for a row's second line.
export function sourceKinds(card: GwentCard): ReadonlyArray<SourceKind> {
  const tags = new Set(card.sources.map((source) => source._tag));
  const kinds: Array<SourceKind> = [];
  if (tags.has("Won")) kinds.push("won");
  if (tags.has("Stock")) kinds.push("sold");
  if (tags.has("Container")) kinds.push("found");
  if (tags.has("Quest")) kinds.push("quest");
  if (isRandomCard(card)) kinds.push("random");
  return kinds;
}

export type PlaceKind = Exclude<SourceKind, "quest">;

export interface CardPlace {
  readonly spot: SearchSpot;
  readonly region: RegionId;
  // Every way this place gives the card, such as a merchant who sells it and gives it for a win.
  readonly kinds: ReadonlyArray<PlaceKind>;
}

export interface CardPlaces {
  readonly places: ReadonlyArray<CardPlace>;
  readonly quests: ReadonlyArray<SearchQuest & { readonly regionId: RegionId }>;
}

const NO_PLACES: CardPlaces = { places: [], quests: [] };

// The places that give the card, from the search index, which resolves players, merchants and
// containers to a region and a point; a random card adds every player whose win may give one.
export function cardPlaces(
  card: GwentCard | undefined,
  search: SearchFile | undefined,
): CardPlaces {
  if (card === undefined || search === undefined) return NO_PLACES;
  const entry = search.cards.find((each) => each.card === card.id);
  const kinds = new Map<number, Array<PlaceKind>>();
  const add = (kind: PlaceKind, at: ReadonlyArray<number>) => {
    for (const index of at) kinds.set(index, [...(kinds.get(index) ?? []), kind]);
  };
  add("won", entry?.won ?? []);
  add("sold", entry?.sold ?? []);
  add("found", entry?.found ?? []);
  if (isRandomCard(card)) add("random", search.random);
  const places = [...kinds].flatMap(([index, each]) => {
    const spot = search.spots[index];
    const region = spot === undefined ? undefined : search.regions[spot.region];
    return spot === undefined || region === undefined ? [] : [{ spot, region, kinds: each }];
  });
  const quests = (entry?.quests ?? []).flatMap((index) => {
    const quest = search.quests[index];
    const regionId = quest === undefined ? undefined : search.regions[quest.region];
    return quest === undefined || regionId === undefined ? [] : [{ ...quest, regionId }];
  });
  return { places, quests };
}

// The other regions with places, in the atlas's order, and how many each has.
export function otherRegions(
  places: ReadonlyArray<CardPlace>,
  here: RegionId,
  order: ReadonlyArray<RegionId>,
): ReadonlyArray<{ readonly region: RegionId; readonly count: number }> {
  return order.flatMap((region) => {
    if (region === here) return [];
    const count = places.filter((place) => place.region === region).length;
    return count === 0 ? [] : [{ region, count }];
  });
}

// A merchant's phases share its base ID, so any phase of a place's merchant is that place.
const baseOf = (sel: string): string => sel.replace(/\/phase\/\d+$/, "");

// The Gwent player pins that stand at one of these merchants: one character with the merchant.
function pairedPlayers(
  gwent: GwentFile | undefined,
  merchants: ReadonlySet<string>,
): ReadonlyArray<FeatureId> {
  return (gwent?.players ?? []).flatMap((player) =>
    (player.merchants ?? []).flatMap(({ feature, merchant }) =>
      merchants.has(merchant) ? [feature] : [],
    ),
  );
}

// The ids of the region's own pins that stand for these places: their selections, a merchant's
// other phases and the Gwent pins of a merchant who plays.
export function placePinIds(
  places: ReadonlyArray<CardPlace>,
  gwent: GwentFile | undefined,
): ReadonlySet<string> {
  const bases = new Set(places.map(({ spot }) => baseOf(spot.sel)));
  return new Set([...bases, ...places.map(({ spot }) => spot.sel), ...pairedPlayers(gwent, bases)]);
}

// The place a selection stands for, so its card can say how it gives the chosen card.
export function placeOf(
  places: ReadonlyArray<CardPlace>,
  selected: string | undefined,
  gwent: GwentFile | undefined,
): CardPlace | undefined {
  if (selected === undefined) return undefined;
  const base = baseOf(selected);
  return places.find(({ spot }) => {
    const own = baseOf(spot.sel);
    return own === base || pairedPlayers(gwent, new Set([own])).some((id) => id === base);
  });
}
