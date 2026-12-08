import { expect, test } from "vitest";
import { RawValue } from "../../tools/extract/cr2w-values.ts";
import type { Cr2wChunk, Resource } from "../../tools/extract/cr2w.ts";
import { chunksOf, storedFields, vectorOf } from "../../tools/extract/stored-fields.ts";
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

test("importPath reads the depot path of a reference to an import", () => {
  const fields = storedFields("ep1.reddlc", "chunk 27", {
    world: { import: "levels/novigrad/novigrad.w2w", className: "CGameWorld" },
    none: null,
    local: { chunk: 3 },
    raw: new RawValue("soft:CWorld", Uint8Array.of(1), "cut short"),
  });
  expect(fields.importPath("world")).toBe("levels/novigrad/novigrad.w2w");
  expect(fields.importPath("none")).toBeUndefined();
  expect(fields.importPath("missing")).toBeUndefined();
  for (const field of ["local", "raw"]) {
    expect(caught(() => fields.importPath(field))).toMatchObject({
      _tag: "CorruptInput",
      file: "ep1.reddlc",
      reason: `chunk 27: ${field} is not a reference to an import`,
    });
  }
});

test("chunksOf returns the chunks of one class in chunk order", () => {
  const chunk = (index: number, className: string): Cr2wChunk => ({
    index,
    className,
    parent: index === 0 ? -1 : 0,
    properties: {},
    tail: new Uint8Array(),
  });
  const resource: Resource = {
    file: "bob.reddlc",
    names: [],
    imports: [],
    chunks: [
      chunk(0, "CDLCDefinition"),
      chunk(1, "CMounter"),
      chunk(2, "COther"),
      chunk(3, "CMounter"),
    ],
  };
  expect(chunksOf(resource, "CMounter").map((found) => found.index)).toEqual([1, 3]);
  expect(chunksOf(resource, "CMissing")).toEqual([]);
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
