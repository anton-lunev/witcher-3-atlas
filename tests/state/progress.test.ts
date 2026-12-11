import { Schema } from "effect";
import { expect, test } from "vitest";
import { GwentCardId } from "../../src/data/schema.ts";
import {
  decodeProgressFile,
  EMPTY_PROGRESS,
  found,
  gwentProgressKey,
  importProgress,
  readStoredProgress,
  setFound,
  toggleFound,
  type Progress,
} from "../../src/state/progress-model.ts";

const here = "feature:fixture-land/RoadSign/fixture_crossing";
const there = "quest:fixture-quest";

test("unmarking removes manual evidence and exposes the saved observation", () => {
  const progress: Progress = {
    version: 1,
    entries: {
      [here]: {
        manual: { source: "manual", state: "found" },
        save: { source: "save", state: "discovered" },
      },
    },
  };
  expect(found(progress, here)).toBe(true);
  const cleared = toggleFound(progress, here);
  expect(found(cleared, here)).toBe(true);
  expect(cleared.entries[here]).toEqual({ save: progress.entries[here]?.save });
  expect(setFound(setFound(EMPTY_PROGRESS, here, true), here, false)).toEqual(EMPTY_PROGRESS);
});

test("legacy manual not-found no longer masks save progress", () => {
  const snapshot = readStoredProgress(
    JSON.stringify({
      version: 1,
      entries: {
        [here]: {
          manual: { source: "manual", state: "not-found" },
          save: { source: "save", state: "completed" },
        },
      },
    }),
  );
  expect(found(snapshot.progress, here)).toBe(true);
  expect(snapshot.progress.entries[here]?.manual).toBeUndefined();
});

test("damaged envelopes retain the original string for a backup", () => {
  const raw = '{"version":1,"entries":false}';
  expect(readStoredProgress(raw)).toMatchObject({ status: "invalid", raw });
});

test("import validates the version and sources and reports unknown IDs", () => {
  const progress = toggleFound(EMPTY_PROGRESS, here);
  const incoming = toggleFound(progress, there);
  const contents = JSON.stringify({ ...incoming, atlasBuild: "fixture" });
  expect(decodeProgressFile(contents)).toEqual({ ...incoming, atlasBuild: "fixture" });
  expect(decodeProgressFile(contents.replace('"version":1', '"version":2'))).toBeUndefined();
  expect(
    decodeProgressFile(contents.replace('"source":"manual"', '"source":"save"')),
  ).toBeUndefined();
  expect(decodeProgressFile("{")).toBeUndefined();

  const imported = importProgress(incoming, new Set([here]));
  expect(imported.skipped).toEqual([there]);
  expect(found(imported.progress, here)).toBe(true);
  expect(Object.keys(imported.progress.entries)).toEqual([here]);
});

test("an owned Gwent card survives the export file and its import", () => {
  const card = gwentProgressKey(Schema.decodeSync(GwentCardId)("neutral_weather"));
  const progress = setFound(setFound(EMPTY_PROGRESS, here, true), card, true);
  // As Progress settings writes the file.
  const contents = JSON.stringify({ ...progress, atlasBuild: "fixture" });
  const decoded = decodeProgressFile(contents);
  expect(decoded?.entries[card]).toEqual({ manual: { source: "manual", state: "found" } });
  const imported = importProgress(decoded!, new Set([here, card]));
  expect(imported.skipped).toEqual([]);
  expect(found(imported.progress, card)).toBe(true);
  expect(found(imported.progress, here)).toBe(true);
});
