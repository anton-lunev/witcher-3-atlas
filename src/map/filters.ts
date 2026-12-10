// No browser import: the unit tests run this module in Node.
import { memoize } from "effect/Function";
import type { Expansion, Feature, FeatureId } from "../data/schema.ts";
import type { Filters } from "../state/preferences.ts";
import { categoryOf } from "./categories.ts";

export interface FeatureCounts {
  readonly total: number;
  readonly visible: number;
  readonly pinTypes: ReadonlyMap<string, number>;
  readonly expansions: Readonly<Record<Expansion, number>>;
  readonly found?: {
    readonly pinTypes: ReadonlyMap<string, number>;
    readonly expansions: ReadonlyMap<Expansion, number>;
  };
}

export function pinTypeShown(pinType: string, filters: Filters): boolean {
  const overrides = filters.pinTypeOverrides;
  return overrides !== undefined && Object.hasOwn(overrides, pinType)
    ? (overrides[pinType] ?? false)
    : !filters.hiddenCategories.includes(categoryOf(pinType));
}

// A layer with its own switch, such as All containers, answers that switch and the expansion rows:
// the legend's category rows belong to other pins. One object per expansion choice, so it never
// reclusters on its own.
export const ownSwitchFilters = memoize(
  (hiddenExpansions: Filters["hiddenExpansions"]): Filters => ({
    hiddenCategories: [],
    hiddenExpansions,
  }),
);

const expansionShown = (feature: Feature, filters: Filters): boolean =>
  !filters.hiddenExpansions.includes(feature.expansion);

export function isVisible(feature: Feature, filters: Filters): boolean {
  return pinTypeShown(feature.pinType, filters) && expansionShown(feature, filters);
}

// Regional counts stay fixed so applying a filter never removes its controls.
export function countFeatures(
  features: ReadonlyArray<Feature>,
  filters: Filters,
  found?: (id: FeatureId) => boolean,
): FeatureCounts {
  const pinTypes = new Map<string, number>();
  const foundTypes = new Map<string, number>();
  const foundExpansions = new Map<Expansion, number>();
  const expansions: Record<Expansion, number> = {
    base: 0,
    "hearts-of-stone": 0,
    "blood-and-wine": 0,
  };
  let visible = 0;
  for (const feature of features) {
    const { id, pinType, expansion } = feature;
    pinTypes.set(pinType, (pinTypes.get(pinType) ?? 0) + 1);
    expansions[expansion] += 1;
    const marked = found?.(id) === true;
    if (marked) {
      foundTypes.set(pinType, (foundTypes.get(pinType) ?? 0) + 1);
      foundExpansions.set(expansion, (foundExpansions.get(expansion) ?? 0) + 1);
    }
    if ((!marked || filters.hideFound !== true) && isVisible(feature, filters)) visible += 1;
  }
  return {
    total: features.length,
    visible,
    pinTypes,
    expansions,
    ...(foundTypes.size === 0
      ? {}
      : { found: { pinTypes: foundTypes, expansions: foundExpansions } }),
  };
}
