import { expect, test } from "vitest";
import {
  NOT_IN_CATALOGUE,
  NOT_IN_ENGLISH,
  SHARED_DRIFTED,
  TEXT_DRIFTED,
  gameUiIds,
} from "../../tools/extract/game-ui.ts";

const english = new Map([
  [1, "Show on Map"],
  [2, "Filters"],
  [3, "Close"],
]);
const catalogue = new Map([
  ["items.showOnMap", "Show on map"],
  ["filters.heading", "Filters"],
  ["feature.close", "Dismiss"],
  ["shortcuts.close", "Close"],
]);

test("a mapped ID whose game text equals the key's English, ignoring case, ships", () => {
  expect(gameUiIds(english, catalogue, { "items.showOnMap": 1, "filters.heading": 2 })).toEqual({
    shipped: [
      ["items.showOnMap", 1],
      ["filters.heading", 2],
    ],
    drift: [],
  });
});

test("an English value edited away from the game's text drifts, and its ID is not shipped", () => {
  const { shipped, drift } = gameUiIds(english, catalogue, {
    "filters.heading": 2,
    "feature.close": 3,
  });
  expect(shipped).toEqual([["filters.heading", 2]]);
  expect(drift).toEqual([{ key: "feature.close", id: 3, reason: TEXT_DRIFTED }]);
});

test("an ID shared with a drifted key is not shipped, since the app would lay it over both", () => {
  const { shipped, drift } = gameUiIds(english, catalogue, {
    "shortcuts.close": 3,
    "feature.close": 3,
  });
  expect(shipped).toEqual([]);
  expect(drift).toEqual([
    { key: "shortcuts.close", id: 3, reason: SHARED_DRIFTED },
    { key: "feature.close", id: 3, reason: TEXT_DRIFTED },
  ]);
});

test("a key gone from the catalogue, or an ID gone from the game, drifts", () => {
  expect(gameUiIds(english, catalogue, { "gone.key": 2, "filters.heading": 9 }).drift).toEqual([
    { key: "gone.key", id: 2, reason: NOT_IN_CATALOGUE },
    { key: "filters.heading", id: 9, reason: NOT_IN_ENGLISH },
  ]);
});
