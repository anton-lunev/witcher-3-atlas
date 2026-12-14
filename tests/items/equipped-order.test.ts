import { expect, test } from "vitest";
import { inOrderOf } from "../../src/items/equipped-gear.ts";

const stats = (...attributes: ReadonlyArray<string>) =>
  attributes.map((attribute) => ({ attribute }));

test("shared stats take the candidate's order and the equipped item's own follow in theirs", () => {
  const equipped = stats("armor", "slashing", "fire", "piercing", "bludgeoning", "poison");
  const order = ["armor", "bludgeoning", "piercing", "slashing", "elemental"];
  expect(inOrderOf(equipped, order).map((stat) => stat.attribute)).toEqual([
    "armor",
    "bludgeoning",
    "piercing",
    "slashing",
    "fire",
    "poison",
  ]);
});

test("an empty order keeps the stats as they are", () => {
  const equipped = stats("b", "a", "c");
  expect(inOrderOf(equipped, [])).toEqual(equipped);
});
