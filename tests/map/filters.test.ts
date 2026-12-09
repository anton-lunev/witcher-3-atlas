import { expect, test } from "vitest";
import { countFeatures, isVisible } from "../../src/map/filters.ts";
import type { Filters } from "../../src/state/preferences.ts";
import { feature } from "../builders.ts";

const FEATURES = [
  feature("a", "RoadSign"),
  feature("b", "Harbor"),
  feature("c", "Whetstone"),
  feature("d", "RoadSign"),
  feature("e", "Rift"),
  feature("f", "Entrance", 0, 0, { expansion: "hearts-of-stone" }),
];
const DEFAULT: Filters = { hiddenCategories: ["hidden"], hiddenExpansions: [] };

test("a feature is visible unless its category or its expansion is hidden", () => {
  const [a, , , , e, f] = FEATURES;
  expect([isVisible(a!, DEFAULT), isVisible(e!, DEFAULT), isVisible(f!, DEFAULT)]).toEqual([
    true,
    false,
    true,
  ]);
  expect(isVisible(f!, { hiddenCategories: [], hiddenExpansions: ["hearts-of-stone"] })).toBe(
    false,
  );
  expect(isVisible(f!, { hiddenCategories: ["exploration"], hiddenExpansions: [] })).toBe(false);
  expect(isVisible(e!, { hiddenCategories: [], hiddenExpansions: [] })).toBe(true);
  expect(
    isVisible(a!, { hiddenCategories: ["a category of a later version"], hiddenExpansions: [] }),
  ).toBe(true);
});

test("with the default filters the hidden category is counted but not visible", () => {
  expect(countFeatures(FEATURES, DEFAULT)).toEqual({
    total: 6,
    visible: 5,
    categories: { general: 3, exploration: 1, buffs: 1, other: 0, hidden: 1 },
    expansions: { base: 4, "hearts-of-stone": 1, "blood-and-wine": 0 },
  });
});

test("hiding an expansion changes the category counts, and hiding a category the expansion counts", () => {
  expect(
    countFeatures(FEATURES, {
      hiddenCategories: ["hidden"],
      hiddenExpansions: ["hearts-of-stone"],
    }),
  ).toEqual({
    total: 6,
    visible: 4,
    categories: { general: 3, exploration: 0, buffs: 1, other: 0, hidden: 1 },
    expansions: { base: 4, "hearts-of-stone": 1, "blood-and-wine": 0 },
  });
  expect(
    countFeatures(FEATURES, { hiddenCategories: ["hidden", "general"], hiddenExpansions: [] }),
  ).toEqual({
    total: 6,
    visible: 2,
    categories: { general: 3, exploration: 1, buffs: 1, other: 0, hidden: 1 },
    expansions: { base: 1, "hearts-of-stone": 1, "blood-and-wine": 0 },
  });
});

test("an unknown pin type counts as other, and no features give zeros", () => {
  expect(
    countFeatures([feature("z", "Zeppelin", 0, 0, { expansion: "blood-and-wine" })], DEFAULT),
  ).toEqual({
    total: 1,
    visible: 1,
    categories: { general: 0, exploration: 0, buffs: 0, other: 1, hidden: 0 },
    expansions: { base: 0, "hearts-of-stone": 0, "blood-and-wine": 1 },
  });
  expect(countFeatures([], DEFAULT).visible).toBe(0);
});
