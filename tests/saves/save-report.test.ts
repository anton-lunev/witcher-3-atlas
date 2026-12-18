import { expect, test } from "vitest";
import { decodeSave } from "../../src/saves/decode.ts";
import { FIXTURE_SAVE, writeBody, writeContainer, writeSave } from "../../tools/fixtures/save.ts";
import { saveReport } from "./save-report.ts";

const facts = [{ name: "private fact", entries: 1 }];

test("the report prints versions and counts without snapshot contents", () => {
  const bytes = writeSave({ ...FIXTURE_SAVE, facts, alchemyRecipes: ["private recipe"] });
  expect(saveReport(() => bytes)).toEqual({
    outcome: "Decoded",
    failed: false,
    line: "save 68, game 29, resource 164: Decoded (inventory 4 items, 4 equipped, stash 1, facts 1, recipes 1)",
  });
});

test.each([
  { gameVersion: 29, outcome: "Corrupt" },
  { gameVersion: 30, outcome: "NewerGame" },
])("the report omits save text quoted in a $outcome reason", ({ gameVersion, outcome }) => {
  const body = writeBody({ ...FIXTURE_SAVE, gameVersion });
  const at = Buffer.from(body).indexOf("String");
  expect(at).toBeGreaterThan(0);
  body.set(new TextEncoder().encode("secret"), at);
  const bytes = writeContainer(body);
  expect(decodeSave(bytes)).toMatchObject({
    _tag: outcome,
    error: { reason: expect.stringContaining("secret") },
  });
  expect(saveReport(() => bytes)).toEqual({
    outcome,
    failed: true,
    line: expect.stringMatching(
      /^save 68, game \d+, resource 164: (Corrupt|NewerGame) at offset \d+$/u,
    ),
  });
});

test("an unexpected error fails the check without exposing its message", () => {
  expect(
    saveReport(() => {
      throw new Error("private text");
    }),
  ).toEqual({
    outcome: "Error",
    failed: true,
    line: "Read or decoder error",
  });
});

test.each([66, 68])("version %i requires both inventory and facts", (saveVersion) => {
  const spec = { ...FIXTURE_SAVE, saveVersion };
  expect(saveReport(() => writeSave(spec))).toMatchObject({ outcome: "Decoded", failed: true });
  expect(saveReport(() => writeSave({ ...spec, facts, inventory: undefined }))).toMatchObject({
    outcome: "Decoded",
    failed: true,
  });
  expect(saveReport(() => writeSave({ ...spec, facts })).failed).toBe(false);
});

test("version 64 and unsupported saves need no facts", () => {
  const spec = { ...FIXTURE_SAVE, saveVersion: 64, gameVersion: 27, resourceVersion: 163 };
  expect(saveReport(() => writeSave(spec))).toMatchObject({ outcome: "Decoded", failed: false });
  expect(saveReport(() => writeSave({ ...spec, playthrough: undefined }))).toMatchObject({
    outcome: "UnsupportedVersion",
    failed: false,
  });
});

test.each([64, 66, 68])("version %i fails the check for each unread part", (saveVersion) => {
  const bytes = writeSave({ ...FIXTURE_SAVE, saveVersion, facts, fault: { _tag: "NoUniverse" } });
  expect(saveReport(() => bytes)).toMatchObject({
    outcome: "Decoded",
    failed: true,
    line: expect.stringContaining(
      "unread: player (damaged), recipes (damaged), inventory (damaged)",
    ),
  });
});

test("unread parts fail even when both inventory and facts are present", () => {
  const bytes = writeSave({
    ...FIXTURE_SAVE,
    gameVersion: 30,
    facts,
    fault: { _tag: "TrackedGuid" },
  });
  expect(saveReport(() => bytes)).toMatchObject({
    outcome: "Decoded",
    failed: true,
    line: expect.stringContaining("unread: trackedQuest (newerGame)"),
  });
});
