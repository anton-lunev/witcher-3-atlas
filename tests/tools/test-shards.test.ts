import { expect, test } from "vitest";
import {
  assignShards,
  DURATIONS_FILE,
  mergeDurations,
  readDurations,
  shardKey,
  type ShardFile,
} from "../../tools/test-shards.ts";

const file = (key: string, serial = false): ShardFile => ({
  key,
  project: key.slice(0, key.indexOf(":")),
  serial,
});

const shardsOf = (
  files: ReadonlyArray<ShardFile>,
  assigned: ReadonlyArray<number>,
  count: number,
) =>
  Array.from({ length: count }, (_, shard) =>
    files.filter((_, index) => assigned[index] === shard).map((each) => each.key),
  );

test("a new or renamed file runs in exactly one shard", () => {
  const durations = { "unit:a.test.ts": 4, "unit:old-name.test.ts": 2, "browser:c.test.ts": 9 };
  const files = [
    file("unit:a.test.ts"),
    file("unit:new-name.test.ts"),
    file("browser:c.test.ts"),
    file("browser:brand-new.test.ts"),
    file("scrollbars:unknown-project.test.ts"),
  ];
  for (const count of [1, 2, 3, 4, 7]) {
    const assigned = assignShards(files, durations, count, 3);
    expect(assigned).toHaveLength(files.length);
    for (const shard of assigned) expect(shard >= 0 && shard < count).toBe(true);
    expect(shardsOf(files, assigned, count).flat().toSorted()).toEqual(
      files.map((each) => each.key).toSorted(),
    );
  }
});

test("every shard process computes the same split whatever order its files arrive in", () => {
  const durations = { "unit:a": 5, "unit:b": 5, "unit:c": 3, "unit:d": 2, "unit:e": 1 };
  const files = Object.keys(durations).map((key) => file(key));
  const forward = shardsOf(files, assignShards(files, durations, 2, 3), 2);
  const reversed = files.toReversed();
  expect(
    shardsOf(reversed, assignShards(reversed, durations, 2, 3), 2).map((s) => s.toSorted()),
  ).toEqual(forward.map((s) => s.toSorted()));
});

test("a serial file weighs one page per worker, since its shard waits for it alone", () => {
  const durations = { "browser:a": 50, "browser:b": 50, "browser:c": 40, "timing:t": 20 };
  const files = [file("browser:a"), file("browser:b"), file("browser:c"), file("timing:t", true)];
  expect(shardsOf(files, assignShards(files, durations, 2, 1), 2)).toEqual([
    ["browser:a", "browser:c"],
    ["browser:b", "timing:t"],
  ]);
  expect(shardsOf(files, assignShards(files, durations, 2, 3), 2)).toEqual([
    ["browser:c", "timing:t"],
    ["browser:a", "browser:b"],
  ]);
});

test("one path in two projects gets two stable keys on Windows and POSIX", () => {
  const keys = (root: string, path: string) =>
    ["browser (chromium)", "unit"].map((project) => shardKey(project, root, path));
  const expected = ["browser (chromium):tests/a.test.ts", "unit:tests/a.test.ts"];
  expect(keys("/repo", "/repo/tests/a.test.ts")).toEqual(expected);
  expect(keys("C:\\repo", "C:/repo/tests/a.test.ts")).toEqual(expected);
  const files = keys("C:/repo", "C:\\repo\\tests\\a.test.ts").map((key) => file(key));
  expect(files.map(({ key }) => key)).toEqual(expected);
  expect(assignShards(files, {}, 2, 3)).toEqual([0, 1]);
  expect(assignShards(files.toReversed(), {}, 2, 3)).toEqual([1, 0]);
});

test("new files use the midpoint of the two middle project times, then the overall median", () => {
  const durations = { "unit:a": 2, "unit:b": 10, "browser:c": 7, "browser:d": 9, "browser:e": 9 };
  const files = [file("unit:new"), file("browser:c"), file("new:unknown")];
  expect(assignShards(files, durations, 3, 3)).toEqual([2, 1, 0]);
});

test("even files that round to zero fill every available shard", () => {
  const durations = { "unit:a": 0, "unit:b": 0, "unit:c": 0 };
  const files = Object.keys(durations).map((key) => file(key));
  expect(assignShards(files, durations, 3, 3)).toEqual([0, 1, 2]);
});

test("runs merge to their mean", () => {
  expect(
    Object.entries(mergeDurations([{ "unit:b": 1 }, { "unit:a": 2 }, { "unit:b": 2 }])),
  ).toEqual([
    ["unit:a", 2],
    ["unit:b", 1.5],
  ]);
});

test("the committed durations file lists nonnegative seconds per project and path", () => {
  const durations = readDurations(DURATIONS_FILE);
  const entries = Object.entries(durations);
  expect(entries.length).toBeGreaterThan(0);
  for (const [key, seconds] of entries) {
    expect(key).toMatch(/^[^:]+:tests\/\S+\.test\.tsx?$/);
    expect(seconds).toBeGreaterThanOrEqual(0);
  }
});
