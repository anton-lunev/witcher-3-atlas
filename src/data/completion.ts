// No browser import: the extractor and validate-dist run this module in Node.
import { categoryOf } from "../map/categories.ts";
import {
  containerProgressKey,
  featureProgressKey,
  found,
  progressOf,
  type Progress,
  questProgressKey,
} from "../state/progress-model.ts";
import { isSavePinType } from "../saves/progress.ts";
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

// `found` is undefined when marks exist but the keys file failed: the count is unknown, not 0.
export interface GroupTally {
  readonly group: CompletionGroup;
  readonly total: number;
  readonly found: number | undefined;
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

// What the legend's badges count, by the key its mark is stored under (docs/ui.md section 6.5);
// herbs and All containers are opt-in layers and stay out.
const byFeatures = new WeakMap<
  CompletionSources["features"],
  { sources: CompletionSources; groups: ReadonlyArray<GroupKeys> }
>();
export function completionKeys(sources: CompletionSources): ReadonlyArray<GroupKeys> {
  const last = byFeatures.get(sources.features);
  if (
    last !== undefined &&
    last.sources.featured === sources.featured &&
    last.sources.quests === sources.quests &&
    last.sources.merchants === sources.merchants
  )
    return last.groups;
  // Completion counts things, not pins: a container two pins stand for counts once (owner,
  // 2026-12-12, D5). The legend's badges still count pins.
  const keys = new Map<CompletionGroup, Set<string>>();
  const add = (group: CompletionGroup, key: string): void => {
    const set = keys.get(group);
    if (set === undefined) keys.set(group, new Set([key]));
    else set.add(key);
  };
  const keyOf = pinKey(sources.featured);
  for (const { id, pinType } of sources.features) add(categoryOf(pinType), keyOf(id));
  for (const quest of sources.quests?.quests ?? []) add(quest.type, questProgressKey(quest.id));
  for (const container of sources.featured?.containers ?? []) {
    if (isFeatured(container)) add("notable", containerProgressKey(container.id));
  }
  for (const merchant of sources.merchants?.merchants ?? []) {
    if (merchantPosition(merchant.location) !== undefined)
      add("merchants", featureProgressKey(merchant.id));
  }
  const groups = CompletionGroup.literals.flatMap((group) => {
    const set = keys.get(group);
    return set === undefined ? [] : [{ group, keys: [...set] }];
  });
  byFeatures.set(sources.features, { sources, groups });
  return groups;
}

// A pin of a container is marked under the container's key.
export const pinKey = (featured: ContainersFile | undefined) => {
  const containers = containerDetails(featured);
  return (id: Feature["id"]): string => {
    const container = containers.get(id)?.container;
    return container === undefined ? featureProgressKey(id) : containerProgressKey(container.id);
  };
};

// [progress key, sourceTag, pin type] of every pin a save can give evidence for, so a save joins
// against the pins without the region files (save-sync plan, section 4).
export function completionTags(
  sources: Pick<CompletionSources, "features" | "featured">,
): Array<readonly [string, string, string]> {
  const keyOf = pinKey(sources.featured);
  return sources.features.flatMap(({ id, pinType, sourceTag }) =>
    isSavePinType(pinType) ? [[keyOf(id), sourceTag, pinType] as const] : [],
  );
}

type Counted = ReadonlyArray<GroupTally & { readonly found: number }>;
const byGroups = new WeakMap<ReadonlyArray<GroupKeys>, { progress: Progress; tallies: Counted }>();
export const tallyGroups = (groups: ReadonlyArray<GroupKeys>, progress: Progress): Counted => {
  const last = byGroups.get(groups);
  if (last?.progress === progress) return last.tallies;
  // Keys files before 2026-12-12 repeat a key where two pins stand for one container (D5).
  const tallies = groups.flatMap(({ group, keys }) => {
    let total = 0;
    let marked = 0;
    for (const key of new Set(keys)) {
      const state = progressOf(progress, key);
      if (state === undefined) continue;
      total += 1;
      if (state) marked += 1;
    }
    return total === 0 && keys.length > 0 ? [] : [{ group, total, found: marked }];
  });
  byGroups.set(groups, { progress, tallies });
  return tallies;
};

export function sumTallies(
  tallies: ReadonlyArray<GroupTally>,
  only?: ReadonlyArray<CompletionGroup>,
): { readonly total: number; readonly found: number | undefined } {
  let total = 0;
  let marked: number | undefined = 0;
  for (const tally of tallies) {
    if (only !== undefined && !only.includes(tally.group)) continue;
    total += tally.total;
    marked = marked === undefined || tally.found === undefined ? undefined : marked + tally.found;
  }
  return { total, found: marked };
}

// Floored, so a region one mark short of complete never reads 100 %.
export const completionShare = (found: number, total: number): number =>
  total === 0 ? 0 : Math.floor((found * 100) / total) / 100;

export type RegionTallies = ReadonlyMap<RegionId, ReadonlyArray<GroupTally>>;

// The start page's figures. Without the keys a found count is 0 only while nothing is marked;
// with marks and no keys (a failed load) it is unknown.
export function regionTallies(
  totals: CompletionFile,
  keys: CompletionKeysFile | undefined,
  progress: Progress,
): RegionTallies {
  const unknown = needsCompletionKeys(progress) ? undefined : 0;
  const counted = new Map(
    (keys?.regions ?? []).map(({ region, groups }) => [region, tallyGroups(groups, progress)]),
  );
  return new Map(
    totals.regions.map(({ region, groups }) => [
      region,
      counted.get(region) ?? groups.map(({ group, total }) => ({ group, total, found: unknown })),
    ]),
  );
}

export const needsCompletionKeys = (progress: Progress) =>
  progress.unknown !== undefined || hasFound(progress);

const anyFound = new WeakMap<Progress, boolean>();
export const hasFound = (progress: Progress): boolean => {
  const last = anyFound.get(progress);
  if (last !== undefined) return last;
  const result = Object.keys(progress.entries).some((key) => found(progress, key));
  anyFound.set(progress, result);
  return result;
};
