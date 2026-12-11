import { describe, expect, test } from "vitest";
import { CorruptSave } from "../../src/data/schema.ts";
import { decodeLz4Block } from "../../src/saves/formats/lz4.ts";
import {
  type Lz4Op,
  compressLz4,
  encodeLz4,
  expandLz4,
  literals,
  match,
} from "../../tools/fixtures/lz4.ts";

const run = (length: number, seed: number) =>
  literals(Array.from({ length }, (_, index) => (index * 7 + seed) & 0xff));

const roundTrip = (ops: ReadonlyArray<Lz4Op>) => {
  const expected = expandLz4(ops);
  expect(decodeLz4Block(encodeLz4(ops), expected.length)).toEqual(expected);
};

const failure = (src: Uint8Array, size: number): CorruptSave => {
  try {
    decodeLz4Block(src, size, 100);
  } catch (error) {
    if (error instanceof CorruptSave) return error;
    throw error;
  }
  throw new Error("the block decoded");
};

describe("each operation round-trips", () => {
  test.each([0, 14, 15, 300])("a literal run of %i bytes", (length) => {
    roundTrip([run(length, 3)]);
    roundTrip([run(4, 1), run(length, 3), match(4, 4), run(2, 9)]);
  });

  test("a literal run of 0 before a match", () => {
    roundTrip([run(8, 5), match(8, 8), match(16, 4)]);
  });

  test("a match at a far offset", () => {
    roundTrip([run(60_000, 11), run(5, 2), match(60_003, 32)]);
  });

  test("a long match at an offset of at least its length, the copyWithin path", () => {
    roundTrip([run(60_000, 11), run(5, 2), match(60_003, 100), run(2, 7)]);
  });

  test.each([18, 19, 20, 274, 600])("a match of length %i", (length) => {
    roundTrip([run(40, 1), match(40, length), run(3, 4)]);
  });

  test("an overlapping copy with offset 1", () => {
    roundTrip([literals([42]), match(1, 50)]);
  });

  test("an overlapping copy with offset 3, shorter than its length", () => {
    roundTrip([literals([1, 2, 3]), match(3, 10), run(1, 0)]);
  });

  test("the save compressor's runs", () => {
    const bytes = new Uint8Array(5000);
    bytes.set([1, 2, 3], 10);
    bytes.fill(7, 3000, 3100);
    expect(decodeLz4Block(compressLz4(bytes), bytes.length)).toEqual(bytes);
  });
});

describe("a damaged block fails", () => {
  test("a match offset of 0", () => {
    const error = failure(encodeLz4([run(8, 1), match(0, 4)]), 12);
    expect(error.reason).toBe("an LZ4 match offset is 0");
    expect(error.offset).toBe(100 + 9);
    expect(error.truncated).toBe(false);
  });

  test("a match offset that reaches before the start", () => {
    expect(failure(encodeLz4([run(5, 1), match(6, 4)]), 9).reason).toBe(
      "an LZ4 match reaches before the start of the block",
    );
  });

  test("an output longer than declared", () => {
    const ops = [run(20, 1), match(10, 30)];
    expect(failure(encodeLz4(ops), expandLz4(ops).length - 1).reason).toBe(
      "the LZ4 block decodes past its declared size",
    );
  });

  test("an output shorter than declared", () => {
    const ops = [run(20, 1), match(10, 30), run(3, 2)];
    expect(failure(encodeLz4(ops), expandLz4(ops).length + 1).reason).toBe(
      "the LZ4 block decodes to 53 bytes, not 54",
    );
  });

  test("a block cut inside a sequence", () => {
    const block = encodeLz4([run(20, 1), match(10, 30), run(3, 2)]);
    expect(failure(block.subarray(0, 23), 53).reason).toBe(
      "the LZ4 block ends inside a match offset",
    );
    expect(failure(block.subarray(0, 10), 53).reason).toBe(
      "the LZ4 block ends inside a literal run",
    );
  });
});
