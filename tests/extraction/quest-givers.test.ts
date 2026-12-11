import { join } from "node:path";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { ItemCatalogFile } from "../../src/data/schema.ts";
import { runExtract } from "../../tools/extract/run.ts";
import { emptyDir, fixtureGame, loadAtlas, readJson } from "./helpers.ts";

const Q1 = "A0000000-00000000-00000000-00000001";
const Q2 = "A0000000-00000000-00000000-00000002";
const out = emptyDir();
await runExtract({ gameRoot: fixtureGame(), out, detailRegions: ["fixture-land"] });
const data = loadAtlas(out);
const catalog = Schema.decodeUnknownSync(ItemCatalogFile)(
  readJson(join(out, data.atlas.itemCatalog ?? "")),
);
const row = (id: string) => catalog.items.find((each) => each.id === id);

test("a dialogue scene's reward event hands its item over in the quest whose graph plays the scene", () => {
  expect(row("Fixture Ring")).toMatchObject({ givenBy: [Q1] });
  expect(row("Fixture Ring")?.placedBy).toBeUndefined();
});

test("an add-item block to another entity, and a notice's added item, place it during the quest", () => {
  expect(row("Fixture Lantern")).toMatchObject({ placedBy: [Q1] });
  expect(row("Fixture Lantern")?.givenBy).toBeUndefined();
  expect(row("Fixture Notice")).toMatchObject({ placedBy: [Q1] });
});

test("a quest that arms someone with an item no holder gives leaves it 'not given', with no placement", () => {
  expect(row("Fixture Halberd")?.notGiven).toBe("unlootable");
  expect(row("Fixture Halberd")?.placedBy).toBeUndefined();
});

test("a scene script's reward names the quest as reward, and the same quest's hand-over adds nothing", () => {
  expect(row("Fixture Medal")).toMatchObject({ rewardOf: [Q1] });
  expect(row("Fixture Medal")?.givenBy).toBeUndefined();
});

test("a graph no quest plays gives to an unnamed quest, and an NPC weapon so given is never 'not given'", () => {
  expect(row("Fixture Towel")).toMatchObject({ unnamedQuest: "given" });
  expect(row("Fixture Towel")?.givenBy).toBeUndefined();
  expect(row("Fixture Spear")).toMatchObject({ unnamedQuest: "given" });
  expect(row("Fixture Spear")?.notGiven).toBeUndefined();
  // Nothing in a quest's files names the blade.
  expect(row("Fixture Blade")?.unnamedQuest).toBeUndefined();
});

test("a graph another quest's phase block plays gives in that quest", () => {
  expect(row("Fixture Cup")).toMatchObject({ givenBy: [Q1] });
  expect(row("Fixture Cup")?.unnamedQuest).toBeUndefined();
});

test("moving Geralt's own item to someone gives nothing", () => {
  const pebble = row("Fixture Pebble");
  expect(pebble?.givenBy).toBeUndefined();
  expect(pebble?.placedBy).toBeUndefined();
  expect(pebble?.unnamedQuest).toBeUndefined();
});

test("a scene's item script gives to Geralt or places on the NPC, in every quest that plays the scene", () => {
  expect(row("Fixture Bell")).toMatchObject({ givenBy: [Q1, Q2] });
  expect(row("Fixture Rope")).toMatchObject({ placedBy: [Q1, Q2] });
  expect(row("Fixture Rope")?.givenBy).toBeUndefined();
});

test("a debug file gives nothing, and an unnamed give outside the quest folders leaves 'not given'", () => {
  expect(row("Fixture Trinket")?.unnamedQuest).toBeUndefined();
  expect(row("Fixture Trinket")?.givenBy).toBeUndefined();
  expect(row("Fixture Club")?.notGiven).toBe("npc-weapon");
  expect(row("Fixture Club")?.unnamedQuest).toBeUndefined();
});

test("the catalogue titles every quest a give names, and the coverage counts gives by folder", () => {
  expect(catalog.quests.map((quest) => quest.id)).toEqual(expect.arrayContaining([Q1, Q2]));
  // The gives above, a debug file's trinket, the living world's club and a Gwent quest's card
  // (tools/fixtures/gwent.ts), which has a place.
  expect(data.coverage.sources.find((source) => source.family === "quest-givers")).toEqual({
    family: "quest-givers",
    found: 14,
    emitted: 10,
    skipped: [
      { reason: "a debug, test, QA or demo file", count: 1 },
      { reason: "no quest the atlas knows plays the file, in gameplay/quests/", count: 2 },
      { reason: "no quest the atlas knows plays the file, in living_world/", count: 1 },
    ],
  });
  expect(data.coverage.sources.find((source) => source.family === "quest-giver-scenes")).toEqual({
    family: "quest-giver-scenes",
    found: 2,
    emitted: 2,
    skipped: [],
  });
});
