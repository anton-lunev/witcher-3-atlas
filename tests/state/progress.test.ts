import { expect, test } from "vitest";
import {
  decodeProgressFile,
  EMPTY_PROGRESS,
  found,
  importProgress,
  toggleFound,
  type Progress,
} from "../../src/state/progress-model.ts";

const here = "feature:fixture-land/RoadSign/fixture_crossing";
const there = "quest:fixture-quest";

test("manual marks can override save state without removing its evidence", () => {
  const progress: Progress = {
    version: 1,
    entries: { [here]: { save: { source: "save", state: "discovered" } } },
  };
  expect(found(progress, here)).toBe(true);
  const cleared = toggleFound(progress, here);
  expect(found(cleared, here)).toBe(false);
  expect(cleared.entries[here]?.save).toEqual(progress.entries[here]?.save);
  expect(found(toggleFound(cleared, here), here)).toBe(true);
});

test("import validates the version and sources and reports unknown IDs", () => {
  const progress = toggleFound(EMPTY_PROGRESS, here);
  const incoming = toggleFound(toggleFound(progress, here), there);
  const contents = JSON.stringify({ ...incoming, atlasBuild: "fixture" });
  expect(decodeProgressFile(contents)).toEqual({ ...incoming, atlasBuild: "fixture" });
  expect(decodeProgressFile(contents.replace('"version":1', '"version":2'))).toBeUndefined();
  expect(
    decodeProgressFile(contents.replace('"source":"manual"', '"source":"save"')),
  ).toBeUndefined();
  expect(decodeProgressFile("{")).toBeUndefined();

  const imported = importProgress(incoming, new Set([here]));
  expect(imported.skipped).toEqual([there]);
  expect(found(imported.progress, here)).toBe(false);
  expect(Object.keys(imported.progress.entries)).toEqual([here]);
});
