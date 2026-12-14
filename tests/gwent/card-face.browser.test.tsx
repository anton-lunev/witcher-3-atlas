import { Schema } from "effect";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { GwentCard } from "../../src/data/schema.ts";
import "../../src/index.css";
import { cardParts, GwentCardFace } from "../../src/gwent/GwentCardFace.tsx";
import { GameUiContext } from "../../src/ui/gameUi.tsx";
import { GWENT_CARD_PART_NAMES } from "../../src/ui/ui-element-names.ts";
import { gameSymbols } from "../browser.ts";

// Every part at the size the extractor writes: the card box with the hero badge's overhang.
const symbols = gameSymbols(
  Object.fromEntries(GWENT_CARD_PART_NAMES.map((name) => [name, [197, 362] as const])),
);

const cardOf = (fields: Partial<typeof GwentCard.Encoded>) =>
  Schema.decodeSync(GwentCard)({
    id: "fixture_card",
    index: 1,
    faction: "Nilfgaard",
    power: 7,
    types: ["Creature", "Melee"],
    origins: [],
    sources: [],
    source: 0,
    ...fields,
  });

const show = async (card: GwentCard) => {
  if (card.face === undefined) throw new Error("the fixture card has no face");
  await render(
    <GameUiContext value={symbols}>
      <GwentCardFace card={card} face={card.face} title="Fixture" />
    </GameUiContext>,
  );
  const root = document.querySelector<HTMLElement>("[data-gwent-card]");
  if (root === null) throw new Error("no card");
  return root;
};
const parts = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>("[data-part]")].map((part) => part.dataset["part"]);
const strength = (root: HTMLElement) => root.querySelector<HTMLElement>("[data-strength]");

test("a unit shows its strength in black on the plain badge, its row and its faction's banner", async () => {
  const root = await show(cardOf({ face: { badge: "Default", row: "Melee" } }));
  expect(parts(root)).toEqual([
    "gwentDescDefault",
    "gwentBannerNilfgaard",
    "gwentBadgeDefault",
    "gwentRowMelee",
  ]);
  expect(strength(root)?.textContent).toBe("7");
  expect(getComputedStyle(strength(root) ?? root).color).toBe("rgb(0, 0, 0)");
  // The badge's centre, 26 px from the card's corner, centres the number (docs/ui.md section 6.23).
  const box = root.getBoundingClientRect();
  const number = strength(root)?.getBoundingClientRect();
  expect(Math.abs((number?.left ?? 0) + (number?.width ?? 0) / 2 - box.left - 25.73)).toBeLessThan(
    1,
  );
  expect(box.width).toBe(188);
  expect(box.height).toBe(355);
});

test("a hero shows its strength in white on the hero badge over the gold text box", async () => {
  const root = await show(
    cardOf({
      power: 10,
      types: ["Creature", "Ranged", "Hero"],
      face: { badge: "Hero", row: "Ranged" },
    }),
  );
  expect(root.dataset["badge"]).toBe("Hero");
  expect(parts(root)).toEqual([
    "gwentDescHero",
    "gwentBannerNilfgaard",
    "gwentBadgeHero",
    "gwentRowRanged",
  ]);
  expect(strength(root)?.textContent).toBe("10");
  expect(getComputedStyle(strength(root) ?? root).color).toBe("rgb(255, 255, 255)");
});

test.each([
  ["Melee", "gwentRowMelee"],
  ["Ranged", "gwentRowRanged"],
  ["Siege", "gwentRowSiege"],
  ["RangedMelee", "gwentRowRangedMelee"],
] as const)("a %s unit shows the %s icon", async (row, part) => {
  const root = await show(cardOf({ face: { badge: "Default", row } }));
  expect(parts(root)).toContain(part);
  expect(parts(root).filter((name) => name?.startsWith("gwentRow"))).toHaveLength(1);
});

test("an agile unit shows both rows' icon and the agile ability", async () => {
  const root = await show(
    cardOf({
      types: ["Creature", "Melee", "Ranged"],
      face: { badge: "Default", row: "RangedMelee", ability: "agile" },
    }),
  );
  expect(parts(root)).toEqual([
    "gwentDescDefault",
    "gwentBannerNilfgaard",
    "gwentAbilityAgile",
    "gwentBadgeDefault",
    "gwentRowRangedMelee",
  ]);
});

test("a leader has no badge, banner, row or strength, as the deck builder draws it", async () => {
  const root = await show(cardOf({ index: 1001, power: 0, types: ["Leader"], face: {} }));
  expect(root.dataset["badge"]).toBeUndefined();
  expect(parts(root)).toEqual(["gwentDescDefault"]);
  expect(strength(root)).toBeNull();
  await expect.element(page.getByText("Fixture")).toBeVisible();
});

test("a weather or special card shows its badge without a number, and a neutral card no banner", async () => {
  const weather = await show(
    cardOf({ faction: "Neutral", power: 0, types: ["Weather"], face: { badge: "frost" } }),
  );
  expect(parts(weather)).toEqual(["gwentDescDefault", "gwentBadgeFrost"]);
  expect(strength(weather)).toBeNull();
  document.body.replaceChildren();
  const horn = await show(
    cardOf({ faction: "Neutral", power: 0, types: ["RowModifier"], face: { badge: "horn" } }),
  );
  expect(parts(horn)).toEqual(["gwentDescDefault", "gwentBadgeHorn"]);
  expect(strength(horn)).toBeNull();
});

test("the parts follow the card's faction", () => {
  const face = { badge: "Default", row: "Siege" } as const;
  expect(cardParts(cardOf({ faction: "Skellige" }), face)).toContain("gwentBannerSkellige");
  expect(cardParts(cardOf({ faction: "Monsters" }), face)).toContain("gwentBannerMonsters");
  expect(cardParts(cardOf({ faction: "Neutral" }), face)).not.toContain(
    expect.stringMatching(/^gwentBanner/u),
  );
});
