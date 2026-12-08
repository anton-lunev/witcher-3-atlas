import { crc32, deflateSync } from "node:zlib";

/** One file to store in a fixture bundle, under a forward-slash depot path. */
export interface BundleFixtureEntry {
  readonly path: string;
  readonly bytes: Uint8Array;
  readonly compression: 0 | 1;
}

const HEADER = 32;
const RECORD = 304;
const PATH_FIELD = 256;
const DATA_ALIGNMENT = 16;

/**
 * Writes a bundle in the layout of `docs/data-sources.md`, section Bundles: the
 * header, one index record per entry in the given order, then each entry's
 * stored bytes at the next multiple of 16. The hash and unknown fields are
 * zero, except the layout marker at 0x14.
 */
export function writeBundle(entries: ReadonlyArray<BundleFixtureEntry>): Uint8Array {
  const encoder = new TextEncoder();
  const indexSize = entries.length * RECORD;
  let end = HEADER + indexSize;
  const layout = entries.map((entry) => {
    const stored = entry.compression === 1 ? deflateSync(entry.bytes) : entry.bytes;
    const offset = Math.ceil(end / DATA_ALIGNMENT) * DATA_ALIGNMENT;
    end = offset + stored.length;
    return { entry, stored, offset };
  });

  const bytes = new Uint8Array(end);
  const view = new DataView(bytes.buffer);
  bytes.set(encoder.encode("POTATO70"), 0x00);
  view.setBigUint64(0x08, BigInt(end), true);
  view.setUint32(0x10, indexSize, true);
  view.setUint16(0x14, 5, true);
  view.setBigUint64(0x16, BigInt(HEADER + indexSize), true);

  for (const [index, { entry, stored, offset }] of layout.entries()) {
    const record = HEADER + index * RECORD;
    const path = encoder.encode(entry.path.replaceAll("/", "\\"));
    // The field must keep a terminating NUL for the reader to find the end.
    if (path.length >= PATH_FIELD) {
      throw new RangeError(`depot path is ${path.length} bytes, the limit is ${PATH_FIELD - 1}`);
    }
    bytes.set(path, record);
    view.setBigUint64(record + 0x110, BigInt(offset), true);
    view.setUint32(record + 0x118, entry.bytes.length, true);
    view.setUint32(record + 0x11c, stored.length, true);
    view.setUint32(record + 0x120, crc32(entry.bytes), true);
    view.setUint32(record + 0x124, entry.compression, true);
    bytes.set(stored, offset);
  }
  return bytes;
}
