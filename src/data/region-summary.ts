import {
  containerProgressKey,
  featureProgressKey,
  found,
  questProgressKey,
  type Progress,
} from "../state/progress-model.ts";
import { containerDetails } from "./catalog.ts";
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
  const containers = containerDetails(featured);
  const placeFound = features.features.filter(({ id }) => {
    const container = containers.get(id)?.container;
    return found(
      progress,
      container === undefined ? featureProgressKey(id) : containerProgressKey(container.id),
    );
  }).length;
  return { total: features.features.length, found: placeFound };
}

export const questsTally = (quests: QuestIndex, progress: Progress): Tally => ({
  total: quests.quests.length,
  found: quests.quests.filter(({ id }) => found(progress, questProgressKey(id))).length,
});

const foundWith = (progress: Progress, prefixes: ReadonlyArray<string>): boolean =>
  Object.keys(progress.entries).some(
    (key) => prefixes.some((prefix) => key.startsWith(prefix)) && found(progress, key),
  );

// Pin and container IDs start with their region's (tools/extract/ids.ts); a quest's ID names no region.
export const hasFoundPlaces = (progress: Progress, region: RegionId): boolean =>
  foundWith(progress, [`feature:${region}/`, `container:${region}/`]);

export const hasFoundQuests = (progress: Progress): boolean => foundWith(progress, ["quest:"]);
