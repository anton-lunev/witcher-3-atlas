import { Schema } from "effect";
import { expect, test } from "vitest";
import { regionSummary } from "../../src/data/region-summary.ts";
import { ContainersFile, FeaturesFile } from "../../src/data/schema.ts";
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

test("a region's card counts its places and quests, and what is marked found", () => {
  expect(regionSummary(features, index, undefined, EMPTY_PROGRESS)).toEqual({
    places: { total: 3, found: 0 },
    quests: { total: index.quests.length, found: 0 },
  });
  const marked = [
    featureProgressKey(sign!.id),
    container === undefined ? "" : containerProgressKey(container.id),
    questProgressKey(q1),
  ].reduce((progress, key) => setFound(progress, key, true), EMPTY_PROGRESS);
  // A pin of a notable container is found with its container, as on the region page.
  expect(regionSummary(features, index, featured, marked)).toEqual({
    places: { total: 3, found: 2 },
    quests: { total: index.quests.length, found: 1 },
  });
  expect(regionSummary(features, index, undefined, marked).places.found).toBe(1);
});
