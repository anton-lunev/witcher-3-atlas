import { expect, test } from "vitest";
import { countFeatures, isVisible, ownSwitchFilters } from "../../src/map/filters.ts";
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

const REGIONAL_COUNTS = new Map([
  ["RoadSign", 2],
  ["Harbor", 1],
  ["Whetstone", 1],
  ["Rift", 1],
  ["Entrance", 1],
]);

test("pin type overrides take priority over saved category choices and do not erase regional counts", () => {
  const filters = {
    ...DEFAULT,
    hiddenExpansions: ["hearts-of-stone"],
    pinTypeOverrides: { RoadSign: false, Rift: true },
  } satisfies Filters;
  expect(FEATURES.filter((pin) => isVisible(pin, filters)).map((pin) => pin.pinType)).toEqual([
    "Harbor",
    "Whetstone",
    "Rift",
  ]);
  expect(countFeatures(FEATURES, filters).pinTypes).toEqual(REGIONAL_COUNTS);
});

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

test("with default filters hidden pins count toward the region total", () => {
  expect(countFeatures(FEATURES, DEFAULT)).toEqual({
    total: 6,
    visible: 5,
    pinTypes: REGIONAL_COUNTS,
    expansions: { base: 5, "hearts-of-stone": 1, "blood-and-wine": 0 },
  });
});

test("hiding an expansion or category leaves regional counts intact", () => {
  expect(
    countFeatures(FEATURES, {
      hiddenCategories: ["hidden"],
      hiddenExpansions: ["hearts-of-stone"],
    }),
  ).toEqual({
    total: 6,
    visible: 4,
    pinTypes: REGIONAL_COUNTS,
    expansions: { base: 5, "hearts-of-stone": 1, "blood-and-wine": 0 },
  });
  expect(
    countFeatures(FEATURES, { hiddenCategories: ["hidden", "general"], hiddenExpansions: [] }),
  ).toEqual({
    total: 6,
    visible: 2,
    pinTypes: REGIONAL_COUNTS,
    expansions: { base: 5, "hearts-of-stone": 1, "blood-and-wine": 0 },
  });
});

test("an unknown pin type is counted and no features give zeros", () => {
  expect(
    countFeatures([feature("z", "Zeppelin", 0, 0, { expansion: "blood-and-wine" })], DEFAULT),
  ).toEqual({
    total: 1,
    visible: 1,
    pinTypes: new Map([["Zeppelin", 1]]),
    expansions: { base: 0, "hearts-of-stone": 0, "blood-and-wine": 1 },
  });
  expect(countFeatures([], DEFAULT).visible).toBe(0);
});

test("a layer with its own switch ignores the legend's category and pin type filters but obeys its expansions", () => {
  const filters = {
    hiddenCategories: ["hidden", "other"],
    pinTypeOverrides: { Container: false },
    hiddenExpansions: ["blood-and-wine"],
  } satisfies Filters;
  const chest = feature("chest", "Container");
  const toussaintChest = feature("bob", "Container", 0, 0, { expansion: "blood-and-wine" });
  expect(isVisible(chest, filters)).toBe(false);
  const own = ownSwitchFilters(filters.hiddenExpansions);
  expect(isVisible(chest, own)).toBe(true);
  expect(isVisible(toussaintChest, own)).toBe(false);
  // One object per expansion choice, so the layer does not recluster on its own.
  expect(ownSwitchFilters(filters.hiddenExpansions)).toBe(own);
});
