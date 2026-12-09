import { expect, test } from "vitest";
import { RawValue } from "../../tools/extract/cr2w-values.ts";
import type { Transform } from "../../tools/extract/layers.ts";
import {
  type Vec3,
  applyTransform,
  headingOf,
  multiply,
  rotationMatrix,
  transformOf,
} from "../../tools/extract/transform.ts";
import { corruptInput } from "./helpers.ts";

const IDENTITY: Transform = {
  position: { x: 0, y: 0, z: 0 },
  rotation: { roll: 0, pitch: 0, yaw: 0 },
  scale: { x: 1, y: 1, z: 1 },
};
const rotate = (rotation: Transform["rotation"], point: Vec3): Vec3 =>
  applyTransform({ ...IDENTITY, rotation }, point);
const close = (actual: Vec3, expected: readonly [number, number, number], digits = 6): void => {
  expect(actual.x).toBeCloseTo(expected[0], digits);
  expect(actual.y).toBeCloseTo(expected[1], digits);
  expect(actual.z).toBeCloseTo(expected[2], digits);
};

test("yaw turns +X towards +Y", () => {
  close(rotate({ roll: 0, pitch: 0, yaw: 90 }, { x: 1, y: 0, z: 0 }), [0, 1, 0]);
});

test("the rotation is Rz(yaw) · Rx(pitch) · Ry(roll)", () => {
  close(rotate({ roll: 90, pitch: 0, yaw: 90 }, { x: 0, y: 0, z: 1 }), [0, 1, 0]);
  close(rotate({ roll: 90, pitch: 0, yaw: 90 }, { x: 1, y: 0, z: 0 }), [0, 0, -1]);
  close(rotate({ roll: 0, pitch: 90, yaw: 90 }, { x: 0, y: 1, z: 0 }), [0, 0, 1]);
  close(rotate({ roll: 0, pitch: 90, yaw: 90 }, { x: 0, y: 0, z: 1 }), [1, 0, 0]);
});

test("scale is applied first, then rotation, then position", () => {
  const transform: Transform = {
    position: { x: 10, y: 20, z: 30 },
    rotation: { roll: 0, pitch: 0, yaw: 90 },
    scale: { x: 2, y: 3, z: 4 },
  };
  close(applyTransform(transform, { x: 1, y: 1, z: 1 }), [7, 22, 34]);
});

// The Crow's Perch werewolf lair, from docs/data-sources.md: a tilted entity and its trigger component reproduce the outline the layer stores.
test("an entity and a component transform compose to the stored outline of a tilted cave", () => {
  const entity: Transform = {
    position: { x: -375.8627014160156, y: 542.002197265625, z: -12.6157 },
    rotation: { roll: 0, pitch: 10.259659767150879, yaw: 327.9185485839844 },
    scale: { x: 25.4925689697265625, y: 38.727046966552734, z: 7.5274152755737305 },
  };
  const component: Transform = { ...IDENTITY, scale: { x: 2, y: 2, z: 2 } };
  const world = (x: number, y: number): Vec3 =>
    applyTransform(entity, applyTransform(component, { x, y, z: 0 }));
  close(world(-0.5, -0.5), [-417.7024, 523.2534, -19.5133], 2);
  close(world(0.5, -0.5), [-374.503, 496.174, -19.5133], 2);
  close(world(0.5, 0.5), [-334.023, 560.751, -5.718], 2);
  close(world(-0.5, 0.5), [-377.2224, 587.8304, -5.718], 2);
});

test("headingOf is the direction of local +X, from 0 up to 360", () => {
  const yaw = (degrees: number) => rotationMatrix({ roll: 0, pitch: 0, yaw: degrees });
  expect(headingOf(yaw(0))).toBe(0);
  expect(headingOf(multiply(yaw(60), yaw(30)))).toBeCloseTo(90, 9);
  expect(headingOf(multiply(yaw(300), yaw(100)))).toBeCloseTo(40, 9);
  expect(
    headingOf(rotationMatrix({ roll: 0, pitch: 10.259659767150879, yaw: 327.9185485839844 })),
  ).toBeCloseTo(327.9185485839844, 9);
});

test("transformOf fills in what a file does not store", () => {
  expect(transformOf(undefined, "a.w2l")).toEqual({ ...IDENTITY, positionStored: false });
  expect(transformOf({}, "a.w2l")).toEqual({ ...IDENTITY, positionStored: false });
  expect(transformOf({ position: IDENTITY.position }, "a.w2l").positionStored).toBe(true);
  expect(
    transformOf(
      { position: { x: 1, y: 2, z: 3 }, rotation: { roll: 0, pitch: 0, yaw: 45 } },
      "a.w2l",
    ),
  ).toEqual({
    position: { x: 1, y: 2, z: 3 },
    positionStored: true,
    rotation: { roll: 0, pitch: 0, yaw: 45 },
    scale: { x: 1, y: 1, z: 1 },
  });
});

test("transformOf refuses a value of another shape and names the file", () => {
  for (const value of [
    "transform",
    7,
    { position: { x: "1", y: 2, z: 3 } },
    // What the reader keeps of a transform that did not decode, and other objects that are no record.
    new RawValue("EngineTransform", Uint8Array.of(9, 1, 2), "cut short"),
    null,
    new Uint8Array(3),
    new Map([["position", { x: 1, y: 2, z: 3 }]]),
  ])
    expect(corruptInput(() => transformOf(value, "levels/fixture_land/a.w2l"))).toMatchObject({
      file: "levels/fixture_land/a.w2l",
      offset: 0,
      reason: "not an EngineTransform",
    });
});
