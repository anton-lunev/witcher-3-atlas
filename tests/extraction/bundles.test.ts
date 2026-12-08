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

test("an index size that is not a multiple of 304 is corrupt input", () => {
  const bytes = Uint8Array.from(writeBundle(entries));
  new DataView(bytes.buffer).setUint32(0x10, 2 * RECORD - 1, true);
  expect(caught(() => openBundle(save(bytes)))).toMatchObject({ _tag: "CorruptInput", offset: 16 });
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
  const bytes = Uint8Array.from(writeBundle(entries));
  new DataView(bytes.buffer).setUint32(recordAt(1) + 0x124, 4, true);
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
