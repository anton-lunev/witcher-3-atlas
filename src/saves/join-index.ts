import { herbId } from "../data/catalog.ts";
import { completionTags } from "../data/completion.ts";
import {
  type AtlasEntry,
  type CompletionKeysFile,
  type ContainersFile,
  type FeaturesFile,
  type GwentCardId,
  type GwentFile,
  type HerbsFile,
  type ObjectiveId,
  type QuestId,
  type QuestIndex,
  type RegionId,
} from "../data/schema.ts";
import { containerProgressKey, featureProgressKey } from "../state/progress-model.ts";
import { saveEvidence, type SaveJoinIndex, type SavePin } from "./progress.ts";
import { regionsByWorld } from "./worlds.ts";

export interface RegionJoinFiles {
  readonly id: RegionId;
  readonly quests?: QuestIndex | undefined;
  readonly containers?: ContainersFile | undefined;
  readonly herbs?: HerbsFile | undefined;
  // Only for a region the completion-keys file has no pin tags for.
  readonly features?: FeaturesFile | undefined;
  readonly featured?: ContainersFile | undefined;
}

export interface JoinSources {
  readonly entry: Pick<AtlasEntry, "regions">;
  readonly completionKeys: CompletionKeysFile | undefined;
  readonly gwent: Pick<GwentFile, "cards"> | undefined;
  readonly regions: ReadonlyArray<RegionJoinFiles>;
}

// The progress key of each row, by row.
function herbKeys(file: HerbsFile): ReadonlyArray<string | undefined> {
  const keys: Array<string | undefined> = [];
  const { x, y, z } = file.points;
  let row = 0;
  for (const kind of file.kinds) {
    for (const end = row + kind.count; row < end; row += 1) {
      const [east, north, height] = [x[row], y[row], z[row]];
      keys.push(
        east === undefined || north === undefined || height === undefined
          ? undefined
          : featureProgressKey(herbId(file, kind.item, east, north, height)),
      );
    }
  }
  return keys;
}

export function buildJoinIndex(sources: JoinSources): SaveJoinIndex {
  const herbTagged = new Set(
    sources.entry.regions.flatMap(({ id, herbTags }) => (herbTags === true ? [id] : [])),
  );
  const featuresByTag = new Map<string, Array<SavePin>>();
  const containersByTag = new Map<string, string>();
  // A fact two containers carry tells neither apart: undefined marks it shared.
  const factKeys = new Map<string, string | undefined>();
  const untagged: Array<readonly [string, string | undefined]> = [];
  const herbsByTag = new Map<string, string>();
  const quests = new Set<QuestId>();
  const objectives = new Set<ObjectiveId>();
  const untracked = new Set<string>();
  const shippedTags = new Map(
    (sources.completionKeys?.regions ?? []).flatMap(({ region, tags }) =>
      tags === undefined ? [] : [[region, tags] as const],
    ),
  );
  for (const region of sources.regions) {
    const tags =
      shippedTags.get(region.id) ??
      (region.features === undefined
        ? []
        : completionTags({ features: region.features.features, featured: region.featured }));
    for (const [key, tag, pinType] of tags) {
      const pins = featuresByTag.get(tag);
      if (pins === undefined) featuresByTag.set(tag, [{ key, pinType }]);
      else if (!pins.some((pin) => pin.key === key)) pins.push({ key, pinType });
    }
    for (const quest of region.quests?.quests ?? []) {
      quests.add(quest.id);
      for (const objective of quest.objectives) objectives.add(objective.id);
    }
    for (const container of region.containers?.containers ?? []) {
      const key = containerProgressKey(container.id);
      if (container.sourceTag !== undefined) containersByTag.set(container.sourceTag, key);
      const fact = container.openedFact;
      if (fact !== undefined) factKeys.set(fact, factKeys.has(fact) ? undefined : key);
      if (container.sourceTag === undefined) untagged.push([key, fact]);
    }
    const herbs = region.herbs;
    if (herbs?.tags !== undefined && herbTagged.has(region.id)) {
      const keys = herbKeys(herbs);
      herbs.tags.forEach((tag, row) => {
        const key = keys[row];
        if (tag !== "" && key !== undefined) herbsByTag.set(tag, key);
      });
      for (const [row, tag] of herbs.alsoTags ?? []) {
        const key = keys[row];
        if (key !== undefined) herbsByTag.set(tag, key);
      }
    }
  }
  const containersByFact = new Map<string, string>();
  for (const [fact, key] of factKeys) {
    if (key !== undefined) containersByFact.set(fact, key);
  }
  for (const [key, fact] of untagged) {
    if (fact === undefined || !containersByFact.has(fact)) untracked.add(key);
  }
  // A container whose activity pins carry tags is recorded through them.
  for (const pins of featuresByTag.values()) for (const { key } of pins) untracked.delete(key);
  return {
    featuresByTag,
    containersByTag,
    containersByFact,
    herbsByTag,
    quests,
    objectives,
    cardsByIndex: new Map<number, GwentCardId>(
      (sources.gwent?.cards ?? []).map(({ index, id }) => [index, id]),
    ),
    regionsByWorld: regionsByWorld(sources.entry),
    untracked,
    evidence: saveEvidence(sources.entry),
  };
}
