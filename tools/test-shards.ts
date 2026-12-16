import { writeFileSync } from "node:fs";
import { relative } from "node:path";
import { readJson } from "./read-json.ts";

export const DURATIONS_FILE = "tests/shard-durations.json";

export type Durations = Readonly<Record<string, number>>;

export interface ShardFile {
  readonly key: string;
  readonly project: string;
  readonly serial: boolean;
}

// The key a file's duration is stored under: one path can belong to several projects.
export const shardKey = (project: string, root: string, moduleId: string): string =>
  `${project}:${relative(root, moduleId).replaceAll("\\", "/")}`;

const median = (values: ReadonlyArray<number>): number | undefined =>
  values.toSorted((x, y) => x - y)[Math.floor(values.length / 2)];

const byKey = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// The shard index (0-based) of each file: greedy longest-first packing over recorded durations.
// A serial file holds up every page of its shard, so it weighs `workers` times its duration. A
// new or renamed file counts as its project's median, or the median of all files.
export function assignShards(
  files: ReadonlyArray<ShardFile>,
  durations: Durations,
  count: number,
  workers: number,
): Array<number> {
  const all = Object.entries(durations);
  const overall = median(all.map(([, seconds]) => seconds)) ?? 1;
  const projectMedian = (project: string) =>
    median(all.filter(([key]) => key.startsWith(`${project}:`)).map(([, seconds]) => seconds)) ??
    overall;
  const cost = (file: ShardFile) =>
    (durations[file.key] ?? projectMedian(file.project)) * (file.serial ? workers : 1);
  const loads = Array.from({ length: count }, () => 0);
  const shards = Array.from({ length: files.length }, () => 0);
  const ordered = files
    .map((file, index) => ({ index, key: file.key, cost: cost(file) }))
    .toSorted((a, b) => b.cost - a.cost || byKey(a.key, b.key));
  for (const file of ordered) {
    const lightest = loads.indexOf(Math.min(...loads));
    loads[lightest] = (loads[lightest] ?? 0) + file.cost;
    shards[file.index] = lightest;
  }
  return shards;
}

// Merges the reporter's files from the shards of one or more runs. A file seen in several runs
// gets its mean, since one runner's time varies by a quarter from run to run.
export function mergeDurations(parts: ReadonlyArray<Durations>): Record<string, number> {
  const seen = new Map<string, Array<number>>();
  for (const [key, seconds] of parts.flatMap((part) => Object.entries(part)))
    seen.set(key, [...(seen.get(key) ?? []), seconds]);
  return Object.fromEntries(
    [...seen]
      .toSorted(([a], [b]) => byKey(a, b))
      .map(([key, all]) => [key, Math.round((all.reduce((x, y) => x + y) / all.length) * 10) / 10]),
  );
}

if (import.meta.main) {
  const durations = mergeDurations(
    process.argv.slice(2).map((file) => readJson(file) as Durations),
  );
  writeFileSync(DURATIONS_FILE, `${JSON.stringify(durations, null, 2)}\n`);
  console.log(`${Object.keys(durations).length} files written to ${DURATIONS_FILE}`);
}
