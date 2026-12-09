import { expect, test } from "vitest";
import { ByteReader, utf8Text } from "../../tools/extract/bytes.ts";
import { CorruptInput, MissingResource, UnsupportedVersion } from "../../tools/extract/errors.ts";
import { encodeVarInt } from "../../tools/fixtures/encode.ts";
import { caught, corruptInput } from "./helpers.ts";

// u8 01 | u16 0302 | pad 04 | u64 2^32+1 | "AB\0" in a 4-byte field | f32 1.0 | i32 -1 | u64 too large
const sample = Uint8Array.from([
  0x01, 0x02, 0x03, 0x04, 0x01, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x41, 0x42, 0x00, 0xff,
  0x00, 0x00, 0x80, 0x3f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
]);

test("reads little-endian values and advances", () => {
  const reader = new ByteReader(sample, "sample.bin");
  expect(reader.length).toBe(28);
  expect(reader.u8()).toBe(1);
  expect(reader.u16()).toBe(0x0302);
  expect(reader.offset).toBe(3);
  reader.seek(0);
  expect(reader.u32()).toBe(0x04030201);
  expect(reader.u64()).toBe(4294967297);
  expect(reader.fixedString(4)).toBe("AB");
  expect(reader.offset).toBe(16);
  expect(reader.f32()).toBe(1);
  expect(reader.i32()).toBe(-1);
  reader.seek(12);
  expect(reader.zString()).toBe("AB");
  expect(reader.offset).toBe(15);
});

test("reads signed bytes and words, doubles and full 64-bit values", () => {
  // i8 -1 | i16 -2 | f64 1.5 | 2^64 - 1, which is -1 as a signed value
  const reader = new ByteReader(
    Uint8Array.of(
      0xff,
      0xfe,
      0xff,
      0x00,
      0x00,
      0x00,
      0x00,
      0x00,
      0x00,
      0xf8,
      0x3f,
      ...Array.from({ length: 8 }, () => 0xff),
    ),
    "wide.bin",
  );
  expect(reader.i8()).toBe(-1);
  expect(reader.i16()).toBe(-2);
  expect(reader.f64()).toBe(1.5);
  expect(reader.offset).toBe(11);
  expect(reader.bigUint64()).toBe(18446744073709551615n);
  reader.seek(11);
  expect(reader.bigInt64()).toBe(-1n);
  expect(caught(() => reader.f64())).toMatchObject({ _tag: "CorruptInput", offset: 19 });
});

test("bytes returns a view", () => {
  const reader = new ByteReader(sample, "sample.bin", 12);
  const view = reader.bytes(2);
  expect([...view]).toEqual([0x41, 0x42]);
  expect(view.buffer).toBe(sample.buffer);
});

test("a read past the end names the file and the offset of the read", () => {
  const reader = new ByteReader(Uint8Array.of(1, 2, 3), "short.bin");
  expect(caught(() => reader.u32())).toMatchObject({
    _tag: "CorruptInput",
    file: "short.bin",
    offset: 0,
  });
  reader.u16();
  expect(caught(() => reader.u16())).toMatchObject({
    _tag: "CorruptInput",
    file: "short.bin",
    offset: 2,
  });
  expect(caught(() => reader.seek(4))).toMatchObject({ _tag: "CorruptInput", offset: 4 });
  reader.seek(3);
  expect(caught(() => reader.zString())).toBeInstanceOf(CorruptInput);
});

test("a non-finite seek target is corrupt input at the current offset", () => {
  const reader = new ByteReader(sample, "sample.bin", 5);
  for (const target of [Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(caught(() => reader.seek(target))).toMatchObject({
      _tag: "CorruptInput",
      file: "sample.bin",
      offset: 5,
      reason: `cannot seek to ${target} in ${sample.length} bytes`,
    });
  }
});

test("fail with a non-finite offset reports the current one and names the bad one", () => {
  const reader = new ByteReader(sample, "sample.bin", 5);
  expect(caught(() => reader.fail("bad table", Number.NEGATIVE_INFINITY))).toMatchObject({
    _tag: "CorruptInput",
    file: "sample.bin",
    offset: 5,
    reason: expect.stringContaining("-Infinity"),
  });
});

test("a 64-bit value above the safe range is corrupt input", () => {
  const reader = new ByteReader(sample, "sample.bin", 20);
  expect(caught(() => reader.u64())).toMatchObject({ _tag: "CorruptInput", offset: 20 });
});

test("u64 accepts 2^53 - 1 and refuses 2^53 at the start of the read", () => {
  const reader = new ByteReader(
    Uint8Array.of(0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x1f, 0x00, 0, 0, 0, 0, 0, 0, 0x20, 0),
    "edge.bin",
  );
  expect(reader.u64()).toBe(9007199254740991);
  expect(caught(() => reader.u64())).toMatchObject({
    _tag: "CorruptInput",
    file: "edge.bin",
    offset: 8,
  });
});

test("a reader on a subarray reads from the subarray's start", () => {
  const buffer = Uint8Array.of(0xee, 0xee, 0xee, 0x07, 0x34, 0x12, 0x43, 0x44, 0x00, 0xee);
  const reader = new ByteReader(buffer.subarray(3), "sub.bin");
  expect(reader.length).toBe(7);
  expect(reader.u8()).toBe(0x07);
  expect(reader.u16()).toBe(0x1234);
  expect(reader.fixedString(4)).toBe("CD");
  expect(reader.offset).toBe(7);
});

test("a negative or fractional length is corrupt input at the current offset", () => {
  const reader = new ByteReader(sample, "sample.bin", 5);
  for (const length of [-1, 1.5]) {
    expect(caught(() => reader.bytes(length))).toMatchObject({
      _tag: "CorruptInput",
      file: "sample.bin",
      offset: 5,
    });
  }
  expect(reader.offset).toBe(5);
});

test("invalid UTF-8 is corrupt input", () => {
  const reader = new ByteReader(Uint8Array.of(0xc3, 0x28, 0x00), "bad.bin");
  expect(caught(() => reader.zString())).toMatchObject({
    _tag: "CorruptInput",
    file: "bad.bin",
    offset: 0,
  });
});

test("text that is not UTF-8 is corrupt input for the file at the given offset", () => {
  expect(utf8Text(Uint8Array.of(0x41, 0x42), "table.csv")).toBe("AB");
  expect(corruptInput(() => utf8Text(Uint8Array.of(0xc3, 0x28), "table.csv"))).toMatchObject({
    file: "table.csv",
    offset: 0,
    reason: "invalid UTF-8",
  });
  expect(corruptInput(() => utf8Text(Uint8Array.of(0xff), "table.csv", 7))).toMatchObject({
    offset: 7,
  });
});

test("fail throws for this file at the current offset", () => {
  const reader = new ByteReader(sample, "sample.bin", 5);
  expect(caught(() => reader.fail("bad magic"))).toMatchObject({
    _tag: "CorruptInput",
    file: "sample.bin",
    offset: 5,
    reason: "bad magic",
  });
  expect(caught(() => reader.fail("bad magic", 0))).toMatchObject({ offset: 0 });
});

test("the three errors are Error subclasses with a tag", () => {
  const errors = [
    new UnsupportedVersion({ file: "a", found: "6", supported: "5" }),
    new CorruptInput({ file: "a", offset: 1, reason: "r" }),
    new MissingResource({ depotPath: "game/x.w2em" }),
  ];
  expect(errors.map((error) => error._tag)).toEqual([
    "UnsupportedVersion",
    "CorruptInput",
    "MissingResource",
  ]);
  expect(errors.every((error) => error instanceof Error)).toBe(true);
});

test("magic consumes matching bytes and refuses others at their start", () => {
  const reader = new ByteReader(Uint8Array.of(0x00, 0x41, 0x42, 0xff, 0xfe), "sample.bin", 1);
  reader.magic("AB", "a sample");
  expect(reader.offset).toBe(3);
  // 0xff 0xfe is not valid UTF-8: the answer is still "not this format", not a decoding failure.
  expect(caught(() => reader.magic("AB", "a sample"))).toMatchObject({
    _tag: "CorruptInput",
    file: "sample.bin",
    offset: 3,
    reason: "not a sample: the magic is not AB",
  });
});

test("varInt reads the variable-length integer and its sign flag", () => {
  // 0 | 63 | 64 = 0x40 0x01 | 9000 = 40 + 64 × (12 + 128 × 1) | the empty String's 0x80 | 65 with the sign flag
  const reader = new ByteReader(
    Uint8Array.of(0x00, 0x3f, 0x40, 0x01, 0x68, 0x8c, 0x01, 0x80, 0xc1, 0x01),
    "varint.bin",
  );
  expect(reader.varInt()).toEqual({ value: 0, sign: false });
  expect(reader.varInt()).toEqual({ value: 63, sign: false });
  expect(reader.varInt()).toEqual({ value: 64, sign: false });
  expect(reader.varInt()).toEqual({ value: 9000, sign: false });
  expect(reader.offset).toBe(7);
  expect(reader.varInt()).toEqual({ value: 0, sign: true });
  expect(reader.varInt()).toEqual({ value: 65, sign: true });
  expect(reader.offset).toBe(10);
});

test("count reads the encoding without a sign and refuses the flag at its start", () => {
  const reader = new ByteReader(Uint8Array.of(0x68, 0x8c, 0x01, 0x80), "count.bin");
  expect(reader.count()).toBe(9000);
  expect(caught(() => reader.count())).toMatchObject({
    _tag: "CorruptInput",
    file: "count.bin",
    offset: 3,
    reason: expect.stringContaining("0x80"),
  });
});

test("a variable-length integer above the safe range or cut short is corrupt input", () => {
  // 6 + 8 × 7 = 62 value bits.
  const huge = new ByteReader(
    Uint8Array.of(0x00, 0x7f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x7f),
    "huge.bin",
    1,
  );
  expect(caught(() => huge.varInt())).toMatchObject({ _tag: "CorruptInput", offset: 1 });
  const cut = new ByteReader(Uint8Array.of(0x05, 0x40), "cut.bin", 1);
  expect(caught(() => cut.count())).toMatchObject({
    _tag: "CorruptInput",
    file: "cut.bin",
    offset: 2,
  });
});

test("encodeVarInt writes what varInt reads", () => {
  expect(encodeVarInt(9000)).toEqual([0x68, 0x8c, 0x01]);
  expect(encodeVarInt(0, true)).toEqual([0x80]);
  for (const value of [0, 1, 63, 64, 8191, 8192, 2 ** 31, Number.MAX_SAFE_INTEGER]) {
    for (const sign of [false, true]) {
      const bytes = Uint8Array.from(encodeVarInt(value, sign));
      const reader = new ByteReader(bytes, "round.bin");
      expect(reader.varInt()).toEqual({ value, sign });
      expect(reader.offset).toBe(bytes.length);
    }
  }
  expect(() => encodeVarInt(-1)).toThrow(RangeError);
  expect(() => encodeVarInt(1.5)).toThrow(RangeError);
});

test("a part reads only its range and names file offsets in its errors", () => {
  // 0xee | u16 0x1234 | "AB" with no NUL in the part | NUL just after the part | 0xee
  const reader = new ByteReader(
    Uint8Array.of(0xee, 0x34, 0x12, 0x41, 0x42, 0x00, 0xee),
    "part.bin",
    0,
    100,
  );
  const part = reader.part(1, 4);
  expect(part.length).toBe(4);
  expect(part.u16()).toBe(0x1234);
  expect([...part.bytes(2)]).toEqual([0x41, 0x42]);
  expect(caught(() => part.u8())).toMatchObject({ _tag: "CorruptInput", offset: 105 });
  // The NUL at 5 is outside the part, so the string has none.
  part.seek(2);
  expect(caught(() => part.zString())).toMatchObject({ _tag: "CorruptInput", offset: 103 });
  expect(caught(() => part.fail("bad", 0))).toMatchObject({ offset: 101 });
  // A part of a part.
  const inner = part.part(2, 2);
  expect(inner.fixedString(2)).toBe("AB");
  expect(caught(() => inner.seek(3))).toMatchObject({ offset: 106 });
  expect(reader.part(3, 3).zString()).toBe("AB");
  expect(caught(() => reader.part(5, 3))).toMatchObject({ _tag: "CorruptInput", offset: 105 });
  expect(reader.offset).toBe(0);
});

test("a reader over part of a file names file offsets in its errors", () => {
  const reader = new ByteReader(sample.subarray(4, 12), "sample.bin", 2, 1000);
  expect(reader.offset).toBe(2);
  expect(caught(() => reader.fail("bad"))).toMatchObject({ offset: 1002 });
  expect(caught(() => reader.fail("bad", 0))).toMatchObject({ offset: 1000 });
  expect(caught(() => reader.seek(9))).toMatchObject({ _tag: "CorruptInput", offset: 1009 });
  reader.seek(6);
  expect(caught(() => reader.u32())).toMatchObject({ _tag: "CorruptInput", offset: 1006 });
  expect(caught(() => reader.seek(Number.NaN))).toMatchObject({ offset: 1006 });
});
