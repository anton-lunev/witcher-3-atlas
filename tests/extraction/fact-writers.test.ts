import { expect, test } from "vitest";
import { FACT_SETTER, readFactWriters } from "../../tools/extract/fact-writers.ts";
import { resource } from "../../tools/fixtures/write-bundle.ts";
import { prop, writeResource } from "../../tools/fixtures/write-resource.ts";
import { containerFixture } from "./container-fixture.ts";
import { fixtureGame, openFixture } from "./helpers.ts";

const phase = writeResource({
  chunks: [
    { className: "CQuestPhase", properties: [] },
    { className: FACT_SETTER, parent: 0, properties: [prop("factID", "String", "quest_fact")] },
    // A condition only reads its fact.
    {
      className: "CQuestFactsDBConditionBlock",
      parent: 0,
      properties: [prop("factID", "String", "read_fact")],
    },
  ],
});

test("a fact is written elsewhere when a quest block sets it or a script quotes it", () => {
  const game = openFixture(
    fixtureGame(undefined, [
      {
        resources: [resource("quests/fixture_facts.w2phase", phase)],
        textures: [],
        strings: [],
        scripts: [
          {
            path: "game/fixture.ws",
            text: "function F() { FactsAdd(\"script_fact\", 1, -1); Kill('None'); }",
          },
        ],
      },
    ]),
  );
  const writers = readFactWriters(game);
  expect(writers.has("quest_fact")).toBe(true);
  expect(writers.has("script_fact")).toBe(true);
  expect(writers.has("None")).toBe(true);
  expect(writers.has("read_fact")).toBe(false);
});

const { collector, buildWith } = containerFixture(fixtureGame());

test("comments cannot hide literals, and concatenated fact names exclude matching containers", () => {
  const game = openFixture(
    fixtureGame(undefined, [
      {
        resources: [resource("quests/other.w2quest", phase)],
        textures: [],
        strings: [],
        scripts: [
          {
            path: "game/other.ws",
            text: `
        /* player's choice */ FactsAdd('after_comment', 1, -1);
        FactsAdd("fixed_" /* split */ + "name", 1, -1);
        FactsAdd("quest_" + id + "_looted", 1, -1);
        FactsAdd(name + "_taken", 1, -1);
        // FactsAdd("commented", 1, -1);
      `,
          },
        ],
      },
    ]),
  );
  const writers = readFactWriters(game);
  expect(writers.has("after_comment")).toBe(true);
  expect(writers.has("fixed_name")).toBe(true);
  expect(writers.has("quest_5_looted")).toBe(true);
  expect(writers.has("cache_taken")).toBe(true);
  expect(writers.has("different_looted")).toBe(false);
  expect(writers.has("quest_5_opened")).toBe(false);
  expect(writers.has("commented")).toBe(false);
});

const chest = () => {
  const found = collector.containers().find(({ guid }) => guid.endsWith("10"));
  if (found === undefined) throw new Error("no fixture chest");
  return found;
};

test("a container's fact is its opened fact only when nothing else writes it", async () => {
  const own = await buildWith([chest()]);
  expect(own.file.containers[0]).toMatchObject({
    factOnOpen: "fixture_chest_opened",
    openedFact: "fixture_chest_opened",
  });
  const shared = await buildWith([chest()], [], {
    factWriters: new Set(["fixture_chest_opened"]),
  });
  expect(shared.file.containers[0]?.factOnOpen).toBe("fixture_chest_opened");
  expect(shared.file.containers[0]?.openedFact).toBeUndefined();
  const placeholder = await buildWith([{ ...chest(), factOnOpen: "None" }]);
  expect(placeholder.file.containers[0]?.openedFact).toBeUndefined();
});
