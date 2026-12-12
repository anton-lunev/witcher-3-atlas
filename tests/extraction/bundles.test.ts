import { expect, test } from "vitest";
import { openBundle } from "../../tools/extract/bundles.ts";
import { type BundleFixtureEntry, writeBundle } from "../../tools/fixtures/write-bundle.ts";
import { caught, save, text } from "./helpers.ts";

const entries: ReadonlyArray<BundleFixtureEntry> = [
  { path: "game/hub_pins/fixture_land.w2em", bytes: text("pins"), compression: 0 },
  { path: "dlc/ep1/data/big.bin", bytes: new Uint8Array(5000).fill(7), compression: 1 },
];
const RECORD = 304;
const recordAt = (index: number): number => 32 + index * RECORD;

test("the reader returns what the writer was given", () => {
  const bundle = openBundle(save(writeBundle(entries)));
  expect(bundle.entries.map((entry) => entry.path)).toEqual(entries.map((entry) => entry.path));
  expect(bundle.entries.map((entry) => entry.compression)).toEqual([0, 1]);
  expect([...bundle.read(bundle.find("game/hub_pins/fixture_land.w2em")!)]).toEqual([
    ...text("pins"),
  ]);
  const big = bundle.find("dlc/ep1/data/big.bin")!;
  expect(big.size).toBe(5000);
  expect(big.compressedSize).toBeLessThan(100);
  expect(Buffer.compare(bundle.read(big), new Uint8Array(5000).fill(7))).toBe(0);
  expect(bundle.find("no/such/file")).toBeUndefined();
  bundle.close();
});

test("the writer produces the documented layout", () => {
  const bytes = writeBundle(entries);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(new TextDecoder().decode(bytes.subarray(0, 8))).toBe("POTATO70");
  expect(Number(view.getBigUint64(0x08, true))).toBe(bytes.length);
  expect(view.getUint32(0x10, true)).toBe(2 * RECORD);
  expect(view.getUint16(0x14, true)).toBe(5);
  expect(Number(view.getBigUint64(0x16, true))).toBe(32 + 2 * RECORD);
  expect(new TextDecoder().decode(bytes.subarray(32, 32 + 31))).toBe(
    "game\\hub_pins\\fixture_land.w2em",
  );
  expect(bytes[32 + 31]).toBe(0);
  expect(Number(view.getBigUint64(recordAt(0) + 0x110, true)) % 16).toBe(0);
  expect(view.getUint32(recordAt(0) + 0x118, true)).toBe(4);
  // Stored uncompressed, so the stored size is the size; the CRC-32 of "pins".
  expect(view.getUint32(recordAt(0) + 0x11c, true)).toBe(4);
  expect(view.getUint32(recordAt(0) + 0x120, true)).toBe(0x3f0fe980);
});

/** The written bundle with `change` applied to its bytes through a view. */
const changed = (change: (view: DataView, bytes: Uint8Array) => void): Uint8Array => {
  const bytes = Uint8Array.from(writeBundle(entries));
  change(new DataView(bytes.buffer), bytes);
  return bytes;
};

test.each([100 * RECORD, 2 * RECORD - 1])(
  "rejects a truncated or misaligned index of %i bytes",
  (size) => {
    const bytes = changed((view) => view.setUint32(0x10, size, true));
    expect(caught(() => openBundle(save(bytes)))).toMatchObject({
      _tag: "CorruptInput",
      offset: 16,
    });
  },
);

test("a record whose data passes the end, or whose offset is above 2^53, is corrupt input at the record", () => {
  const pastEnd = changed((view, bytes) =>
    view.setBigUint64(recordAt(1) + 0x110, BigInt(bytes.length), true),
  );
  expect(caught(() => openBundle(save(pastEnd)))).toMatchObject({
    _tag: "CorruptInput",
    offset: recordAt(1),
    reason: expect.stringContaining("dlc/ep1/data/big.bin"),
  });
  const huge = changed((view) => view.setBigUint64(recordAt(0) + 0x110, 2n ** 60n, true));
  expect(caught(() => openBundle(save(huge)))).toMatchObject({
    _tag: "CorruptInput",
    offset: recordAt(0),
  });
});

/** What reading the compressed entry of `bytes` throws. */
const readBig = (bytes: Uint8Array): unknown => {
  const bundle = openBundle(save(bytes));
  try {
    return caught(() => bundle.read(bundle.entries[1]!));
  } finally {
    bundle.close();
  }
};
const bigAt = (bytes: Uint8Array): number =>
  Number(new DataView(bytes.buffer).getBigUint64(recordAt(1) + 0x110, true));

test("a stream that does not inflate is corrupt input at the entry's data", () => {
  const bytes = Uint8Array.from(writeBundle(entries));
  const at = bigAt(bytes);
  // The first byte of a zlib header; 0 names no compression method.
  bytes[at] = 0;
  expect(readBig(bytes)).toMatchObject({
    _tag: "CorruptInput",
    offset: at,
    reason: expect.stringContaining("inflate failed"),
  });
});

test.each([
  [4999, expect.stringContaining("inflate failed")],
  [5001, "dlc/ep1/data/big.bin: 5000 bytes where the index records 5001"],
] as const)("rejects a 5000-byte stream recorded as %i bytes", (size, reason) => {
  const bytes = changed((view) => view.setUint32(recordAt(1) + 0x118, size, true));
  expect(readBig(bytes)).toMatchObject({ _tag: "CorruptInput", offset: bigAt(bytes), reason });
});

test("a short file, a wrong magic and a wrong recorded size are corrupt input", () => {
  const good = writeBundle(entries);
  const short = save(good.subarray(0, 10));
  expect(caught(() => openBundle(short))).toMatchObject({
    _tag: "CorruptInput",
    file: short,
    offset: 0,
  });
  const magic = Uint8Array.from(good);
  magic[0] = 0x58;
  expect(caught(() => openBundle(save(magic)))).toMatchObject({ _tag: "CorruptInput", offset: 0 });
  expect(caught(() => openBundle(save(good.subarray(0, good.length - 1))))).toMatchObject({
    _tag: "CorruptInput",
    offset: 8,
  });
});

test("a bundle that does not exist is a missing resource naming its path", () => {
  const missing = `${save(new Uint8Array(0))}.missing`;
  expect(caught(() => openBundle(missing))).toMatchObject({
    _tag: "MissingResource",
    depotPath: missing,
  });
});

test("another layout marker is an unsupported version", () => {
  const bytes = Uint8Array.from(writeBundle(entries));
  bytes[0x14] = 6;
  expect(caught(() => openBundle(save(bytes)))).toMatchObject({
    _tag: "UnsupportedVersion",
    found: "6",
    supported: "5",
  });
});

test("a changed data byte fails the CRC check on read, not on open", () => {
  const bytes = Uint8Array.from(writeBundle(entries));
  const dataAt = Number(new DataView(bytes.buffer).getBigUint64(recordAt(0) + 0x110, true));
  bytes[dataAt] = bytes[dataAt]! ^ 0xff;
  const bundle = openBundle(save(bytes));
  const entry = bundle.entries[0]!;
  expect(caught(() => bundle.read(entry))).toMatchObject({ _tag: "CorruptInput", offset: dataAt });
  bundle.close();
});

test("an unknown compression code is refused on read", () => {
  const bytes = changed((view) => view.setUint32(recordAt(1) + 0x124, 4, true));
  const bundle = openBundle(save(bytes));
  expect(caught(() => bundle.read(bundle.entries[1]!))).toMatchObject({
    _tag: "UnsupportedVersion",
    found: "compression 4",
    supported: "compression 0, 1",
  });
  expect([...bundle.read(bundle.entries[0]!)]).toEqual([...text("pins")]);
  bundle.close();
});

test("close can be called twice, and read after close fails without reading", () => {
  const bundle = openBundle(save(writeBundle(entries)));
  const entry = bundle.find("game/hub_pins/fixture_land.w2em")!;
  bundle.close();
  bundle.close();
  expect(() => bundle.read(entry)).toThrow("read after close");
});
