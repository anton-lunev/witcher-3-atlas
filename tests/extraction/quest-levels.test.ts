import { expect, test } from "vitest";
import { openGame } from "../../tools/extract/game.ts";
import {
  QUEST_LEVELS_FILE,
  parseQuestLevels,
  readQuestLevels,
} from "../../tools/extract/quest-levels.ts";
import { corruptInput, fixtureGame, gameWith, text } from "./helpers.ts";

test("a table's rows are its names and levels, after the header and without blank lines", () => {
  expect(
    parseQuestLevels("Quest Name;Level\r\nQ302 Mafia;12\r\n\r\nSQ305; 6\r\n", "t.csv"),
  ).toEqual([
    ["Q302 Mafia", 12],
    ["SQ305", 6],
  ]);
});

test("a row without a whole level is corrupt input at its line", () => {
  expect(
    corruptInput(() => parseQuestLevels("Quest Name;Level\nQ1;12\nQ2;high\n", "t.csv")),
  ).toMatchObject({
    file: "t.csv",
    offset: 23,
  });
  expect(corruptInput(() => parseQuestLevels("Quest Name;Level\nQ1\n", "t.csv"))).toMatchObject({
    offset: 17,
  });
});

test("an add-on's table overrides the base table, and a level of 1 is no level", () => {
  const game = openGame(fixtureGame());
  try {
    expect([...readQuestLevels(game)]).toEqual([
      ["fixture_errand", 7],
      ["fixture_contract", 12],
    ]);
  } finally {
    game.close();
  }
});

test("a game without the tables has no levels", () => {
  expect(readQuestLevels(gameWith({ "other.csv": text("") })).size).toBe(0);
  expect([
    ...readQuestLevels(gameWith({ [QUEST_LEVELS_FILE]: text("Quest Name;Level\nA;3\nA;1\n") })),
  ]).toEqual([]);
});
