import { expect, test } from "vitest";
import { cardParts } from "../../src/gwent/GwentCardFace.tsx";
import { cardOf } from "./data.ts";

test("the parts follow the card's faction", () => {
  const face = { badge: "Default", row: "Siege" } as const;
  expect(cardParts(cardOf({ faction: "Skellige" }), face)).toContain("gwentBannerSkellige");
  expect(cardParts(cardOf({ faction: "Monsters" }), face)).toContain("gwentBannerMonsters");
  expect(cardParts(cardOf({ faction: "Neutral" }), face)).not.toContain(
    expect.stringMatching(/^gwentBanner/u),
  );
});
