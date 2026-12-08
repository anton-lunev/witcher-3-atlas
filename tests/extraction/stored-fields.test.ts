import { expect, test } from "vitest";
import { RawValue } from "../../tools/extract/cr2w-values.ts";
import { storedFields, vectorOf } from "../../tools/extract/stored-fields.ts";
import { caught } from "./helpers.ts";

test("vectorOf reads a stored Vector", () => {
  expect(vectorOf({ X: 1, Y: 2, Z: 3, W: 1 })).toEqual({ x: 1, y: 2, z: 3 });
  expect(vectorOf({ Y: -4.5 })).toEqual({ x: 0, y: -4.5, z: 0 });
  expect(vectorOf({})).toEqual({ x: 0, y: 0, z: 0 });
  expect(vectorOf(undefined)).toBeUndefined();
  expect(vectorOf(null)).toBeUndefined();
  expect(vectorOf("1,2,3")).toBeUndefined();
  expect(vectorOf([1, 2, 3])).toBeUndefined();
  expect(vectorOf({ X: "1", Y: 2, Z: 3 })).toBeUndefined();
});

test("a value kept as bytes is not a vector or a struct", () => {
  const raw = new RawValue("Vector", Uint8Array.of(1, 2, 3), "cut short");
  expect(vectorOf(raw)).toBeUndefined();
  const fields = storedFields("pins.w2em", "record 0", { position: raw, angles: raw });
  expect(caught(() => fields.vector("position"))).toMatchObject({
    _tag: "CorruptInput",
    file: "pins.w2em",
    offset: 0,
    reason: expect.stringMatching(/record 0.*position/),
  });
  expect(caught(() => fields.struct("angles"))).toMatchObject({
    _tag: "CorruptInput",
    reason: expect.stringMatching(/record 0, angles/),
  });
});

test("required takes any accessor and names the missing field", () => {
  const fields = storedFields("pins.w2em", "chunk 0", { name: "a", count: 2 });
  expect(fields.required("name", fields.string)).toBe("a");
  expect(fields.required("count", fields.number)).toBe(2);
  expect(fields.records("missing")).toEqual([]);
  expect(caught(() => fields.required("other", fields.string))).toMatchObject({
    _tag: "CorruptInput",
    reason: "chunk 0: other is missing",
  });
});
