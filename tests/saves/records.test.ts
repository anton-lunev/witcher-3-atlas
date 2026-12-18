import { expect, test } from "vitest";
import { CorruptSave } from "../../src/data/schema.ts";
import { SaveReader } from "../../src/saves/formats/reader.ts";
import { walkProperties, walkRecords } from "../../src/saves/formats/records.ts";
import { SAVE_LIST_LIMIT } from "../../src/saves/formats/sav3.ts";

function tree(bytes: Uint8Array) {
  const reader = new SaveReader(bytes);
  const names = ["future", "FutureType", "breathing"];
  return {
    reader,
    nameAt(at: number) {
      return names[reader.u16(at) - 1] ?? reader.fail("invalid name", at);
    },
  };
}

const block = Buffer.from("BLCK\x01\0\x02\0\0\0\0\0", "latin1");
const typed = [1, 0, 2, 0, 1, 0, 0, 0, 99];
const nested = Buffer.from("ROTS\x12\0\0\0SXAP" + "\0".repeat(14) + "STOR", "latin1");

test.each([0, 3])(
  "walks sized records up to state index %i, leaving components untouched",
  (state) => {
    const bytes = Buffer.concat([
      block,
      Buffer.from("AVAL"),
      Uint8Array.from(typed),
      nested,
      Buffer.from("PORP"),
      Uint8Array.from(typed),
      Uint8Array.of(state, 0, 1, 0),
    ]);
    expect(walkRecords(tree(bytes), 0, bytes.length)).toStrictEqual({
      records: [
        { tag: "BLCK", at: 0, name: "future", value: 10, size: 2 },
        { tag: "AVAL", at: 12, name: "future", type: "FutureType", value: 24, size: 1 },
        { tag: "ROTS", at: 25, name: "", value: 33, size: 18 },
        { tag: "PORP", at: 55, name: "future", type: "FutureType", value: 67, size: 1 },
      ],
      state: state === 0 ? undefined : "breathing",
      end: 70,
    });
  },
);

test("returns unknown CR2W fields with only the value bytes counted", () => {
  const bytes = Uint8Array.of(1, 0, 2, 0, 5, 0, 0, 0, 42, 0, 0, 99);
  expect(walkProperties(tree(bytes), 0, bytes.length)).toStrictEqual([
    { name: "future", type: "FutureType", value: 8, size: 1 },
  ]);
});

test.each([
  [walkRecords, block],
  [walkProperties, Uint8Array.of(1, 0, 2, 0, 4, 0, 0, 0)],
] as const)("bounds the number of entries even when they all fit (%#)", (walk, entry) => {
  const bytes = Buffer.alloc(entry.length * (SAVE_LIST_LIMIT + 1) + 2);
  bytes.fill(entry, 0, bytes.length - 2);
  expect(() => walk(tree(bytes), 0, bytes.length)).toThrow(CorruptSave);
});

test.each([8, 26])("checks the nested stream marker at %i", (at) => {
  const bytes = Buffer.concat([nested, Uint8Array.of(0, 0)]);
  bytes[at] = 0;
  expect(() => walkRecords(tree(bytes), 0, bytes.length)).toThrow(CorruptSave);
});

test.each([
  [block, 9],
  [block, 11],
  [block, 12],
  [nested, 29],
  [Uint8Array.of(4, 0), 2],
] as const)(
  "rejects an incomplete record or invalid state at the list boundary (%#)",
  (bytes, end) => {
    expect(() => walkRecords(tree(bytes), 0, end)).toThrow(CorruptSave);
  },
);

test.each([
  [3, 11],
  [5, 7],
  [5, 8],
  [5, 10],
])("rejects a property of size %i or missing terminator before %i", (size, end) => {
  const bytes = Uint8Array.of(1, 0, 2, 0, size, 0, 0, 0, 42, 0, 0);
  expect(() => walkProperties(tree(bytes), 0, end)).toThrow(CorruptSave);
});
