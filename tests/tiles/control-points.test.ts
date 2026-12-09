import { Schema } from "effect";
import { expect, test } from "vitest";
import { Feature } from "../../src/data/schema.ts";
import type { LayerPlan } from "../../tools/tiles/calibration.ts";
import { controlPointsFor } from "../../tools/tiles/control-points.ts";

const PLAN: LayerPlan = {
  kind: "outdoor",
  tileSize: 64,
  origin: { x: -256, y: 256 },
  resolutions: [8, 4],
  tiles: [],
  outsideGrid: 0,
  outsideLods: 0,
};

const feature = (pinType: string): Feature =>
  Schema.decodeSync(Feature)({
    id: `fixture-land/${pinType}/fixture_crossing`,
    sourceTag: "fixture_crossing",
    kind: "pin",
    pinType,
    position: { x: 100, y: 50, z: 5 },
    expansion: "base",
    source: {
      bundle: "startup.bundle",
      depotPath: "game/hub_pins/fixture_land.w2em",
      recordIndex: 0,
      contentHash: "0123456789abcdef",
    },
  });

/** `controlPointsFor` and the tags it reported missing. */
const pointsOf = (gameWorld: string, features: ReadonlyArray<Feature>) => {
  const missing: Array<string> = [];
  const points = controlPointsFor(gameWorld, features, [PLAN], (tag) => missing.push(tag));
  return { points, missing };
};

test("a tag is matched only by a signpost, not by another pin with the same tag", () => {
  expect(pointsOf("fixture_land", [feature("Harbor")])).toEqual({
    points: [],
    missing: ["fixture_crossing"],
  });
  expect(pointsOf("fixture_land", [feature("Harbor"), feature("RoadSign")])).toEqual({
    points: [
      {
        name: "fixture_crossing",
        featureId: "fixture-land/RoadSign/fixture_crossing",
        world: { x: 100, y: 50 },
        layer: "outdoor",
        pixel: { x: 89, y: 51.5 },
        heldOut: false,
      },
    ],
    missing: [],
  });
});

test("a world without tags has no control points, also one named like an object property", () => {
  for (const world of ["fixture-land", "constructor", "toString", "__proto__"]) {
    expect(pointsOf(world, [feature("RoadSign")]), world).toEqual({ points: [], missing: [] });
  }
});
