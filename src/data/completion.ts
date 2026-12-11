// No browser import: the extractor and validate-dist run this module in Node.
import { categoryOf } from "../map/categories.ts";
import {
  containerProgressKey,
  featureProgressKey,
  found,
  type Progress,
  questProgressKey,
} from "../state/progress-model.ts";
import { containerDetails, isFeatured, merchantPosition } from "./catalog.ts";
import {
  CompletionGroup,
  type CompletionFile,
  type CompletionKeysFile,
  type ContainersFile,
  type Feature,
  type MerchantsFile,
  type QuestIndex,
  type RegionId,
} from "./schema.ts";

export interface CompletionSources {
  readonly features: ReadonlyArray<Feature>;
  readonly featured: ContainersFile | undefined;
  readonly quests: QuestIndex | undefined;
  readonly merchants: MerchantsFile | undefined;
}

export interface GroupKeys {
  readonly group: CompletionGroup;
  readonly keys: ReadonlyArray<string>;
}

export interface GroupTally {
  readonly group: CompletionGroup;
  readonly total: number;
  readonly found: number;
}

export const PIN_GROUPS: ReadonlyArray<CompletionGroup> = [
  "general",
  "exploration",
  "buffs",
  "other",
  "hidden",
];
export const QUEST_GROUPS: ReadonlyArray<CompletionGroup> = [
  "main",
  "secondary",
  "contract",
  "treasure-hunt",
];

// Each item the legend's badges count, under the key its mark is stored by (docs/ui.md section 6.5):
// a pin of a notable container is found with its container, a merchant counts only where the map
// can place it. Herbs and All containers are opt-in layers and stay out.
export function completionKeys(sources: CompletionSources): ReadonlyArray<GroupKeys> {
  const keys = new Map<CompletionGroup, Array<string>>();
  const add = (group: CompletionGroup, key: string): void => {
    const list = keys.get(group);
    if (list === undefined) keys.set(group, [key]);
    else list.push(key);
  };
  const containers = containerDetails(sources.featured);
  for (const { id, pinType } of sources.features) {
    const container = containers.get(id)?.container;
    add(
      categoryOf(pinType),
      container === undefined ? featureProgressKey(id) : containerProgressKey(container.id),
    );
  }
  for (const quest of sources.quests?.quests ?? []) add(quest.type, questProgressKey(quest.id));
  for (const container of sources.featured?.containers ?? []) {
    if (isFeatured(container)) add("notable", containerProgressKey(container.id));
  }
  for (const merchant of sources.merchants?.merchants ?? []) {
    if (merchantPosition(merchant.location) !== undefined)
      add("merchants", featureProgressKey(merchant.id));
  }
  return CompletionGroup.literals.flatMap((group) => {
    const list = keys.get(group);
    return list === undefined ? [] : [{ group, keys: list }];
  });
}

export const tallyGroups = (
  groups: ReadonlyArray<GroupKeys>,
  progress: Progress,
): ReadonlyArray<GroupTally> =>
  groups.map(({ group, keys }) => ({
    group,
    total: keys.length,
    found: keys.filter((key) => found(progress, key)).length,
  }));

export function sumTallies(
  tallies: ReadonlyArray<GroupTally>,
  only?: ReadonlyArray<CompletionGroup>,
): { readonly total: number; readonly found: number } {
  let total = 0;
  let marked = 0;
  for (const tally of tallies) {
    if (only !== undefined && !only.includes(tally.group)) continue;
    total += tally.total;
    marked += tally.found;
  }
  return { total, found: marked };
}

// Floored, so a region one mark short of complete never reads 100 %.
export const completionShare = (found: number, total: number): number =>
  total === 0 ? 0 : Math.floor((found / total) * 100) / 100;

export type RegionTallies = ReadonlyMap<RegionId, ReadonlyArray<GroupTally>>;

// The start page's figures: the totals file alone while nothing is marked or the keys are loading,
// so every found count reads 0 until the keys arrive.
export function regionTallies(
  totals: CompletionFile,
  keys: CompletionKeysFile | undefined,
  progress: Progress,
): RegionTallies {
  const counted = new Map(
    (keys?.regions ?? []).map(({ region, groups }) => [region, tallyGroups(groups, progress)]),
  );
  return new Map(
    totals.regions.map(({ region, groups }) => [
      region,
      counted.get(region) ?? groups.map(({ group, total }) => ({ group, total, found: 0 })),
    ]),
  );
}

export const hasFound = (progress: Progress): boolean =>
  Object.keys(progress.entries).some((key) => found(progress, key));
