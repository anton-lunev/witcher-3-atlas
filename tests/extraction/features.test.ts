import { Schema } from "effect";
import { expect, test } from "vitest";
import { StringId } from "../../src/data/schema.ts";
import { pinFeature, pinNameKey } from "../../tools/extract/features.ts";
import type { RawPin } from "../../tools/extract/pins.ts";

const source = {
  bundle: "startup.bundle",
  depotPath: "game/hub_pins/fixture_land.w2em",
  recordIndex: 0,
  contentHash: "0123456789abcdef",
};
const signpost: RawPin = {
  source,
  entityName: "Fixture_Crossing",
  entityType: "RoadSign",
  entityTags: ["fixture_crossing"],
  position: { x: 100, y: 50, z: 5 },
  radius: undefined,
  customNameId: undefined,
  fastTravelSpotName: undefined,
  fastTravelGroupName: undefined,
  teleport: {
    tag: "fixture_crossing_tp",
    position: { x: 102, y: 48, z: 5.5 },
    rotation: { pitch: 0, yaw: 90, roll: 0 },
  },
};

test("the name key is map_location_ and the lower-cased name", () => {
  expect(pinNameKey("downwarren")).toBe("map_location_downwarren");
  expect(pinNameKey("Fixture_Crossing")).toBe("map_location_fixture_crossing");
  expect(pinNameKey(" harbor_district_noticeboard")).toBe(
    "map_location_ harbor_district_noticeboard",
  );
});

test("a pin becomes a feature that keeps its tag, both positions and its source", () => {
  const name = Schema.decodeSync(StringId)("9000001");
  expect(pinFeature(signpost, "hearts-of-stone", name)).toEqual({
    sourceTag: "Fixture_Crossing",
    kind: "pin",
    pinType: "RoadSign",
    position: { x: 100, y: 50, z: 5 },
    teleportPosition: { x: 102, y: 48, z: 5.5 },
    nameStringId: "9000001",
    expansion: "hearts-of-stone",
    source,
  });
  const plain = pinFeature({ ...signpost, teleport: undefined }, "base", undefined);
  expect(Object.keys(plain).toSorted()).toEqual([
    "expansion",
    "kind",
    "pinType",
    "position",
    "source",
    "sourceTag",
  ]);
});
