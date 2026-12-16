import { expect, test } from "vitest";
import { cardPosition } from "../../src/map/ClusterCard.tsx";

test("the card's position flips at the right edge and shifts in at the bottom and left", () => {
  const card = { width: 240, height: 100 };
  const area = { width: 900, height: 600 };
  expect(cardPosition({ x: 100, y: 100 }, card, area)).toEqual({ left: 120, top: 80 });
  expect(cardPosition({ x: 700, y: 100 }, card, area)).toEqual({ left: 440, top: 80 });
  expect(cardPosition({ x: 100, y: 590 }, card, area)).toEqual({ left: 120, top: 500 });
  expect(cardPosition({ x: 10, y: 5 }, { width: 950, height: 700 }, area)).toEqual({
    left: 0,
    top: 0,
  });
});
