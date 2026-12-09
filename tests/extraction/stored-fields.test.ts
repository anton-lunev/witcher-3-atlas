import { expect, test } from "vitest";
import { RawValue } from "../../tools/extract/cr2w-values.ts";
import type { Cr2wChunk, Resource } from "../../tools/extract/cr2w.ts";
import { chunkFields, storedFields, vectorOf } from "../../tools/extract/stored-fields.ts";
import { caught, corruptInput } from "./helpers.ts";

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

test("importPathOrNone reads a reference to an import and passes over one to a chunk", () => {
  const fields = storedFields("levels/fixture_land/a.w2l", "chunk 2", {
    template: { import: "fixtures/buildings/hut_interior.w2ent", className: "CEntityTemplate" },
    none: null,
    local: { chunk: 3 },
    raw: new RawValue("handle:CEntityTemplate", Uint8Array.of(1), "cut short"),
  });
  expect(fields.importPathOrNone("template")).toBe("fixtures/buildings/hut_interior.w2ent");
  expect(fields.importPathOrNone("none")).toBeUndefined();
  expect(fields.importPathOrNone("local")).toBeUndefined();
  expect(fields.importPathOrNone("missing")).toBeUndefined();
  expect(caught(() => fields.importPathOrNone("raw"))).toMatchObject({
    _tag: "CorruptInput",
    file: "levels/fixture_land/a.w2l",
    reason: "chunk 2: raw is not a reference to an import",
  });
});

test("chunkFields names the resource's file and the chunk's index in errors", () => {
  const chunk: Cr2wChunk = {
    index: 14,
    className: "CR4MappinsDLCMounter",
    parent: 0,
    properties: { worldFilePath: 1 },
    tail: new Uint8Array(),
  };
  const resource: Resource = { file: "bob.reddlc", names: [], imports: [], chunks: [chunk] };
  const fields = chunkFields(resource, chunk);
  expect(caught(() => fields.importPath("worldFilePath"))).toMatchObject({
    _tag: "CorruptInput",
    file: "bob.reddlc",
    reason: "chunk 14: worldFilePath is not a reference to an import",
  });
});

test("a record of an array is named inside the struct that holds the array", () => {
  const fields = storedFields("pins.w2em", "chunk 0", {
    areas: [{ name: "a" }, { name: 2 }],
    notList: 3,
  });
  const [first, second] = fields.records("areas");
  expect(first?.string("name")).toBe("a");
  expect(caught(() => second?.string("name"))).toMatchObject({
    _tag: "CorruptInput",
    reason: "chunk 0, record 1 of areas: name is not a string",
  });
  expect(caught(() => fields.records("notList"))).toMatchObject({
    reason: "chunk 0: notList is not an array",
  });
  const nested = storedFields("pins.w2em", "chunk 0", { outer: { inner: [7] } });
  expect(caught(() => nested.struct("outer")?.records("inner"))).toMatchObject({
    reason: "chunk 0, outer, record 0 of inner is not a struct",
  });
});

test("finite reads a finite number and refuses NaN and the infinities, which number passes", () => {
  const fields = storedFields("levels/fixture_land/a.w2l", "chunk 4", {
    height: 2.5,
    nan: Number.NaN,
    up: Number.POSITIVE_INFINITY,
    down: Number.NEGATIVE_INFINITY,
  });
  expect(fields.finite("height")).toBe(2.5);
  expect(fields.finite("missing")).toBeUndefined();
  for (const field of ["nan", "up", "down"]) {
    expect(fields.number(field)).not.toBeUndefined();
    expect(corruptInput(() => fields.finite(field))).toMatchObject({
      file: "levels/fixture_land/a.w2l",
      offset: 0,
      reason: `chunk 4: ${field} is not a finite number`,
    });
  }
});

test("boolean, chunk and chunks read flags and pointers to chunks of the same file", () => {
  const fields = storedFields("fixture_errand.journal", "chunk 4", {
    flag: true,
    entry: { chunk: 2 },
    none: null,
    children: [{ chunk: 5 }, { chunk: 6 }],
    imported: { import: "a.w2ent", className: "CEntityTemplate" },
    mixed: [{ chunk: 5 }, null],
    word: "yes",
  });
  expect([fields.boolean("flag"), fields.boolean("missing")]).toEqual([true, undefined]);
  expect([fields.chunk("entry"), fields.chunk("none"), fields.chunk("missing")]).toEqual([
    2,
    undefined,
    undefined,
  ]);
  expect([fields.chunks("children"), fields.chunks("missing")]).toEqual([[5, 6], []]);
  expect(caught(() => fields.boolean("word"))).toMatchObject({
    _tag: "CorruptInput",
    reason: "chunk 4: word is not a boolean",
  });
  expect(caught(() => fields.chunk("imported"))).toMatchObject({
    reason: "chunk 4: imported is not a reference to a chunk",
  });
  expect(caught(() => fields.chunks("mixed"))).toMatchObject({
    reason: "chunk 4: mixed is not a list of references to chunks",
  });
});

test("vectors reads an array of Vectors, a missing component as 0 and a missing array as empty", () => {
  const fields = storedFields("pins.w2qm", "record 3", {
    positions: [
      { X: 1, Y: 2, Z: 3, W: 1 },
      { X: -4.5, Z: 7 },
    ],
  });
  expect(fields.vectors("positions")).toEqual([
    { x: 1, y: 2, z: 3 },
    { x: -4.5, y: 0, z: 7 },
  ]);
  expect(fields.vectors("missing")).toEqual([]);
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
