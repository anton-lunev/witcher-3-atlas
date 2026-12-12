import { Schema } from "effect";
import { expect, test } from "vitest";
import {
  completionKeys,
  completionShare,
  hasFound,
  PIN_GROUPS,
  QUEST_GROUPS,
  regionTallies,
  sumTallies,
  tallyGroups,
} from "../../src/data/completion.ts";
import {
  CompletionFile,
  CompletionKeysFile,
  ContainersFile,
  FeaturesFile,
  RegionId,
} from "../../src/data/schema.ts";
import {
  EMPTY_PROGRESS,
  containerProgressKey,
  featureProgressKey,
  objectiveProgressKey,
  questProgressKey,
  setFound,
} from "../../src/state/progress-model.ts";
import { featureJson } from "../builders.ts";
import { progressFileSource, showProgress } from "../../src/saves/progress.ts";
import { merchants } from "../merchants/data.ts";
import { index, q1 } from "../quests/data.ts";

const SIGN = featureJson("sign", "RoadSign");
const CHEST = featureJson("chest", "Treasure");
const features = Schema.decodeSync(FeaturesFile)({
  region: "fixture-land",
  features: [SIGN, CHEST, featureJson("door", "Entrance"), featureJson("rift", "Rift")],
}).features;
const sign = features[0]!;
const container = (id: string, more: object) => ({
  id: `fixture-land/${id}`,
  className: "W3Container",
  kind: "chest",
  position: { x: 0, y: 0, z: 0 },
  template: 0,
  source: { layer: 0, chunk: 0 },
  ...more,
});
const notable = { notable: [{ _tag: "TreasureHunt" }] };
const featured = Schema.decodeUnknownSync(ContainersFile)({
  region: "fixture-land",
  layers: [{ bundle: "startup.bundle", depotPath: "levels/fixture_land/a.w2l", contentHash: "0" }],
  templates: [{ path: "chest.w2ent", params: [] }],
  floors: [],
  containers: [
    // The pin's own container: counted once, under the pin's category, by the container's key.
    container("linked", { ...notable, pins: [CHEST.id] }),
    container("hoard", notable),
    // Neither notable nor shown by a pin: an All containers member, left out.
    container("barrel", {}),
  ],
});
const sources = { features, featured, quests: index, merchants };
test("linking and unlinking a save invalidates counts without changing manual marks", () => {
  const groups = completionKeys(sources);
  const key = featureProgressKey(sign.id);
  const source = progressFileSource({
    save: { [key]: "discovered" },
    label: undefined,
    previous: undefined,
    replace: true,
    atlasBuild: "test",
    now: 0,
  });
  const count = (save: typeof source | undefined) => {
    const progress = showProgress(EMPTY_PROGRESS, save, { mode: "latest" }, () => true);
    return [hasFound(progress), sumTallies(tallyGroups(groups, progress)).found];
  };
  expect(count(undefined)).toEqual([false, 0]);
  expect(count(source)).toEqual([true, 1]);
  expect(count(undefined)).toEqual([false, 0]);
});

test("region, quest, merchant and container changes rebuild the completion keys", () => {
  const groups = completionKeys(sources);
  const without = (input: Parameters<typeof completionKeys>[0]) =>
    completionKeys(input).flatMap(({ keys }) => keys);
  expect(without({ ...sources, features: [] })).not.toContain(featureProgressKey(sign.id));
  expect(without({ ...sources, quests: undefined })).not.toContain(questProgressKey(q1));
  expect(
    completionKeys({ ...sources, merchants: undefined }).some(({ group }) => group === "merchants"),
  ).toBe(false);
  expect(without({ ...sources, featured: undefined })).toContain(
    featureProgressKey(features[1]!.id),
  );
  expect(completionKeys(sources)).toEqual(groups);
});
test("unchanged files share their groups and a mark invalidates only the counts", () => {
  const groups = completionKeys(sources);
  const counts = tallyGroups(groups, EMPTY_PROGRESS);
  expect(completionKeys({ ...sources })).toBe(groups);
  expect(tallyGroups(groups, EMPTY_PROGRESS)).toBe(counts);
  const marked = setFound(EMPTY_PROGRESS, featureProgressKey(sign.id), true);
  expect(tallyGroups(groups, marked)).not.toBe(counts);
  expect(sumTallies(tallyGroups(groups, marked)).found).toBe(1);
  expect(completionKeys({ ...sources, featured: undefined })).not.toBe(groups);
});
const keysOf = (group: string) =>
  completionKeys(sources).find((entry) => entry.group === group)?.keys ?? [];

test("each pin, quest, notable container and placed merchant is one key in its legend group", () => {
  const groups = completionKeys(sources);
  // In the schema's order, with empty groups left out.
  expect(groups.map(({ group }) => group)).toEqual([
    "general",
    "exploration",
    "other",
    "hidden",
    ...QUEST_GROUPS.filter((type) => index.quests.some((quest) => quest.type === type)),
    "notable",
    "merchants",
  ]);
  expect(keysOf("general")).toEqual([featureProgressKey(sign.id)]);
  // A pin of a notable container is found with its container, as the legend counts it.
  expect(keysOf("other")).toEqual([containerProgressKey(featured.containers[0]!.id)]);
  expect(keysOf("hidden")).toEqual(["feature:fixture-land/Rift/rift"]);
  expect(keysOf("notable")).toEqual([containerProgressKey(featured.containers[1]!.id)]);
  const placed = merchants.merchants.filter(({ location }) => location._tag !== "Unresolved");
  expect(keysOf("merchants")).toEqual(placed.map(({ id }) => featureProgressKey(id)));
  expect(placed.length).toBeLessThan(merchants.merchants.length);
  const quests = groups.filter(({ group }) => QUEST_GROUPS.includes(group));
  expect(quests.flatMap(({ keys }) => keys).toSorted()).toEqual(
    index.quests.map(({ id }) => questProgressKey(id)).toSorted(),
  );
});

test("the totals ignore marks; the found counts follow them, by group and summed", () => {
  const groups = completionKeys(sources);
  const total = groups.reduce((sum, { keys }) => sum + keys.length, 0);
  expect(sumTallies(tallyGroups(groups, EMPTY_PROGRESS))).toEqual({ total, found: 0 });
  const marked = [
    featureProgressKey(sign.id),
    containerProgressKey(featured.containers[0]!.id),
    questProgressKey(q1),
    // An objective and an unknown place count toward nothing.
    objectiveProgressKey(index.quests[0]!.objectives[0]!.id),
    "feature:fixture-land/RoadSign/gone",
  ].reduce((progress, key) => setFound(progress, key, true), EMPTY_PROGRESS);
  const tallies = tallyGroups(groups, marked);
  expect(sumTallies(tallies)).toEqual({ total, found: 3 });
  expect(sumTallies(tallies, PIN_GROUPS)).toEqual({ total: features.length, found: 2 });
  expect(sumTallies(tallies, QUEST_GROUPS)).toEqual({ total: index.quests.length, found: 1 });
  expect(tallies.find(({ group }) => group === "other")).toEqual({
    group: "other",
    total: 1,
    found: 1,
  });
});

test("a share is floored, so one mark short of all never reads 100 %", () => {
  expect(completionShare(0, 0)).toBe(0);
  expect(completionShare(1, 3)).toBe(0.33);
  expect(completionShare(999, 1000)).toBe(0.99);
  expect(completionShare(4, 4)).toBe(1);
  // Each reads one point low when the quotient is floored as a float (0.29 * 100 = 28.999…).
  expect(completionShare(29, 100)).toBe(0.29);
  expect(completionShare(57, 100)).toBe(0.57);
  expect(completionShare(58, 100)).toBe(0.58);
});

test("without the keys a found count is 0 while nothing is marked, and unknown once something is", () => {
  const region = Schema.decodeSync(RegionId)("fixture-land");
  const groups = completionKeys(sources);
  const totals = Schema.decodeSync(CompletionFile)({
    regions: [{ region, groups: groups.map(({ group, keys }) => ({ group, total: keys.length })) }],
  });
  const keys = Schema.decodeSync(CompletionKeysFile)({ regions: [{ region, groups }] });
  const marked = setFound(EMPTY_PROGRESS, featureProgressKey(sign.id), true);
  expect(hasFound(EMPTY_PROGRESS)).toBe(false);
  expect(hasFound(marked)).toBe(true);
  const unmarked = regionTallies(totals, undefined, EMPTY_PROGRESS).get(region) ?? [];
  expect(sumTallies(unmarked).found).toBe(0);
  const before = regionTallies(totals, undefined, marked).get(region) ?? [];
  expect(before.every(({ found }) => found === undefined)).toBe(true);
  expect(sumTallies(before).found).toBeUndefined();
  expect(sumTallies(before).total).toBe(sumTallies(unmarked).total);
  const after = regionTallies(totals, keys, marked).get(region) ?? [];
  expect(sumTallies(after)).toEqual({ total: sumTallies(before).total, found: 1 });
});
