import { expect, test } from "vitest";
import type { Feature } from "../../src/data/schema.ts";
import type { LayerPlan } from "../../tools/tiles/calibration.ts";
import { controlPointsFor } from "../../tools/tiles/control-points.ts";
import { feature } from "../builders.ts";

const PLAN: LayerPlan = {
  kind: "outdoor",
  tileSize: 64,
  origin: { x: -256, y: 256 },
  resolutions: [8, 4],
  tiles: [],
  outsideGrid: 0,
  outsideLods: 0,
};

const crossing = (pinType: string) => feature("fixture_crossing", pinType, 100, 50, { z: 5 });

/** `controlPointsFor` and the tags it reported missing. */
const pointsOf = (gameWorld: string, features: ReadonlyArray<Feature>) => {
  const missing: Array<string> = [];
  const points = controlPointsFor(gameWorld, features, [PLAN], (tag) => missing.push(tag));
  return { points, missing };
};

test("a tag is matched only by a signpost, not by another pin with the same tag", () => {
  expect(pointsOf("fixture_land", [crossing("Harbor")])).toEqual({
    points: [],
    missing: ["fixture_crossing"],
  });
  expect(pointsOf("fixture_land", [crossing("Harbor"), crossing("RoadSign")])).toEqual({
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
    expect(pointsOf(world, [crossing("RoadSign")]), world).toEqual({ points: [], missing: [] });
  }
});
