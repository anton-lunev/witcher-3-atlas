import { expect, test } from "vitest";
import { nearestPinOrder } from "../../src/map/pin-order.ts";
import { feature } from "../builders.ts";

test("a fixture tour starts at the camera, visits the nearest unused pin and breaks ties by ID", () => {
  const west = feature("west", "RoadSign", -100, 20);
  const near = feature("near", "RoadSign", 5, 0);
  const north = feature("north", "RoadSign", 5, 15);
  const east = feature("east", "RoadSign", 20, 0);
  const pins = [west, north, east, near];
  expect(nearestPinOrder(pins, [0, 0])).toEqual([near, east, north, west]);
  expect(nearestPinOrder(pins, [-95, 20])).toEqual([west, north, near, east]);
  expect(pins).toEqual([west, north, east, near]);
});
