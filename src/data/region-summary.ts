import {
  regionContainerPrefix,
  found,
  progressOf,
  questProgressKey,
  type Progress,
} from "../state/progress-model.ts";
import { pinKey } from "./completion.ts";
import type { ContainersFile, FeaturesFile, QuestIndex, RegionId } from "./schema.ts";

export interface Tally {
  readonly total: number;
  readonly found: number;
}

// The region page's own count: a pin linked to a notable container is found with its container.
export function placesTally(
  features: FeaturesFile,
  featured: ContainersFile | undefined,
  progress: Progress,
): Tally {
  const keyOf = pinKey(featured);
  return tally(features.features, progress, ({ id }) => keyOf(id));
}

export const questsTally = (quests: QuestIndex, progress: Progress): Tally =>
  tally(quests.quests, progress, ({ id }) => questProgressKey(id));

function tally<A>(items: ReadonlyArray<A>, progress: Progress, keyOf: (item: A) => string): Tally {
  let total = 0;
  let marked = 0;
  for (const item of items) {
    const state = progressOf(progress, keyOf(item));
    if (state === undefined) continue;
    total += 1;
    if (state) marked += 1;
  }
  return { total, found: marked };
}

const foundWith = (progress: Progress, prefixes: ReadonlyArray<string>): boolean =>
  Object.keys(progress.entries).some(
    (key) => prefixes.some((prefix) => key.startsWith(prefix)) && found(progress, key),
  );

// Pin and container IDs start with their region's (tools/extract/ids.ts); a quest's ID names no region.
export const hasFoundPlaces = (progress: Progress, region: RegionId): boolean =>
  foundWith(progress, [`feature:${region}/`, regionContainerPrefix(region)]);

export const hasFoundQuests = (progress: Progress): boolean => foundWith(progress, ["quest:"]);
