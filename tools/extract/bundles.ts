import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { crc32, inflateSync } from "node:zlib";
import { ByteReader } from "./bytes.ts";
import { CorruptInput, UnsupportedVersion } from "./errors.ts";

/** One index record of a bundle, with its depot path in forward slashes. */
export interface BundleEntry {
  readonly path: string;
  readonly offset: number;
  readonly size: number;
  readonly compressedSize: number;
  readonly crc32: number;
  readonly compression: number;
}

/** An open bundle file: its index is in memory, its data is read on demand. */
export interface Bundle {
  readonly file: string;
  readonly entries: ReadonlyArray<BundleEntry>;
  find(depotPath: string): BundleEntry | undefined;
  read(entry: BundleEntry): Uint8Array;
  close(): void;
}

/** The layout values of `docs/data-sources.md`, section Bundles; the fixture writer uses them too. */
export const BUNDLE_MAGIC = "POTATO70";
export const BUNDLE_LAYOUT = 5;
export const BUNDLE_HEADER = 32;
export const BUNDLE_RECORD = 304;
export const BUNDLE_PATH_FIELD = 256;

const MAGIC = Buffer.from(BUNDLE_MAGIC, "latin1");

/**
 * Reads the header and the index of the bundle at `file` and keeps the file
 * open until `close`, so that `read` fetches only the bytes of one entry.
 * Layout: `docs/data-sources.md`, section Bundles.
 */
export function openBundle(file: string): Bundle {
  const fd = openSync(file, "r");
  try {
    const entries = readIndex(fd, file);
    // Built on the first `find`: a game holds its own map across all bundles.
    let byPath: Map<string, BundleEntry> | undefined;
    return {
      file,
      entries,
      find: (depotPath) => {
        // The inspected build has no path twice in one bundle; reversed, the first one wins, as across bundles.
        byPath ??= new Map(entries.toReversed().map((entry) => [entry.path, entry]));
        return byPath.get(depotPath);
      },
      read: (entry) => readEntry(fd, file, entry),
      close: () => closeSync(fd),
    };
  } catch (error) {
    closeSync(fd);
    throw error;
  }
}

function readIndex(fd: number, file: string): ReadonlyArray<BundleEntry> {
  const fileSize = fstatSync(fd).size;
  if (fileSize < BUNDLE_HEADER) {
    throw new CorruptInput({
      file,
      offset: 0,
      reason: `${fileSize} bytes is shorter than the ${BUNDLE_HEADER}-byte header`,
    });
  }
  const header = new ByteReader(readAt(fd, file, 0, BUNDLE_HEADER), file);
  if (Buffer.compare(header.bytes(MAGIC.length), MAGIC) !== 0) {
    header.fail(`not a bundle: the magic is not ${BUNDLE_MAGIC}`, 0);
  }
  header.seek(0x14);
  const layout = header.u16();
  if (layout !== BUNDLE_LAYOUT) {
    throw new UnsupportedVersion({ file, found: String(layout), supported: String(BUNDLE_LAYOUT) });
  }
  header.seek(0x08);
  const recordedSize = header.u64();
  if (recordedSize !== fileSize) {
    header.fail(`the header records ${recordedSize} bytes but the file has ${fileSize}`, 0x08);
  }
  const indexSize = header.u32();
  if (indexSize % BUNDLE_RECORD !== 0 || BUNDLE_HEADER + indexSize > fileSize) {
    header.fail(
      `index of ${indexSize} bytes is not whole ${BUNDLE_RECORD}-byte records within ${fileSize} bytes`,
      0x10,
    );
  }

  // Header and index in one buffer, so the reader's offsets are file offsets.
  const index = new ByteReader(readAt(fd, file, 0, BUNDLE_HEADER + indexSize), file);
  const entries: Array<BundleEntry> = [];
  for (let record = BUNDLE_HEADER; record < BUNDLE_HEADER + indexSize; record += BUNDLE_RECORD) {
    index.seek(record);
    const path = index.fixedString(BUNDLE_PATH_FIELD).replaceAll("\\", "/");
    index.seek(record + 0x110);
    const offset = index.u64();
    const size = index.u32();
    const compressedSize = index.u32();
    const checksum = index.u32();
    const compression = index.u32();
    if (offset + compressedSize > fileSize) {
      index.fail(
        `${path}: ${compressedSize} bytes at ${offset} pass the end at ${fileSize}`,
        record,
      );
    }
    entries.push({ path, offset, size, compressedSize, crc32: checksum, compression });
  }
  return entries;
}

function readEntry(fd: number, file: string, entry: BundleEntry): Uint8Array {
  if (entry.compression !== 0 && entry.compression !== 1) {
    throw new UnsupportedVersion({
      file,
      found: `compression ${entry.compression}`,
      supported: "compression 0, 1",
    });
  }
  const corrupt = (reason: string): CorruptInput =>
    new CorruptInput({ file, offset: entry.offset, reason: `${entry.path}: ${reason}` });
  const stored = readAt(fd, file, entry.offset, entry.compressedSize);
  let bytes: Uint8Array = stored;
  if (entry.compression === 1) {
    try {
      bytes = inflateSync(stored);
    } catch (error) {
      throw corrupt(`inflate failed: ${String(error)}`);
    }
  }
  if (bytes.length !== entry.size) {
    throw corrupt(`${bytes.length} bytes where the index records ${entry.size}`);
  }
  const checksum = crc32(bytes);
  if (checksum !== entry.crc32) {
    throw corrupt(`CRC-32 ${checksum} where the index records ${entry.crc32}`);
  }
  return bytes;
}

/** Reads exactly `length` bytes at `position`, or throws where the file ends. */
function readAt(fd: number, file: string, position: number, length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  let filled = 0;
  while (filled < length) {
    const read = readSync(fd, bytes, filled, length - filled, position + filled);
    if (read === 0) {
      throw new CorruptInput({
        file,
        offset: position + filled,
        reason: `the file ends before ${length} bytes at ${position} were read`,
      });
    }
    filled += read;
  }
  return bytes;
}
