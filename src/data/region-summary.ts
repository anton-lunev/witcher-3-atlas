import {
  containerProgressKey,
  featureProgressKey,
  found,
  questProgressKey,
  type Progress,
} from "../state/progress-model.ts";
import { containerDetails } from "./catalog.ts";
import type { ContainersFile, FeaturesFile, QuestIndex } from "./schema.ts";

export interface Tally {
  readonly total: number;
  readonly found: number;
}

export interface RegionSummary {
  readonly places: Tally;
  readonly quests: Tally;
}

// The region page's own counts: a pin linked to a notable container is found with its container.
export function regionSummary(
  features: FeaturesFile,
  quests: QuestIndex,
  featured: ContainersFile | undefined,
  progress: Progress,
): RegionSummary {
  const containers = containerDetails(featured);
  const placeFound = features.features.filter(({ id }) => {
    const container = containers.get(id)?.container;
    return found(
      progress,
      container === undefined ? featureProgressKey(id) : containerProgressKey(container.id),
    );
  }).length;
  const questFound = quests.quests.filter(({ id }) => found(progress, questProgressKey(id))).length;
  return {
    places: { total: features.features.length, found: placeFound },
    quests: { total: quests.quests.length, found: questFound },
  };
}
