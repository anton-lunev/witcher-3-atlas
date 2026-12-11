import type { GwentCard } from "../data/schema.ts";

// card_sources.csv marks exactly the cards of GiveMerchantRandomGwintCardToPlayerQuest's list with
// the area "Random" (docs/data-sources.md, Search index).
export const isRandomCard = (card: Pick<GwentCard, "origins">): boolean =>
  card.origins.some(({ area }) => area === "Random");
