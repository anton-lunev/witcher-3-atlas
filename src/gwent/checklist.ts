// No browser import: the unit tests run this module in Node.
import { plainGameText, textOf } from "../data/names.ts";
import { isRandomCard } from "./random.ts";
import type {
  FeatureId,
  GwentCard,
  GwentCardId,
  GwentFaction,
  GwentFile,
  QuestId,
  StringId,
  StringsFile,
} from "../data/schema.ts";
import type { ItemSources } from "../items/sources.ts";

// The deck builder's order of the decks, the neutral cards last (docs/ui.md §6.23).
const FACTION_ORDER: ReadonlyArray<GwentFaction> = [
  "NorthernRealms",
  "Nilfgaard",
  "Scoiatael",
  "Monsters",
  "Skellige",
  "Neutral",
];

interface ChecklistGroup {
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

export type CardRow = "leader" | "close" | "ranged" | "siege" | "agile" | "special" | "weather";

// The deck builder's sorting of a deck: leaders, the three combat rows, agile units, then specials and
// weather (docs/ui.md §6.23). A hero or spy stays in its row.
export const CARD_ROWS: ReadonlyArray<CardRow> = [
  "leader",
  "close",
  "ranged",
  "siege",
  "agile",
  "special",
  "weather",
];

export function cardRow(card: GwentCard): CardRow {
  const is = (type: GwentCard["types"][number]) => card.types.includes(type);
  if (is("Leader")) return "leader";
  if (is("Weather")) return "weather";
  if (!is("Creature")) return "special";
  if (is("Melee") && is("Ranged")) return "agile";
  if (is("Melee")) return "close";
  return is("Ranged") ? "ranged" : "siege";
}

// Only a unit has strength; a leader, special or weather card's `power` is 0 and shows nothing.
export const cardStrength = (card: GwentCard): number | undefined =>
  card.types.includes("Creature") ? card.power : undefined;

// A deck's cards by row, strongest first, then by name, then in the game's order.
export function cardsByRow(
  cards: ReadonlyArray<GwentCard>,
  nameOf: (card: GwentCard) => string,
  language: string,
): ReadonlyArray<{ readonly row: CardRow; readonly cards: ReadonlyArray<GwentCard> }> {
  const collator = new Intl.Collator(language);
  const sorted = cards.toSorted(
    (one, other) =>
      (cardStrength(other) ?? -1) - (cardStrength(one) ?? -1) ||
      collator.compare(nameOf(one), nameOf(other)) ||
      one.index - other.index,
  );
  return CARD_ROWS.flatMap((row) => {
    const inRow = sorted.filter((card) => cardRow(card) === row);
    return inRow.length === 0 ? [] : [{ row, cards: inRow }];
  });
}

// Game text breaks leader names with <br> and ends range labels with it. Both read on one line.
export const gameWord = (
  strings: StringsFile | undefined,
  id: StringId | undefined,
): string | undefined => {
  const text = textOf(strings, id);
  return text === undefined ? undefined : plainGameText(text.replaceAll("<br>", " ")).trim();
};

export function cardName(card: GwentCard, strings: StringsFile | undefined): string {
  return gameWord(strings, card.nameStringId) ?? card.id;
}

export function questTitle(gwent: GwentFile, strings: StringsFile | undefined, quest: QuestId) {
  return textOf(strings, gwent.quests?.find((each) => each.id === quest)?.titleStringId);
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
    const list = byName.get(name);
    if (list === undefined) byName.set(name, [card]);
    else list.push(card);
  }
  const labels = new Map<GwentCardId, string>();
  for (const [name, same] of byName) {
    same.forEach((card, at) =>
      labels.set(card.id, same.length < 2 ? name : numbered(name, at + 1)),
    );
  }
  return labels;
}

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

// A merchant's phases share its base ID, so any phase of a place's merchant is that place.
export const baseOf = (sel: string): string => sel.replace(/\/phase\/\d+$/, "");

// The Gwent player pins that stand at this merchant: one character with the merchant.
const pairedPlayers = (gwent: GwentFile | undefined, merchant: string): ReadonlyArray<FeatureId> =>
  (gwent?.players ?? []).flatMap((player) =>
    (player.merchants ?? []).flatMap((pair) => (pair.merchant === merchant ? [pair.feature] : [])),
  );

// How the selected place gives the card the item view shows, so its card can say so
// (docs/ui.md §6.23); empty for a place that does not give it.
export function placeKinds(
  card: ItemSources | undefined,
  selected: string | undefined,
  gwent: GwentFile | undefined,
): ReadonlyArray<PlaceKind> {
  if (card?.kind !== "card" || selected === undefined) return [];
  const base = baseOf(selected);
  const kinds = card.sources.flatMap(({ spot, how }) => {
    const own = baseOf(spot.sel);
    const here = own === base || pairedPlayers(gwent, own).some((id) => id === base);
    return here && how !== "picked" && how !== "may" ? [how] : [];
  });
  return [...new Set(kinds)];
}
