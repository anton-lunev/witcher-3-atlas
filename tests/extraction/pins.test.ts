import { expect, test } from "vitest";
import { type Resource, parseResource } from "../../tools/extract/cr2w.ts";
import { CorruptInput } from "../../tools/extract/errors.ts";
import { readHubPins } from "../../tools/extract/pins.ts";
import {
  type FixtureProperty,
  prop,
  vector,
  writeResource,
} from "../../tools/fixtures/write-resource.ts";
import { caught } from "./helpers.ts";

const SOURCE = {
  bundle: "startup.bundle",
  depotPath: "game/hub_pins/fixture_land.w2em",
  contentHash: "0123456789abcdef",
};
const resourceOf = (className: string, properties: ReadonlyArray<FixtureProperty>): Resource =>
  parseResource(writeResource({ chunks: [{ className, properties }] }), "pins.w2em");
const pinFile = (records: ReadonlyArray<ReadonlyArray<FixtureProperty>>): Resource =>
  resourceOf("CEntityMapPinsResource", [
    prop(
      "mappinsInfo",
      "array:2,0,SEntityMapPinInfo",
      records.map((properties) => ({ struct: properties })),
    ),
  ]);

const signpost = [
  prop("entityName", "CName", "fixture_crossing"),
  prop("entityTags", "TagList", ["fixture_crossing", "Fixture_Crossing"]),
  prop("entityPosition", "Vector", vector(100, 50, 5)),
  prop("entityType", "CName", "RoadSign"),
  prop("fastTravelSpotName", "CName", "Crossing"),
  prop("fastTravelGroupName", "CName", "fl"),
  prop("fastTravelTeleportWayPointTag", "CName", "fixture_crossing_tp"),
  prop("fastTravelTeleportWayPointPosition", "Vector", vector(102, 48, 5.5)),
  prop("fastTravelTeleportWayPointRotation", "EulerAngles", {
    struct: [prop("Yaw", "Float", 90)],
  }),
];
const table = [
  prop("entityName", "CName", "Repair Table"),
  prop("entityCustomNameId", "Uint32", 2147483700),
  prop("entityPosition", "Vector", vector(10, -40, 1)),
  prop("entityRadius", "Float", 12.5),
  prop("entityType", "CName", "ArmorRepairTable"),
];

/** The reason of the `CorruptInput` that reading `resource` throws. */
const reasonOf = (resource: Resource): string => {
  const error = caught(() => readHubPins(resource, SOURCE));
  expect(error).toMatchObject({ _tag: "CorruptInput", file: "pins.w2em", offset: 0 });
  return error instanceof CorruptInput ? error.reason : "";
};

test("records come back in order with their source and stored fields", () => {
  expect(readHubPins(pinFile([signpost, table]), SOURCE)).toEqual([
    {
      source: { ...SOURCE, recordIndex: 0 },
      entityName: "fixture_crossing",
      entityType: "RoadSign",
      entityTags: ["fixture_crossing", "Fixture_Crossing"],
      position: { x: 100, y: 50, z: 5 },
      radius: undefined,
      customNameId: undefined,
      fastTravelSpotName: "Crossing",
      fastTravelGroupName: "fl",
      teleport: {
        tag: "fixture_crossing_tp",
        position: { x: 102, y: 48, z: 5.5 },
        rotation: { pitch: 0, yaw: 90, roll: 0 },
      },
    },
    {
      source: { ...SOURCE, recordIndex: 1 },
      entityName: "Repair Table",
      entityType: "ArmorRepairTable",
      entityTags: [],
      position: { x: 10, y: -40, z: 1 },
      radius: 12.5,
      customNameId: 2147483700,
      fastTravelSpotName: undefined,
      fastTravelGroupName: undefined,
      teleport: undefined,
    },
  ]);
});

test("a teleport without a tag or a rotation has an empty tag and no rotation", () => {
  const [pin] = readHubPins(
    pinFile([[...table, prop("fastTravelTeleportWayPointPosition", "Vector", vector(1, 2, 3))]]),
    SOURCE,
  );
  expect(pin?.teleport).toEqual({
    tag: "",
    position: { x: 1, y: 2, z: 3 },
    rotation: { pitch: 0, yaw: 0, roll: 0 },
  });
});

test("a pin file without a list, or with an empty one, has no pins", () => {
  expect(readHubPins(resourceOf("CEntityMapPinsResource", []), SOURCE)).toEqual([]);
  expect(readHubPins(pinFile([]), SOURCE)).toEqual([]);
});

test("another class and a list of the wrong type are corrupt input", () => {
  expect(reasonOf(resourceOf("CQuestMapPinsResource", []))).toContain("CQuestMapPinsResource");
  expect(
    reasonOf(resourceOf("CEntityMapPinsResource", [prop("mappinsInfo", "Uint32", 3)])),
  ).toContain("mappinsInfo");
  expect(reasonOf({ file: "pins.w2em", names: [""], imports: [], chunks: [] })).toContain(
    "no chunk",
  );
});

test("an incomplete record is corrupt input and is named", () => {
  const without = (name: string): ReadonlyArray<FixtureProperty> =>
    table.filter((property) => property.name !== name);
  expect(reasonOf(pinFile([without("entityType")]))).toMatch(/record 0.*entityType/);
  expect(reasonOf(pinFile([table, without("entityName")]))).toMatch(/record 1.*entityName/);
  expect(reasonOf(pinFile([table, table, without("entityPosition")]))).toMatch(
    /record 2.*entityPosition/,
  );
  expect(
    reasonOf(pinFile([[...without("entityPosition"), prop("entityPosition", "Float", 1)]])),
  ).toMatch(/record 0.*entityPosition/);
  const infinite = { struct: [prop("X", "Float", Number.POSITIVE_INFINITY)] };
  expect(
    reasonOf(pinFile([[...without("entityPosition"), prop("entityPosition", "Vector", infinite)]])),
  ).toMatch(/record 0.*entityPosition/);
  // Three bytes are no struct, so the position is kept as bytes: it fails, it is not the origin.
  const damaged = { raw: Uint8Array.of(0, 1, 2) };
  expect(
    reasonOf(pinFile([[...without("entityPosition"), prop("entityPosition", "Vector", damaged)]])),
  ).toMatch(/record 0.*entityPosition/);
  expect(
    reasonOf(resourceOf("CEntityMapPinsResource", [prop("mappinsInfo", "array:2,0,Uint32", [7])])),
  ).toMatch(/record 0/);
});

test("an optional field of the wrong type is corrupt input and is named", () => {
  for (const [field, value] of [
    prop("entityTags", "CName", "one"),
    prop("entityRadius", "CName", "far"),
    prop("entityCustomNameId", "CName", "id"),
    prop("fastTravelSpotName", "Float", 1),
    prop("fastTravelGroupName", "Float", 1),
    prop("fastTravelTeleportWayPointTag", "Float", 1),
    prop("fastTravelTeleportWayPointPosition", "Float", 1),
    prop("fastTravelTeleportWayPointRotation", "Float", 1),
  ].map((property) => [property.name, property] as const)) {
    const record = [
      ...table,
      prop("fastTravelTeleportWayPointPosition", "Vector", vector(1, 2, 3)),
    ].filter((property) => property.name !== field);
    expect(reasonOf(pinFile([[...record, value]]))).toMatch(new RegExp(`record 0.*${field}`));
  }
});
