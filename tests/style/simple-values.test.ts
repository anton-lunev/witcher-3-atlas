import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const CHECKED_FILES = [
  "src/quests/model.ts",
  "src/quests/objective-layer.ts",
  "src/quests/ObjectiveLayer.tsx",
  "src/quests/QuestPanel.tsx",
  "src/quests/QuestTracker.tsx",
  "src/quests/QuestTypeFilter.tsx",
];

const ALLOWLIST: ReadonlyArray<{ file: string; value: string; reason: string }> = [];

test.each(CHECKED_FILES)("uses simple CSS values in %s", (file) => {
  const source = readFileSync(file, "utf8");
  expect(source.match(/-?(?:\d+)?\.\d+px\b/g) ?? []).toEqual([]);

  const arbitraryPixels = source.match(/\[[^\]\r\n]*\dpx\b[^\]\r\n]*\]/g) ?? [];
  expect(
    arbitraryPixels.filter(
      (value) => !ALLOWLIST.some((entry) => entry.file === file && entry.value === value),
    ),
  ).toEqual([]);
});
