import { expect, test } from "vitest";
import { RawValue } from "../../tools/extract/cr2w-values.ts";
import { parseResource } from "../../tools/extract/cr2w.ts";
import { CorruptInput } from "../../tools/extract/errors.ts";
import {
  type FixtureProperty,
  prop,
  vector,
  writeResource,
} from "../../tools/fixtures/write-resource.ts";
import { caught, corruptInput, hex, toHex } from "./helpers.ts";

// One chunk of class CThing whose only property is count: Uint32 = 7. 268 bytes, written by hand from the
// Container layout section and checked with the research reader, which reproduced every CRC and name hash.
// Lines: header | strings, names, imports, properties and exports table headers | five empty table headers |
// strings at 160 | names at 181 | the properties record at 213 | the export record at 229 | chunk data at 253.
const HAND_BUILT = `
  43523257 a4000000 00000000 00000000 00000000 00000000 0c010000 0c010000 46a8df85 06000000
  a0000000 15000000 5202bd1d
  b5000000 04000000 600dbf55
  00000000 00000000 00000000
  d5000000 01000000 554bbbec
  e5000000 01000000 52ce31e7
  00000000 00000000 00000000  00000000 00000000 00000000  00000000 00000000 00000000
  00000000 00000000 00000000  00000000 00000000 00000000
  00  435468696e67 00  636f756e74 00  55696e743332 00
  00000000 00000000  01000000 26b5d885  08000000 1c6700c7  0e000000 646d5916
  00000000 00000000 00000000 00000000
  0100 0020 00000000 0f000000 fd000000 00000000 f665f14f
  00  0200 0300 08000000 07000000  0000
`;
const handBuilt = (): Uint8Array => hex(HAND_BUILT);
const patched = (offset: number, bytes: ReadonlyArray<number>): Uint8Array => {
  const copy = handBuilt();
  copy.set(bytes, offset);
  return copy;
};
const thing = {
  index: 0,
  className: "CThing",
  parent: -1,
  properties: { count: 7 },
  tail: new Uint8Array(0),
};

/** The offset of the `CorruptInput` that parsing `bytes` throws. */
const offsetOf = (bytes: Uint8Array): number =>
  corruptInput(() => parseResource(bytes, "bad.w2x")).offset;

test("the hand-built resource parses", () => {
  expect(handBuilt()).toHaveLength(268);
  const resource = parseResource(handBuilt(), "thing.w2x");
  expect(resource.file).toBe("thing.w2x");
  expect(resource.names).toEqual(["", "CThing", "count", "Uint32"]);
  expect(resource.imports).toEqual([]);
  expect(resource.chunks).toEqual([thing]);
});

test("the writer reproduces the hand-built resource byte for byte", () => {
  const written = writeResource({
    chunks: [{ className: "CThing", properties: [prop("count", "Uint32", 7)] }],
  });
  expect(toHex(written)).toBe(toHex(handBuilt()));
});

const WORLD = "levels/fixture_land/fixture_land.w2w";

test("every value the writer can write comes back", () => {
  const bytes = writeResource({
    imports: [{ path: WORLD, className: "CGameWorld", flags: 4 }],
    chunks: [
      {
        className: "CRoot",
        properties: [
          prop("flag", "Bool", true),
          prop("small", "Uint8", 200),
          prop("tiny", "Int8", -1),
          prop("word", "Uint16", 65535),
          prop("short", "Int16", -2),
          prop("signed", "Int32", -5),
          prop("count", "Uint32", 4000000000),
          prop("ratio", "Float", 0.5),
          prop("big", "Uint64", 18446744073709551615n),
          prop("label", "CName", "some_name"),
          prop("plain", "String", "Fixture Land"),
          prop("empty", "String", ""),
          prop("accent", "String", "café"),
          prop("control", "String", "a\u0092b"),
          prop("wide", "String", "żółw"),
          prop("title", "LocalizedString", { stringId: 9000001 }),
          prop("guid", "CGUID", "DC68A555-450512C2-0354139F-CDA274E2"),
          prop("tags", "TagList", ["one", "Two"]),
          prop("noTags", "TagList", []),
          prop("numbers", "array:2,0,Float", [1.5, -2]),
          prop("bytes", "array:2,0,Uint8", [1, 2, 3]),
          prop("signedBytes", "array:2,0,Int8", [-1, 2]),
          prop("points", "array:2,0,Vector", [vector(1, 2, 3), vector(4, 5, 6, 0)]),
          prop("child", "handle:CChild", { chunk: 1 }),
          prop("world", "handle:CGameWorld", { import: 0 }),
          prop("nothing", "ptr:CChild", null),
          prop("soft", "soft:CGameWorld", { import: 0 }),
          prop("softNull", "soft:CGameWorld", null),
          prop("placement", "EngineTransform", {
            transform: {
              position: { x: 1, y: 2, z: 3 },
              rotation: { roll: 10, pitch: 20, yaw: 30 },
            },
          }),
          prop("mode", "EFixtureMode", "FM_Second"),
          prop("flags", "EFixtureFlags", ["FF_A", "FF_B"]),
          prop("noFlags", "EFixtureFlags", []),
          prop("modes", "array:2,0,EFixtureMode", ["FM_First", "FM_Second"]),
          prop("others", "array:2,0,EOther", ["O_A"]),
          prop("angles", "EulerAngles", { struct: [prop("Yaw", "Float", 90)] }),
          prop("count", "Uint32", 2),
        ],
      },
      {
        className: "CChild",
        parent: 0,
        properties: [prop("value", "Int32", 1)],
        tail: Uint8Array.of(9, 9, 9),
      },
    ],
  });
  const resource = parseResource(bytes, "round.w2x");
  expect(resource.imports).toEqual([{ path: WORLD, className: "CGameWorld", flags: 4 }]);
  expect(
    resource.chunks.map((chunk) => [chunk.index, chunk.className, chunk.parent, chunk.tail]),
  ).toEqual([
    [0, "CRoot", -1, new Uint8Array(0)],
    // The tail is a view of the given bytes.
    [1, "CChild", 0, Uint8Array.of(9, 9, 9)],
  ]);
  expect(resource.chunks[1]?.tail.buffer).toBe(bytes.buffer);
  expect(resource.chunks[1]?.properties).toEqual({ value: 1 });
  expect(resource.chunks[0]?.properties).toEqual({
    flag: true,
    small: 200,
    tiny: -1,
    word: 65535,
    short: -2,
    signed: -5,
    count: 4000000000,
    ratio: 0.5,
    big: 18446744073709551615n,
    label: "some_name",
    plain: "Fixture Land",
    empty: "",
    accent: "café",
    control: "a\u0092b",
    wide: "żółw",
    title: { stringId: 9000001 },
    guid: "DC68A555-450512C2-0354139F-CDA274E2",
    tags: ["one", "Two"],
    noTags: [],
    numbers: [1.5, -2],
    bytes: Uint8Array.of(1, 2, 3),
    signedBytes: Int8Array.of(-1, 2),
    points: [
      { X: 1, Y: 2, Z: 3, W: 1 },
      { X: 4, Y: 5, Z: 6, W: 0 },
    ],
    child: { chunk: 1 },
    world: { import: WORLD, className: "CGameWorld" },
    nothing: null,
    soft: { import: WORLD, className: "CGameWorld" },
    softNull: null,
    placement: { position: { x: 1, y: 2, z: 3 }, rotation: { roll: 10, pitch: 20, yaw: 30 } },
    mode: "FM_Second",
    flags: ["FF_A", "FF_B"],
    noFlags: [],
    modes: ["FM_First", "FM_Second"],
    others: ["O_A"],
    angles: { Yaw: 90 },
    "count#2": 2,
  });
});

const GUID_BYTES = "01000000 02000000 03000000 04000000";
const GUID_TEXT = "00000001-00000002-00000003-00000004";

test("the engine's other value types decode from their stored bytes", () => {
  const bytes = writeResource({
    chunks: [
      {
        className: "CRoot",
        properties: [
          prop("number", "Uint32", 5),
          prop("id", "IdTag", { raw: hex(`01 ${GUID_BYTES}`) }),
          prop("none", "EntityHandle", { raw: hex("00") }),
          prop("placed", "EntityHandle", { raw: hex(`01 ${GUID_BYTES} ${"00".repeat(16)}`) }),
          prop("spawned", "EntityHandle", { raw: hex(`02 01 ${GUID_BYTES}`) }),
          prop("bone", "EngineQsTransform", {
            raw: hex("03 0000803f 00000040 00004040 00000000 00000000 00000000 0000803f"),
          }),
          prop("deferred", "DeferredDataBuffer", { raw: hex("0200") }),
          prop("data", "DataBuffer", { raw: hex("03000000 aabbcc") }),
          prop("shared", "SharedDataBuffer", { raw: hex("00000000") }),
          // Name 3 is Uint32: the type of the first property.
          prop("variant", "CVariant", { raw: hex("0300 08000000 2a000000") }),
          prop("noVariant", "CVariant", { raw: hex("0000 04000000") }),
          prop("lod", "SMeshTypeResourceLODLevel", { raw: hex("00000040") }),
          prop("fixed", "static:4,Uint32", {
            raw: hex("04000000 01000000 02000000 03000000 04000000"),
          }),
          prop("pair", "[2]Float", { raw: hex("02000000 0000803f 00000040") }),
          prop("wide", "Int64", { raw: hex("ffffffffffffffff") }),
          prop("precise", "Double", { raw: hex("000000000000f83f") }),
          prop("reference", "#CThing", { raw: hex("00000000") }),
        ],
      },
    ],
  });
  const resource = parseResource(bytes, "engine.w2x");
  expect(resource.names[3]).toBe("Uint32");
  expect(resource.chunks[0]?.properties).toEqual({
    number: 5,
    id: { dynamic: true, guid: GUID_TEXT },
    none: null,
    placed: { guid: GUID_TEXT },
    spawned: { guid: GUID_TEXT },
    bone: { position: { x: 1, y: 2, z: 3 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
    deferred: { buffer: 2 },
    data: Uint8Array.of(0xaa, 0xbb, 0xcc),
    shared: new Uint8Array(0),
    variant: { variantType: "Uint32", value: 42 },
    noVariant: null,
    lod: 2,
    fixed: [1, 2, 3, 4],
    pair: [1, 2],
    wide: -1n,
    precise: 1.5,
    reference: null,
  });
});

test("a value that cannot be decoded is kept as raw bytes and the list goes on", () => {
  const bytes = writeResource({
    chunks: [
      {
        className: "CRoot",
        properties: [
          prop("cut", "Float", { raw: Uint8Array.of(1, 2, 3) }),
          prop("when", "CDateTime", { raw: Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8) }),
          prop("puzzle", "SUnknownThing", { raw: Uint8Array.of(7, 7, 7) }),
          prop("badName", "CName", { raw: Uint8Array.of(0xff, 0x7f) }),
          prop("after", "Uint32", 9),
        ],
      },
    ],
  });
  expect(parseResource(bytes, "raw.w2x").chunks[0]?.properties).toEqual({
    cut: { type: "Float", raw: Uint8Array.of(1, 2, 3) },
    when: { type: "CDateTime", raw: Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8) },
    puzzle: { type: "SUnknownThing", raw: Uint8Array.of(7, 7, 7) },
    badName: { type: "CName", raw: Uint8Array.of(0xff, 0x7f) },
    after: 9,
  });
});

test("a property named __proto__ is an own property, and a raw value read from a Buffer is a plain view", () => {
  const bytes = writeResource({
    chunks: [
      {
        className: "CRoot",
        properties: [
          prop("__proto__", "Uint32", 5),
          prop("__proto__", "Uint32", 6),
          prop("cut", "Float", { raw: Uint8Array.of(1, 2, 3) }),
        ],
      },
    ],
  });
  const properties = parseResource(Buffer.from(bytes), "proto.w2x").chunks[0]?.properties ?? {};
  expect(Object.getPrototypeOf(properties)).toBe(Object.prototype);
  expect(Object.hasOwn(properties, "__proto__")).toBe(true);
  expect(Object.entries(properties)).toEqual([
    ["__proto__", 5],
    ["__proto__#2", 6],
    ["cut", expect.any(RawValue)],
  ]);
  const cut = properties["cut"];
  expect(cut instanceof RawValue && Object.getPrototypeOf(cut.raw)).toBe(Uint8Array.prototype);
});

test("a value the encodings table does not allow stays raw", () => {
  const bytes = writeResource({
    imports: [{ path: WORLD, className: "CGameWorld", flags: 4 }],
    chunks: [
      {
        className: "CRoot",
        properties: [
          prop("maybe", "Bool", { raw: hex("02") }),
          prop("handle", "EntityHandle", { raw: hex(`03 ${GUID_BYTES}`) }),
          prop("placement", "EngineTransform", { raw: hex("08") }),
          prop("fixed", "static:2,Uint32", { raw: hex("01000000 07000000") }),
          prop("dates", "array:2,0,CDateTime", { raw: hex("01000000 0102030405060708") }),
          prop("noDates", "array:2,0,CDateTime", { raw: hex("00000000") }),
          prop("farChunk", "handle:CRoot", { raw: hex("02000000") }),
          prop("farImport", "handle:CGameWorld", { raw: hex("feffffff") }),
          prop("farSoft", "soft:CGameWorld", { raw: hex("0200") }),
          prop("variant", "CVariant", { raw: hex("0100 07000000 070707") }),
        ],
      },
    ],
  });
  const properties = parseResource(bytes, "refused.w2x").chunks[0]?.properties;
  expect(properties).toMatchObject({
    maybe: { type: "Bool", raw: hex("02") },
    handle: { type: "EntityHandle" },
    placement: { type: "EngineTransform" },
    fixed: { type: "static:2,Uint32" },
    dates: { type: "array:2,0,CDateTime" },
    noDates: [],
    farChunk: { type: "handle:CRoot" },
    farImport: { type: "handle:CGameWorld" },
    farSoft: { type: "soft:CGameWorld" },
    // Name 1 is CRoot: three bytes are no enum, bit field or struct, so the payload alone stays raw.
    variant: { variantType: "CRoot", value: { type: "CRoot", raw: hex("070707") } },
  });
  // A value kept as bytes is a RawValue that says why.
  const maybe = properties?.["maybe"];
  expect(maybe).toBeInstanceOf(RawValue);
  expect(maybe instanceof RawValue ? maybe.reason : "").toContain("Bool 2");
});

test("a type found to be a bit field is read as one in an array, and a third duplicate is #3", () => {
  const bytes = writeResource({
    chunks: [
      {
        className: "CRoot",
        properties: [
          prop("flags", "EFixtureFlags", ["FF_A"]),
          prop("flagLists", "array:2,0,EFixtureFlags", [["FF_A", "FF_B"], ["FF_C"], []]),
          prop("__proto__", "Uint32", 1),
          prop("__proto__", "Uint32", 2),
          prop("__proto__", "Uint32", 3),
        ],
      },
    ],
  });
  const properties = parseResource(bytes, "flags.w2x").chunks[0]?.properties ?? {};
  expect(Object.entries(properties)).toEqual([
    ["flags", ["FF_A"]],
    ["flagLists", [["FF_A", "FF_B"], ["FF_C"], []]],
    ["__proto__", 1],
    ["__proto__#2", 2],
    ["__proto__#3", 3],
  ]);
});

test("a value the writer cannot write is a plain error", () => {
  const write = (property: FixtureProperty): unknown =>
    caught(() => writeResource({ chunks: [{ className: "CRoot", properties: [property] }] }));
  for (const property of [
    prop("count", "Uint32", "seven"),
    prop("guid", "CGUID", "not-a-guid"),
    prop("soft", "soft:CRoot", { chunk: 0 }),
    prop("child", "handle:CRoot", { chunk: 1 }),
    prop("thing", "SThing", { stringId: 1 }),
    prop("name", "CName", "ŵ"),
  ]) {
    const error = write(property);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(CorruptInput);
  }
});

test("a chunk that is not a property list is all tail, and bytes after the file size are ignored", () => {
  expect(parseResource(patched(253, [0x40]), "clip.w2x").chunks).toEqual([
    { ...thing, properties: {}, tail: patched(253, [0x40]).subarray(253) },
  ]);
  const longer = Uint8Array.from([...handBuilt(), 0x49, 0x52, 0x59, 0x4c, 0x0c, 0x01, 0x00, 0x00]);
  expect(parseResource(longer, "layer.w2l").chunks).toEqual([thing]);
});

test("a short file, a wrong magic and a cut file are corrupt input", () => {
  expect(caught(() => parseResource(handBuilt().subarray(0, 100), "cut.w2x"))).toMatchObject({
    _tag: "CorruptInput",
    file: "cut.w2x",
    offset: 0,
  });
  expect(caught(() => parseResource(patched(0, [0x58]), "magic.w2x"))).toMatchObject({
    _tag: "CorruptInput",
    file: "magic.w2x",
    offset: 0,
  });
  for (const length of [160, 200, 240, 267]) {
    expect(caught(() => parseResource(handBuilt().subarray(0, length), "cut.w2x"))).toMatchObject({
      _tag: "CorruptInput",
      file: "cut.w2x",
      offset: 24,
    });
  }
});

test("another container version is refused by name", () => {
  const bytes = writeResource({ chunks: [{ className: "CThing", properties: [] }], version: 163 });
  expect(caught(() => parseResource(bytes, "old.w2x"))).toMatchObject({
    _tag: "UnsupportedVersion",
    file: "old.w2x",
    found: "163",
    supported: "164",
  });
});

test("a table, a name or a chunk that passes the end names its record", () => {
  // The strings table starts at 65535.
  expect(offsetOf(patched(40, [0xff, 0xff, 0x00, 0x00]))).toBe(40);
  // The names table has 400 records.
  expect(offsetOf(patched(56, [0x90, 0x01, 0x00, 0x00]))).toBe(52);
  // Name 2 has its text at 999 in a 21-byte strings table.
  expect(offsetOf(patched(197, [0xe7, 0x03, 0x00, 0x00]))).toBe(197);
  // The export's class is name 9 of 4.
  expect(offsetOf(patched(229, [0x09, 0x00]))).toBe(229);
  // The export's parent is chunk 5 of 1.
  expect(offsetOf(patched(233, [0x05, 0x00, 0x00, 0x00]))).toBe(229);
  // The export's data is 100 bytes long.
  expect(offsetOf(patched(237, [0x64, 0x00, 0x00, 0x00]))).toBe(229);
});

test("a damaged property list is corrupt input at the property", () => {
  // The property at 254: name index 9, type index 9, size 400, size 3.
  expect(offsetOf(patched(254, [0x09, 0x00]))).toBe(254);
  expect(offsetOf(patched(256, [0x09, 0x00]))).toBe(254);
  expect(offsetOf(patched(258, [0x90, 0x01, 0x00, 0x00]))).toBe(254);
  expect(offsetOf(patched(258, [0x03, 0x00, 0x00, 0x00]))).toBe(254);
  // The chunk is 13 bytes long, so it ends before the zero that ends the list.
  expect(offsetOf(patched(237, [0x0d, 0x00, 0x00, 0x00]))).toBe(266);
});
