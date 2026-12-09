// No browser import: the unit tests run this module in Node.
import type { Expansion, Feature } from "../data/schema.ts";
import type { Filters } from "../state/preferences.ts";
import { categoryOf, type CategoryId } from "./categories.ts";

export interface FeatureCounts {
  readonly total: number;
  readonly visible: number;
  readonly categories: Readonly<Record<CategoryId, number>>;
  readonly expansions: Readonly<Record<Expansion, number>>;
}

const categoryShown = (feature: Feature, filters: Filters): boolean =>
  !filters.hiddenCategories.includes(categoryOf(feature.pinType));

const expansionShown = (feature: Feature, filters: Filters): boolean =>
  !filters.hiddenExpansions.includes(feature.expansion);

export function isVisible(feature: Feature, filters: Filters): boolean {
  return categoryShown(feature, filters) && expansionShown(feature, filters);
}

// A category's count is the features whose expansion is shown; an expansion's count
// is the features whose category is shown. That is what showing the row would add.
export function countFeatures(features: ReadonlyArray<Feature>, filters: Filters): FeatureCounts {
  const categories: Record<CategoryId, number> = {
    general: 0,
    exploration: 0,
    buffs: 0,
    other: 0,
    hidden: 0,
  };
  const expansions: Record<Expansion, number> = {
    base: 0,
    "hearts-of-stone": 0,
    "blood-and-wine": 0,
  };
  let visible = 0;
  for (const feature of features) {
    const category = categoryShown(feature, filters);
    const expansion = expansionShown(feature, filters);
    if (expansion) categories[categoryOf(feature.pinType)] += 1;
    if (category) expansions[feature.expansion] += 1;
    if (category && expansion) visible += 1;
  }
  return { total: features.length, visible, categories, expansions };
}
