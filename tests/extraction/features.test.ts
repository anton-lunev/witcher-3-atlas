import { existsSync } from "node:fs";
import { join } from "node:path";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { StringId } from "../../src/data/schema.ts";
import {
  buildFeatures,
  pinFeature,
  pinNameKey,
  writeFeatures,
} from "../../tools/extract/features.ts";
import type { StringTable } from "../../tools/extract/locales.ts";
import type { RawPin } from "../../tools/extract/pins.ts";
import { discoverRegions } from "../../tools/extract/regions.ts";
import { withStageContext } from "./helpers.ts";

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

test("the stage uses a custom name that the English table has", async () => {
  const english: StringTable = {
    version: 164,
    languageKey: 0,
    strings: new Map([[2147483700, "Custom Name"]]),
    keys: new Map(),
  };
  const asked: Array<number> = [];
  const useString = (id: number) => {
    asked.push(id);
    return english.strings.has(id) ? Schema.decodeSync(StringId)(String(id)) : undefined;
  };
  await withStageContext({ english, useString }, (context) => {
    const regionDir = join(context.dataDir, "regions", "fixture-land");
    const [region] = discoverRegions(context.game);
    const result = buildFeatures(context, region!);
    const file = writeFeatures(region!, regionDir, result.features);
    expect(file).toMatch(/^features\.[0-9a-f]{16}\.json$/);
    expect(existsSync(join(regionDir, file))).toBe(true);
    expect(result.features.map((feature) => [feature.sourceTag, feature.nameStringId])).toEqual([
      ["Repair Table", "2147483700"],
      ["fixture_cave_back", undefined],
      ["fixture_cave_mouth", undefined],
      ["fixture_far_door", undefined],
      ["fixture_house_door", undefined],
      ["fixture_quest_vault_entrance", undefined],
      ["fixture_quest_board", undefined],
      ["fixture_crossing", undefined],
      ["fixture_treasure", undefined],
      ["Whetstone", undefined],
      ["Whetstone", undefined],
    ]);
    expect(asked).toEqual([2147483700]);
    const report = context.coverage.build("0.0.0.1");
    expect(report.unresolved).toEqual([]);
    expect(report.sources).toEqual([
      { family: "pins", found: 11, emitted: 11, skipped: [] },
      { family: "pins", region: "fixture-land", found: 11, emitted: 11, skipped: [] },
    ]);
  });
});
