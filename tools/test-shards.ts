import { globSync, writeFileSync } from "node:fs";
import { posix, win32 } from "node:path";
import { readJson } from "./read-json.ts";

export const DURATIONS_FILE = "tests/shard-durations.json";

export type Durations = Readonly<Record<string, number>>;

export interface ShardFile {
  readonly key: string;
  readonly project: string;
  readonly serial: boolean;
}

// The key a file's duration is stored under: one path can belong to several projects.
export function shardKey(project: string, root: string, moduleId: string): string {
  const paths = posix.isAbsolute(root) ? posix : win32;
  return `${project}:${paths.relative(root, moduleId).replaceAll("\\", "/")}`;
}

export function readDurations(file: string): Durations {
  const data = readJson(file);
  if (typeof data !== "object" || data === null || Array.isArray(data))
    throw new Error(`Expected a duration table in ${file}`);
  const durations: Record<string, number> = {};
  for (const [key, seconds] of Object.entries(data)) {
    if (
      !key.includes(":") ||
      typeof seconds !== "number" ||
      !Number.isFinite(seconds) ||
      seconds < 0
    )
      throw new Error(`Invalid duration for ${key} in ${file}`);
    durations[key] = seconds;
  }
  return durations;
}

const median = (values: ReadonlyArray<number>): number | undefined => {
  const sorted = values.toSorted((x, y) => x - y);
  const left = sorted[Math.floor((sorted.length - 1) / 2)];
  const right = sorted[Math.floor(sorted.length / 2)];
  return left === undefined || right === undefined ? undefined : (left + right) / 2;
};

const byKey = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// A serial file holds up every page of its shard, so it weighs `workers` times its duration.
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
  const cost = (file: ShardFile) => {
    const seconds = durations[file.key] ?? projectMedian(file.project);
    // Files rounded to zero would all land on one shard. Charge half a tenth of a second.
    return (seconds === 0 ? 0.05 : seconds) * (file.serial ? workers : 1);
  };
  const loads = Array.from({ length: Math.min(count, files.length) }, () => 0);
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
  const files = process.argv.slice(2);
  const parts = files.length > 0 ? files : globSync(".shard-durations/*/*/*.json");
  const durations = mergeDurations(parts.map(readDurations));
  if (Object.keys(durations).length === 0) throw new Error("No shard durations to merge");
  writeFileSync(DURATIONS_FILE, `${JSON.stringify(durations, null, 2)}\n`);
  console.log(`${Object.keys(durations).length} files written to ${DURATIONS_FILE}`);
}
