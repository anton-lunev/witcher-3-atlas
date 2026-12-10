import { Schema } from "effect";
import { expect, test } from "vitest";
import {
  hasFoundPlaces,
  hasFoundQuests,
  placesTally,
  questsTally,
} from "../../src/data/region-summary.ts";
import { ContainersFile, FeaturesFile, RegionId } from "../../src/data/schema.ts";
import {
  EMPTY_PROGRESS,
  containerProgressKey,
  featureProgressKey,
  questProgressKey,
  setFound,
} from "../../src/state/progress-model.ts";
import { featureJson } from "../builders.ts";
import { index, q1 } from "../quests/data.ts";

const SIGN = featureJson("sign", "RoadSign");
const CHEST = featureJson("chest", "Treasure");
const features = Schema.decodeSync(FeaturesFile)({
  region: "fixture-land",
  features: [SIGN, CHEST, featureJson("door", "Entrance")],
});
const featured = Schema.decodeSync(ContainersFile)({
  region: "fixture-land",
  layers: [{ bundle: "startup.bundle", depotPath: "levels/fixture_land/a.w2l", contentHash: "0" }],
  templates: [{ path: "chest.w2ent", params: [] }],
  floors: [],
  containers: [
    {
      id: "fixture-land/chest-1",
      className: "W3Container",
      kind: "chest",
      position: { x: 0, y: 0, z: 0 },
      template: 0,
      pins: [CHEST.id],
      source: { layer: 0, chunk: 0 },
    },
  ],
});
const [sign] = features.features;
const [container] = featured.containers;

const FIXTURE_LAND = Schema.decodeSync(RegionId)("fixture-land");
const SKELLIGE = Schema.decodeSync(RegionId)("skellige");

test("a region's card counts its places and quests, and what is marked found", () => {
  expect(placesTally(features, undefined, EMPTY_PROGRESS)).toEqual({ total: 3, found: 0 });
  expect(questsTally(index, EMPTY_PROGRESS)).toEqual({ total: index.quests.length, found: 0 });
  const marked = [
    featureProgressKey(sign!.id),
    container === undefined ? "" : containerProgressKey(container.id),
    questProgressKey(q1),
  ].reduce((progress, key) => setFound(progress, key, true), EMPTY_PROGRESS);
  // A pin of a notable container is found with its container, as on the region page.
  expect(placesTally(features, featured, marked)).toEqual({ total: 3, found: 2 });
  expect(questsTally(index, marked)).toEqual({ total: index.quests.length, found: 1 });
  expect(placesTally(features, undefined, marked).found).toBe(1);
});

test("a region's files are needed for progress only once something in it is found", () => {
  expect(hasFoundPlaces(EMPTY_PROGRESS, FIXTURE_LAND)).toBe(false);
  expect(hasFoundQuests(EMPTY_PROGRESS)).toBe(false);
  const chest = setFound(EMPTY_PROGRESS, containerProgressKey(container!.id), true);
  expect(hasFoundPlaces(chest, FIXTURE_LAND)).toBe(true);
  expect(hasFoundPlaces(chest, SKELLIGE)).toBe(false);
  expect(hasFoundQuests(chest)).toBe(false);
  expect(
    hasFoundPlaces(setFound(EMPTY_PROGRESS, featureProgressKey(sign!.id), true), FIXTURE_LAND),
  ).toBe(true);
  // Unmarking leaves no found entry behind.
  const unmarked = setFound(
    setFound(chest, questProgressKey(q1), true),
    questProgressKey(q1),
    false,
  );
  expect(hasFoundQuests(unmarked)).toBe(false);
  expect(hasFoundQuests(setFound(EMPTY_PROGRESS, questProgressKey(q1), true))).toBe(true);
});
