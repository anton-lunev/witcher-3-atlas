import { expect, test } from "vitest";
import { pinsById } from "../../src/data/by-id.ts";
import { feature } from "../builders.ts";

test("a duplicate pin ID selects its first location until the pin list changes", () => {
  const first = feature("crossing", "RoadSign", 10);
  const second = feature("mill", "RoadSign", 20);
  const duplicate = feature("crossing", "RoadSign", 30);
  const pins = pinsById([first, second, duplicate]);
  expect(pins.get(first.id)?.position.x).toBe(10);
  expect(pins.get(second.id)?.position.x).toBe(20);
  expect(pins.get("missing")).toBeUndefined();
  expect(pinsById([duplicate]).get(first.id)?.position.x).toBe(30);
});
