import { expect, test } from "vitest";
import { Schema } from "effect";
import { StringId } from "../../src/data/schema.ts";
import {
  buildBestiary,
  expansionOf,
  readBestiary,
  shipsCreature,
} from "../../tools/extract/bestiary.ts";
import { createCoverage } from "../../tools/extract/report.ts";
import { openGame } from "../../tools/extract/game.ts";
import {
  BAT_GUID,
  BAT_JOURNAL,
  HOUND_CONTRACT,
  HOUND_GUID,
  HOUND_JOURNAL,
  HOUND_N,
  paragraphGuid,
  WOLF_GUID,
  WOLF_JOURNAL,
  WOLF_N,
} from "../../tools/fixtures/bestiary.ts";
import { fixtureGame } from "./helpers.ts";

const sources = readBestiary(openGame(fixtureGame()));
const decodeStringId = Schema.decodeSync(StringId);
const creature = (guid: string) => sources.creatures.find((entry) => entry.guid === guid);

test("every creature journal is read, an orphan without a family", () => {
  expect(sources.creatures.map(({ tag, family }) => [tag, family])).toEqual(
    expect.arrayContaining([
      ["FixtureWolf", "FixtureBeasts"],
      ["FixtureHound", "FixtureBeasts"],
      ["FixtureBat", "FixtureBeasts"],
      ["FixtureOrphan", undefined],
      ["FixtureCut", "FixtureBeasts"],
    ]),
  );
  expect(sources.creatures).toHaveLength(5);
});

test("families are keyed by tag, the empty one too", () => {
  expect([...sources.families.values()]).toEqual(
    expect.arrayContaining([
      { tag: "FixtureBeasts", nameStringId: 9001100, order: 0 },
      { tag: "FixtureEmpty", nameStringId: 9001105, order: 0 },
    ]),
  );
  expect(sources.families.size).toBe(2);
});

test("paragraphs come in index order, each with its own GUID", () => {
  expect(creature(WOLF_GUID)?.paragraphs).toEqual([
    { stringId: 9001110, guid: paragraphGuid(WOLF_N, 0) },
    { stringId: 9001111, guid: paragraphGuid(WOLF_N, 1) },
  ]);
  expect(creature(HOUND_GUID)?.paragraphs).toEqual([
    { stringId: 9001112, guid: paragraphGuid(HOUND_N, 0) },
  ]);
});

test("a creature keeps its name, picture, template and weaknesses", () => {
  expect(creature(WOLF_GUID)).toMatchObject({
    nameStringId: 9001101,
    image: "bestiary_fixture_wolf.png",
    template: undefined,
    weaknesses: ["Fixture Bolt", "Igni"],
    expansion: "base",
    depotPath: WOLF_JOURNAL,
  });
  expect(creature(HOUND_GUID)).toMatchObject({ template: HOUND_CONTRACT, weaknesses: ["Aard"] });
});

test("an add-on creature reaches the base family through its linked parent", () => {
  expect(creature(BAT_GUID)).toMatchObject({
    family: "FixtureBeasts",
    expansion: "blood-and-wine",
  });
});

test("journals map to their creatures by depot path", () => {
  expect(sources.byJournal.get(HOUND_JOURNAL)).toBe(HOUND_GUID);
  expect(sources.byJournal.get(BAT_JOURNAL)).toBe(BAT_GUID);
});

test("a contract's hunting path names the innermost entry, with the quest's title", () => {
  const quests = [...(sources.contracts.get(HOUND_GUID) ?? [])];
  expect(quests).toEqual(["A0000000-00000000-00000000-00000002"]);
  expect(sources.questTitles.get("A0000000-00000000-00000000-00000002")).toBe(9000413);
  expect(sources.contracts.size).toBe(1);
});

test("the add-on follows the journal's folder", () => {
  expect(expansionOf("dlc/bob/journal/bestiary/x.journal")).toBe("blood-and-wine");
  expect(expansionOf("dlc/ep1/journal/bestiary/x.journal")).toBe("hearts-of-stone");
  expect(expansionOf("dlc/dlc3/journal/bestiary/x.journal")).toBe("base");
});

test("a name that resolves to whitespace is as unusable as a missing English string", () => {
  const wolf = creature(WOLF_GUID)!;
  const english = new Map([[9001101, "  "]]);
  expect(shipsCreature(wolf, english)).toBe(false);
  expect(shipsCreature(wolf, new Map())).toBe(false);
  expect(shipsCreature(wolf, new Map([[9001101, "Wolf"]]))).toBe(true);
});

test("a missing paragraph and weakness are listed, and a missing name string excludes the entry", () => {
  const coverage = createCoverage();
  const file = buildBestiary(
    {
      coverage,
      useString: (id) => decodeStringId(String(id)),
      useKey: () => undefined,
    },
    {
      sources,
      english: new Map([[9001101, "Wolf"]]),
      rules: { rules: [], aliases: new Map() },
      templates: {
        joins: new Map(),
        drops: new Map(),
        uncertain: new Map(),
        droppers: new Map(),
        loot: new Map(),
        read: 0,
      },
      art: new Map(),
      tables: new Set(),
      items: new Set(),
    },
    (id) => (id === 9001111 ? undefined : decodeStringId(String(id))),
  );
  const wolf = file.entries.find(({ id }) => id === WOLF_GUID);
  expect(wolf?.descriptions).toEqual([{ stringId: "9001110", guid: paragraphGuid(WOLF_N, 0) }]);
  expect(wolf?.nameStringId).toBe("9001101");
  expect(file.entries.map(({ id }) => id)).toEqual([WOLF_GUID]);
  expect(wolf?.weaknesses).toEqual([{ _tag: "Sign", sign: "Igni" }]);
  const rows = coverage
    .build("fixture")
    .unresolved.filter(({ reference }) => reference === "FixtureWolf");
  expect(rows.map(({ kind }) => kind).toSorted()).toEqual([
    "bestiary-paragraph",
    "bestiary-weakness",
  ]);
});

test("a contract without an English title is omitted and reported once per affected entry", () => {
  const build = (english: ReadonlyMap<number, string>, contracts = sources.contracts) => {
    const coverage = createCoverage();
    const file = buildBestiary(
      { coverage, useString: (id) => decodeStringId(String(id)), useKey: () => undefined },
      {
        sources: { ...sources, contracts },
        english,
        rules: { rules: [], aliases: new Map() },
        templates: {
          joins: new Map(),
          drops: new Map(),
          uncertain: new Map(),
          droppers: new Map(),
          loot: new Map(),
          read: 0,
        },
        art: new Map(),
        tables: new Set(),
        items: new Set(),
      },
      (id) => decodeStringId(String(id)),
    );
    const hound = file.entries.find(({ id }) => id === HOUND_GUID);
    const rows = coverage
      .build("fixture")
      .unresolved.filter(({ kind }) => kind === "bestiary-quest");
    return { hound, entries: file.entries, quests: file.quests, rows };
  };
  const quest = "A0000000-00000000-00000000-00000002";
  const titled = build(
    new Map([
      [9001102, "Hound"],
      [9000413, "Contract: Hound"],
    ]),
  );
  expect(titled.hound?.quests).toEqual([quest]);
  expect(titled.quests).toEqual([{ id: quest, titleStringId: "9000413" }]);
  expect(titled.rows).toEqual([]);
  // Two of the game's debug journals hunt Katakans and Werewolves under a title no table holds.
  for (const english of [
    new Map([[9001102, "Hound"]]),
    new Map([
      [9001102, "Hound"],
      [9000413, " "],
    ]),
  ]) {
    const untitled = build(english);
    expect(untitled.hound?.quests).toEqual([]);
    expect(untitled.quests).toEqual([]);
    expect(untitled.rows).toEqual([
      {
        kind: "bestiary-quest",
        reference: "dlc/ep1/journal/quests/fixture_contract.journal",
        reason: "its title, string 9000413, has no English text",
      },
    ]);
  }
  const shared = build(
    new Map([
      [9001101, "Wolf"],
      [9001102, "Hound"],
    ]),
    new Map(sources.contracts).set(WOLF_GUID, new Set([quest])),
  );
  expect(shared.entries.map(({ quests }) => quests)).toEqual([[], []]);
  expect(shared.quests).toEqual([]);
  expect(shared.rows).toHaveLength(2);
});
