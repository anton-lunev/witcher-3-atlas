import { expect, test } from "vitest";
import {
  ENGLISH_LANGUAGE_KEY,
  LANGUAGE_MAGIC,
  PLAIN_LANGUAGE_KEY,
  decodeStringTable,
  keyHash,
} from "../../tools/extract/locales.ts";
import { writeStringTable } from "../../tools/fixtures/write-string-table.ts";
import { caught, hex, toHex } from "./helpers.ts";

const EN = ENGLISH_LANGUAGE_KEY;

const strings = [
  { id: 1053339, text: "Downwarren" },
  { id: 337286, text: "Family Matters" },
  { id: 7, text: "Sztygary i żółw" },
  { id: 8, text: "ﺍﻟﻌﺮﺑﻴﺔ" },
  { id: 9, text: "" },
];
const keys = [{ hash: 0xdeadbeef, id: 1053339 }];

// Written by hand from the layout, and checked against the reader that decoded the game's tables:
// RTSW, version 164, key high 0x4397, one string (id 1 XOR magic, offset 0, length 2), no keys,
// buffer of 2 bytes holding "AB" obfuscated, key low 0x5139.
const handBuilt = hex("52545357 a4000000 9743 01 92173279 00000000 02000000 00 02 04c8 3951");

test("a hand-built obfuscated table decodes", () => {
  const table = decodeStringTable(handBuilt, "en.w3strings");
  expect(table.version).toBe(164);
  expect(table.languageKey).toBe(EN);
  expect([...table.strings]).toEqual([[1, "AB"]]);
  expect(table.keys.size).toBe(0);
});

test("the writer reproduces the hand-built table", () => {
  const written = writeStringTable({ languageKey: EN, strings: [{ id: 1, text: "AB" }], keys: [] });
  expect(toHex(written)).toBe(toHex(handBuilt));
});

test("an obfuscated table and a key-zero table hold the same strings", () => {
  const obfuscated = writeStringTable({ languageKey: EN, strings, keys });
  const plain = writeStringTable({ languageKey: 0, strings, keys });
  expect(Buffer.compare(obfuscated, plain)).not.toBe(0);
  expect(Buffer.from(plain).includes("Downwarren")).toBe(true);
  expect(Buffer.from(obfuscated).includes("Downwarren")).toBe(false);
  const a = decodeStringTable(obfuscated, "en.w3strings");
  const b = decodeStringTable(plain, "ar.w3strings");
  expect([...a.strings]).toEqual(strings.map((entry) => [entry.id, entry.text]));
  expect([...b.strings]).toEqual([...a.strings]);
  expect([...a.keys]).toEqual([[0xdeadbeef, 1053339]]);
  expect([...b.keys]).toEqual([...a.keys]);
});

test("counts above 63 use the continuation bytes", () => {
  const many = Array.from({ length: 9000 }, (_, index) => ({ id: index + 1, text: `s${index}` }));
  const bytes = writeStringTable({ languageKey: EN, strings: many, keys: [] });
  // 9000 = 40 + 64 × 140, and 140 = 12 + 128 × 1: bytes 0x68, 0x8c, 0x01.
  expect([...bytes.subarray(10, 13)]).toEqual([0x68, 0x8c, 0x01]);
  const table = decodeStringTable(bytes, "en.w3strings");
  expect(table.strings.size).toBe(9000);
  expect(table.strings.get(9000)).toBe("s8999");
});

test("every language key in the data sources table is known", () => {
  expect(LANGUAGE_MAGIC.size).toBe(12);
  expect(LANGUAGE_MAGIC.get(EN)).toBe(0x79321793);
  expect(LANGUAGE_MAGIC.get(PLAIN_LANGUAGE_KEY)).toBe(0);
  expect(LANGUAGE_MAGIC.get(0x83496237)).toBe(0x73946816);
});

test("keyHash is the multiply-by-31 hash of the UTF-8 bytes", () => {
  expect(keyHash("")).toBe(0);
  expect(keyHash("a")).toBe(97);
  expect(keyHash("ab")).toBe(3105);
  expect(keyHash("ż")).toBe(6295);
  // Read from the installed game's tables: this hash leads to string 1079710, "Downwarren".
  expect(keyHash("map_location_downwarren")).toBe(0x91d5f73c);
  expect(keyHash("map_location_fixture_land")).toBe(0x10702008);
  expect(keyHash("map_location_fixture_crossing")).toBe(0xfaee4f3f);
});

test("another version is refused by name", () => {
  const bytes = writeStringTable({ languageKey: EN, strings, keys, version: 163 });
  expect(caught(() => decodeStringTable(bytes, "en.w3strings"))).toMatchObject({
    _tag: "UnsupportedVersion",
    file: "en.w3strings",
    found: "163",
    supported: "164",
  });
});

test("an unknown language key is corrupt input", () => {
  const error = caught(() =>
    decodeStringTable(writeStringTable({ languageKey: 0x12345678, strings, keys }), "xx.w3strings"),
  );
  expect(error).toMatchObject({
    _tag: "CorruptInput",
    file: "xx.w3strings",
    offset: 8,
    reason: expect.stringContaining("12345678"),
  });
});

test("a wrong magic and a truncated table are corrupt input", () => {
  const good = writeStringTable({ languageKey: EN, strings, keys });
  const magic = Uint8Array.from(good);
  magic[0] = 0x58;
  expect(caught(() => decodeStringTable(magic, "en.w3strings"))).toMatchObject({
    _tag: "CorruptInput",
    offset: 0,
  });
  expect(caught(() => decodeStringTable(good.subarray(0, 6), "en.w3strings"))).toMatchObject({
    _tag: "CorruptInput",
    offset: 0,
  });
  // Cut inside the string index: the key's low half is then read from the wrong place, or a read passes the end.
  expect(caught(() => decodeStringTable(good.subarray(0, 30), "en.w3strings"))).toMatchObject({
    _tag: "CorruptInput",
  });
  // Drop one byte of the text buffer but keep the last two bytes, so the key is still valid.
  const shortBuffer = Uint8Array.from([
    ...good.subarray(0, good.length - 3),
    ...good.subarray(good.length - 2),
  ]);
  expect(caught(() => decodeStringTable(shortBuffer, "en.w3strings"))).toMatchObject({
    _tag: "CorruptInput",
  });
});

test("a wrong buffer length, a string outside the buffer and invalid text name their field", () => {
  // Two strings: index records at 11 and 23, key count at 35, buffer length at 36, buffer "ABC" at 37.
  const good = writeStringTable({
    languageKey: EN,
    strings: [
      { id: 1, text: "AB" },
      { id: 2, text: "C" },
    ],
    keys: [],
  });
  const longBuffer = Uint8Array.from(good);
  longBuffer[36] = 4;
  expect(caught(() => decodeStringTable(longBuffer, "en.w3strings"))).toMatchObject({
    _tag: "CorruptInput",
    offset: 36,
  });
  const outside = Uint8Array.from(good);
  new DataView(outside.buffer).setUint32(23 + 8, 2, true);
  expect(caught(() => decodeStringTable(outside, "en.w3strings"))).toMatchObject({
    _tag: "CorruptInput",
    offset: 23,
  });
  // Turn the "A" into 0xFF once the obfuscation is undone: a byte UTF-8 never holds.
  const invalid = Uint8Array.from(good);
  invalid[37] = invalid[37]! ^ 0x41 ^ 0xff;
  expect(caught(() => decodeStringTable(invalid, "en.w3strings"))).toMatchObject({
    _tag: "CorruptInput",
    offset: 11,
  });
});

test("a language key with the high bit set decodes as an unsigned number", () => {
  const table = decodeStringTable(
    writeStringTable({ languageKey: 0x83496237, strings, keys }),
    "jp.w3strings",
  );
  expect(table.languageKey).toBe(0x83496237);
  expect([...table.strings]).toEqual(strings.map((entry) => [entry.id, entry.text]));
});

test("an empty table decodes to no strings and no keys", () => {
  const bytes = writeStringTable({ languageKey: EN, strings: [], keys: [] });
  // Magic, version, key high, three zero counts, key low.
  expect(toHex(bytes)).toBe("52545357a40000009743000000" + "3951");
  const table = decodeStringTable(bytes, "en.w3strings");
  expect(table.strings.size).toBe(0);
  expect(table.keys.size).toBe(0);
});

test("a second record with the same string ID is corrupt input at that record", () => {
  // Index records at 11 and 23.
  const bytes = writeStringTable({
    languageKey: EN,
    strings: [
      { id: 5, text: "A" },
      { id: 5, text: "B" },
    ],
    keys: [],
  });
  expect(caught(() => decodeStringTable(bytes, "en.w3strings"))).toMatchObject({
    _tag: "CorruptInput",
    offset: 23,
    reason: expect.stringContaining("string ID 5"),
  });
});

test("a second key with the same hash keeps the first", () => {
  const table = decodeStringTable(
    writeStringTable({
      languageKey: EN,
      strings: [
        { id: 1, text: "A" },
        { id: 2, text: "B" },
      ],
      keys: [
        { hash: 77, id: 1 },
        { hash: 77, id: 2 },
      ],
    }),
    "en.w3strings",
  );
  expect([...table.keys]).toEqual([[77, 1]]);
});

test("decoding leaves the caller's bytes as they were", () => {
  // A Node Buffer: its `slice` is a view, so a decoder that undoes the obfuscation in a slice changes the input.
  const bytes = Buffer.from(writeStringTable({ languageKey: EN, strings, keys }));
  const before = Uint8Array.from(bytes);
  const first = decodeStringTable(bytes, "en.w3strings");
  expect(Buffer.compare(bytes, before)).toBe(0);
  expect([...decodeStringTable(bytes, "en.w3strings").strings]).toEqual([...first.strings]);
});
