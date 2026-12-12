import { crc32, deflateSync } from "node:zlib";
import {
  BUNDLE_HEADER,
  BUNDLE_LAYOUT,
  BUNDLE_MAGIC,
  BUNDLE_PATH_FIELD,
  BUNDLE_RECORD,
} from "../extract/bundles.ts";

/** One file to store in a fixture bundle, under a forward-slash depot path. */
export interface BundleFixtureEntry {
  readonly path: string;
  readonly bytes: Uint8Array;
  readonly compression: 0 | 1;
}

export interface FixtureResource extends BundleFixtureEntry {
  readonly bundle: string;
}

export function resource(
  path: string,
  bytes: Uint8Array,
  {
    bundle = "startup.bundle",
    compression = 1,
  }: { readonly bundle?: string; readonly compression?: 0 | 1 } = {},
): FixtureResource {
  return { bundle, path, compression, bytes };
}

const DATA_ALIGNMENT = 16;

/**
 * Writes a bundle in the layout of `docs/data-sources.md`, section Bundles: the
 * header, one index record per entry in the given order, then each entry's
 * stored bytes at the next multiple of 16. The hash and unknown fields are
 * zero, except the layout marker at 0x14.
 */
export function writeBundle(entries: ReadonlyArray<BundleFixtureEntry>): Uint8Array {
  const encoder = new TextEncoder();
  const indexSize = entries.length * BUNDLE_RECORD;
  let end = BUNDLE_HEADER + indexSize;
  const layout = entries.map((entry) => {
    const stored = entry.compression === 1 ? deflateSync(entry.bytes) : entry.bytes;
    const offset = Math.ceil(end / DATA_ALIGNMENT) * DATA_ALIGNMENT;
    end = offset + stored.length;
    return { entry, stored, offset };
  });

  const bytes = new Uint8Array(end);
  const view = new DataView(bytes.buffer);
  bytes.set(encoder.encode(BUNDLE_MAGIC), 0x00);
  view.setBigUint64(0x08, BigInt(end), true);
  view.setUint32(0x10, indexSize, true);
  view.setUint16(0x14, BUNDLE_LAYOUT, true);
  view.setBigUint64(0x16, BigInt(BUNDLE_HEADER + indexSize), true);

  for (const [index, { entry, stored, offset }] of layout.entries()) {
    const record = BUNDLE_HEADER + index * BUNDLE_RECORD;
    const path = encoder.encode(entry.path.replaceAll("/", "\\"));
    // The field must keep a terminating NUL for the reader to find the end.
    if (path.length >= BUNDLE_PATH_FIELD) {
      throw new RangeError(
        `depot path is ${path.length} bytes, the limit is ${BUNDLE_PATH_FIELD - 1}`,
      );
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
