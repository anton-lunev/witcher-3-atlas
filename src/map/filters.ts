// No browser import: the unit tests run this module in Node.
import type { Expansion, Feature } from "../data/schema.ts";
import type { Filters } from "../state/preferences.ts";
import { categoryOf } from "./categories.ts";

export interface FeatureCounts {
  readonly total: number;
  readonly visible: number;
  readonly pinTypes: ReadonlyMap<string, number>;
  readonly expansions: Readonly<Record<Expansion, number>>;
}

export function pinTypeShown(pinType: string, filters: Filters): boolean {
  const overrides = filters.pinTypeOverrides;
  return overrides !== undefined && Object.hasOwn(overrides, pinType)
    ? (overrides[pinType] ?? false)
    : !filters.hiddenCategories.includes(categoryOf(pinType));
}

// A layer with its own switch, such as All containers, answers only that switch and the expansion
// filters: the category headers and pin type rows belong to the legend's pins.
export const ownSwitchFilters = (hiddenExpansions: Filters["hiddenExpansions"]): Filters => ({
  hiddenCategories: [],
  hiddenExpansions,
});

const expansionShown = (feature: Feature, filters: Filters): boolean =>
  !filters.hiddenExpansions.includes(feature.expansion);

export function isVisible(feature: Feature, filters: Filters): boolean {
  return pinTypeShown(feature.pinType, filters) && expansionShown(feature, filters);
}

// Regional counts stay fixed so applying a filter never removes its controls.
export function countFeatures(features: ReadonlyArray<Feature>, filters: Filters): FeatureCounts {
  const pinTypes = new Map<string, number>();
  const expansions: Record<Expansion, number> = {
    base: 0,
    "hearts-of-stone": 0,
    "blood-and-wine": 0,
  };
  let visible = 0;
  for (const feature of features) {
    const { pinType, expansion } = feature;
    pinTypes.set(pinType, (pinTypes.get(pinType) ?? 0) + 1);
    expansions[expansion] += 1;
    if (isVisible(feature, filters)) visible += 1;
  }
  return { total: features.length, visible, pinTypes, expansions };
}
