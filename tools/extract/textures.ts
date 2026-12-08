import { closeSync, fstatSync, openSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { ByteReader } from "./bytes.ts";
import { DXT5_BLOCK, decodeDxt5 } from "./dxt.ts";
import { CorruptInput, UnsupportedVersion } from "./errors.ts";
import { readAt } from "./files.ts";

/** One entry of the texture cache, with its path in forward slashes. */
export interface TextureEntry {
  readonly path: string;
  readonly page: number;
  readonly compressedSize: number;
  readonly uncompressedSize: number;
  readonly width: number;
  readonly height: number;
  readonly mips: number;
  readonly slices: number;
  readonly format: number;
}

/** A decoded image: `width × height` pixels of R, G, B, A, rows top to bottom. */
export interface DecodedTexture {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
}

/** An open texture cache: its tables are in memory, its pages are read on demand. */
export interface TextureCache {
  readonly file: string;
  readonly entries: ReadonlyArray<TextureEntry>;
  find(path: string): TextureEntry | undefined;
  decode(entry: TextureEntry): DecodedTexture;
  close(): void;
}

/** The layout values of `docs/data-sources.md`, section Texture cache; the fixture writer uses them too. */
export const TEXTURE_CACHE_MAGIC = "HCXT";
export const TEXTURE_CACHE_VERSION = 7;
export const TEXTURE_PAGE = 4096;
export const TEXTURE_FOOTER = 32;
export const TEXTURE_ENTRY = 52;
export const TEXTURE_CHUNK_HEADER = 9;
export const TEXTURE_FORMAT_DXT5 = 8;
export const TEXTURE_FORMAT_RGBA = 253;

const FNV_OFFSET_BASIS = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;

/** FNV-1a with 64 bits, the checksum in the cache's footer. */
export function fnv1a64(bytes: Uint8Array): bigint {
  let hash = FNV_OFFSET_BASIS;
  for (const byte of bytes) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * FNV_PRIME);
  }
  return hash;
}

const utf8 = new TextDecoder("utf-8", { fatal: true });
// Decodes any byte, so a magic of arbitrary bytes compares unequal instead of failing to decode.
const latin1 = new TextDecoder("latin1");

/**
 * Reads the footer and the tables of the texture cache at `file` and keeps the
 * file open until `close`, so that `decode` fetches only the pages of one
 * texture: the cache is 31 GB. Layout: `docs/data-sources.md`, section
 * Texture cache.
 */
export function openTextureCache(file: string): TextureCache {
  const opened = openSync(file, "r");
  let fd: number | undefined = opened;
  try {
    const entries = readTables(opened, file);
    return {
      file,
      entries,
      find: (path) => entries.find((entry) => entry.path === path),
      decode: (entry) => {
        if (fd === undefined) {
          // A caller's mistake, not damaged input; the descriptor number may
          // already belong to another file.
          throw new Error(`${file}: decode after close`);
        }
        return decodeEntry(fd, file, entry);
      },
      close: () => {
        if (fd !== undefined) {
          closeSync(fd);
          fd = undefined;
        }
      },
    };
  } catch (error) {
    closeSync(opened);
    throw error;
  }
}

function readTables(fd: number, file: string): ReadonlyArray<TextureEntry> {
  const fileSize = fstatSync(fd).size;
  if (fileSize < TEXTURE_FOOTER) {
    throw new CorruptInput({
      file,
      offset: 0,
      reason: `${fileSize} bytes is shorter than the ${TEXTURE_FOOTER}-byte footer`,
    });
  }
  // A ByteReader's offsets count from the start of its buffer, not of the
  // file, so every check below passes the file offset to `fail` explicitly.
  const footerAt = fileSize - TEXTURE_FOOTER;
  const footerBytes = readAt(fd, file, footerAt, TEXTURE_FOOTER);
  const footer = new ByteReader(footerBytes, file, 24);
  if (latin1.decode(footer.bytes(4)) !== TEXTURE_CACHE_MAGIC) {
    footer.fail(`not a texture cache: the magic is not ${TEXTURE_CACHE_MAGIC}`, footerAt + 24);
  }
  const version = footer.u32();
  if (version !== TEXTURE_CACHE_VERSION) {
    throw new UnsupportedVersion({
      file,
      found: String(version),
      supported: String(TEXTURE_CACHE_VERSION),
    });
  }
  // The checksum is a full 64-bit value, beyond what `ByteReader.u64` accepts.
  const checksum = new DataView(
    footerBytes.buffer,
    footerBytes.byteOffset,
    footerBytes.byteLength,
  ).getBigUint64(0, true);
  footer.seek(8);
  const usedPages = footer.u32();
  const entryCount = footer.u32();
  const pathTableSize = footer.u32();
  const offsetCount = footer.u32();
  // At most 2^44 + 3 × 2^38, well within safe integers.
  const tablesAt = usedPages * TEXTURE_PAGE;
  const pathsAt = offsetCount * 4;
  const entriesAt = pathsAt + pathTableSize;
  const tablesSize = entriesAt + entryCount * TEXTURE_ENTRY;
  if (tablesAt + tablesSize !== footerAt) {
    footer.fail(
      `${usedPages} pages and tables of ${tablesSize} bytes do not end at the footer at ${footerAt}`,
      footerAt,
    );
  }

  const tablesBytes = readAt(fd, file, tablesAt, tablesSize);
  const computed = fnv1a64(tablesBytes);
  if (computed !== checksum) {
    footer.fail(
      `the tables' checksum is ${computed.toString(16)} where the footer records ${checksum.toString(16)}`,
      footerAt,
    );
  }

  const paths = tablesBytes.subarray(pathsAt, entriesAt);
  // The tables' size was checked against the footer, so no field read below can run past the end.
  const tables = new ByteReader(tablesBytes, file);
  const entries: Array<TextureEntry> = [];
  for (let record = entriesAt; record < tablesSize; record += TEXTURE_ENTRY) {
    tables.seek(record + 4);
    const pathOffset = tables.i32();
    const page = tables.u32();
    const compressedSize = tables.u32();
    const uncompressedSize = tables.u32();
    tables.seek(record + 24);
    const width = tables.u16();
    const height = tables.u16();
    const mips = tables.u16();
    const slices = tables.u16();
    // Skips the timestamp at 40: thousands of the game's entries hold one above 2^53.
    tables.seek(record + 48);
    const format = tables.u8();
    const path = readPath(paths, pathOffset, (reason) =>
      tables.fail(reason, tablesAt + record + 4),
    );
    entries.push({
      path,
      page,
      compressedSize,
      uncompressedSize,
      width,
      height,
      mips,
      slices,
      format,
    });
  }
  return entries;
}

/** The NUL-terminated path at `offset` of the path table, with forward slashes. */
function readPath(paths: Uint8Array, offset: number, fail: (reason: string) => never): string {
  const end = offset < 0 ? -1 : paths.indexOf(0, offset);
  if (end === -1) {
    return fail(`path offset ${offset} has no NUL-terminated path in ${paths.length} bytes`);
  }
  try {
    return utf8.decode(paths.subarray(offset, end)).replaceAll("\\", "/");
  } catch {
    return fail(`the path at offset ${offset} is not UTF-8`);
  }
}

function decodeEntry(fd: number, file: string, entry: TextureEntry): DecodedTexture {
  const { width, height, format } = entry;
  if (
    entry.mips !== 1 ||
    entry.slices !== 1 ||
    (format !== TEXTURE_FORMAT_DXT5 && format !== TEXTURE_FORMAT_RGBA)
  ) {
    throw new UnsupportedVersion({
      file,
      found: `texture format ${format}, ${entry.mips} mips, ${entry.slices} slices`,
      supported: `format ${TEXTURE_FORMAT_DXT5} or ${TEXTURE_FORMAT_RGBA}, 1 mip, 1 slice`,
    });
  }
  const imageSize =
    format === TEXTURE_FORMAT_DXT5
      ? Math.ceil(width / 4) * Math.ceil(height / 4) * DXT5_BLOCK
      : width * height * 4;
  const at = entry.page * TEXTURE_PAGE;
  const corrupt = (reason: string): CorruptInput =>
    new CorruptInput({ file, offset: at, reason: `${entry.path}: ${reason}` });

  // One mip of one slice is one chunk: its header, then the zlib stream.
  const stored = readAt(fd, file, at, entry.compressedSize);
  let image: Uint8Array;
  try {
    // The bound keeps a damaged stream from allocating without limit.
    image = inflateSync(stored.subarray(TEXTURE_CHUNK_HEADER), {
      maxOutputLength: Math.max(1, imageSize),
    });
  } catch (error) {
    throw corrupt(`inflate failed: ${String(error)}`);
  }
  if (image.length !== imageSize) {
    throw corrupt(`${image.length} bytes where a ${width} × ${height} image has ${imageSize}`);
  }
  return {
    width,
    height,
    // A copy: a small Buffer from zlib can share its memory with other Buffers.
    rgba: format === TEXTURE_FORMAT_DXT5 ? decodeDxt5(image, width, height) : new Uint8Array(image),
  };
}
