import { inflateSync } from "node:zlib";
import { ByteReader } from "./bytes.ts";
import { decodeDxt3, decodeDxt5, dxt5Size } from "./dxt.ts";
import { CorruptInput, MissingResource, UnsupportedVersion } from "./errors.ts";
import { type OpenFile, openFile } from "./files.ts";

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
  /** `decode` of the entry `find` gives for `path`; a missing resource when there is none. */
  read(path: string): DecodedTexture;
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
/** BC2 (DXT3), which 175 inventory icons of build 5.0.0.1145604 use. */
export const TEXTURE_FORMAT_DXT3 = 13;
export const TEXTURE_FORMAT_RGBA = 253;

/**
 * The largest size of the tables before the footer that `openTextureCache`
 * reads, so a footer with consistent but absurd sizes cannot make it read most
 * of the file. The cache of build 5.0.0.1145604 has tables of 3,458,404 bytes.
 */
export const TEXTURE_TABLES_LIMIT = 64 * 1024 * 1024;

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

/**
 * Reads the footer and the tables of the texture cache at `file` and keeps the
 * file open until `close`, so that `decode` fetches only the pages of one
 * texture: the cache is 31 GB. Layout: `docs/data-sources.md`, section
 * Texture cache.
 */
export function openTextureCache(file: string): TextureCache {
  const source = openFile(file);
  try {
    const { entries, tablesAt } = readTables(source);
    // The game repeats some paths; `find` returns the first entry of each. A
    // map, because the tile stage looks up every tile by path.
    const byPath = new Map<string, TextureEntry>();
    for (const entry of entries) {
      if (!byPath.has(entry.path)) {
        byPath.set(entry.path, entry);
      }
    }
    return {
      file,
      entries,
      find: (path) => byPath.get(path),
      decode: (entry) => decodeEntry(source, entry, tablesAt),
      read: (path) => {
        const entry = byPath.get(path);
        if (entry === undefined) {
          throw new MissingResource({ depotPath: path });
        }
        return decodeEntry(source, entry, tablesAt);
      },
      close: source.close,
    };
  } catch (error) {
    source.close();
    throw error;
  }
}

function readTables(source: OpenFile): {
  readonly entries: ReadonlyArray<TextureEntry>;
  readonly tablesAt: number;
} {
  const { file, size: fileSize } = source;
  if (fileSize < TEXTURE_FOOTER) {
    throw new CorruptInput({
      file,
      offset: 0,
      reason: `${fileSize} bytes is shorter than the ${TEXTURE_FOOTER}-byte footer`,
    });
  }
  const footerAt = fileSize - TEXTURE_FOOTER;
  const footerBytes = source.read(footerAt, TEXTURE_FOOTER);
  const footer = new ByteReader(footerBytes, file, 24, footerAt);
  footer.magic(TEXTURE_CACHE_MAGIC, "a texture cache");
  const version = footer.u32();
  if (version !== TEXTURE_CACHE_VERSION) {
    throw new UnsupportedVersion({
      file,
      found: String(version),
      supported: String(TEXTURE_CACHE_VERSION),
    });
  }
  footer.seek(0);
  const checksum = footer.bigUint64();
  const usedPages = footer.u32();
  const entryCount = footer.u32();
  const pathTableSize = footer.u32();
  const offsetCount = footer.u32();
  // At most 2^44 + 3 × 2^38, well within safe integers.
  const tablesAt = usedPages * TEXTURE_PAGE;
  const pathsAt = offsetCount * 4;
  const entriesAt = pathsAt + pathTableSize;
  const tablesSize = entriesAt + entryCount * TEXTURE_ENTRY;
  if (tablesSize > TEXTURE_TABLES_LIMIT) {
    footer.fail(`tables of ${tablesSize} bytes are above the limit of ${TEXTURE_TABLES_LIMIT}`, 0);
  }
  if (tablesAt + tablesSize !== footerAt) {
    footer.fail(
      `${usedPages} pages and tables of ${tablesSize} bytes do not end at the footer at ${footerAt}`,
      0,
    );
  }

  const tablesBytes = source.read(tablesAt, tablesSize);
  const computed = fnv1a64(tablesBytes);
  if (computed !== checksum) {
    footer.fail(
      `the tables' checksum is ${computed.toString(16)} where the footer records ${checksum.toString(16)}`,
      0,
    );
  }

  // A reader over the path table alone, so that a path without its NUL cannot run into the entry table.
  const paths = new ByteReader(
    tablesBytes.subarray(pathsAt, entriesAt),
    file,
    0,
    tablesAt + pathsAt,
  );
  // The tables' size was checked against the footer, so no field read below can run past the end.
  const tables = new ByteReader(tablesBytes, file, 0, tablesAt);
  const entries: Array<TextureEntry> = [];
  for (let record = entriesAt; record < tablesSize; record += TEXTURE_ENTRY) {
    const entryIndex = (record - entriesAt) / TEXTURE_ENTRY;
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
    if (pathOffset < 0 || pathOffset >= paths.length) {
      tables.fail(
        `path offset ${pathOffset} is outside the ${paths.length}-byte path table`,
        record + 4,
      );
    }
    paths.seek(pathOffset);
    const path = entryPath(paths, entryIndex, tablesAt + record).replaceAll("\\", "/");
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
  return { entries, tablesAt };
}

/** The path at the cursor of `paths`; a path without its NUL or not UTF-8 is corrupt input whose reason names the entry. */
function entryPath(paths: ByteReader, entryIndex: number, record: number): string {
  try {
    return paths.zString();
  } catch (error) {
    if (error instanceof CorruptInput) {
      throw new CorruptInput({
        file: error.file,
        offset: error.offset,
        reason: `the path of entry ${entryIndex}, at ${record}: ${error.reason}`,
      });
    }
    throw error;
  }
}

/** Decodes `entry`, whose stored chunk must end at `tablesAt`, where the pages end, or before. */
function decodeEntry(source: OpenFile, entry: TextureEntry, tablesAt: number): DecodedTexture {
  const { file } = source;
  const { width, height, format } = entry;
  const blocks = format === TEXTURE_FORMAT_DXT5 || format === TEXTURE_FORMAT_DXT3;
  if (entry.mips !== 1 || entry.slices !== 1 || (!blocks && format !== TEXTURE_FORMAT_RGBA)) {
    throw new UnsupportedVersion({
      file,
      found: `texture format ${format}, ${entry.mips} mips, ${entry.slices} slices`,
      supported: `format ${TEXTURE_FORMAT_DXT5}, ${TEXTURE_FORMAT_DXT3} or ${TEXTURE_FORMAT_RGBA}, 1 mip, 1 slice`,
    });
  }
  // BC2 has as many bytes per block as BC3.
  const imageSize = blocks ? dxt5Size(width, height) : width * height * 4;
  const at = entry.page * TEXTURE_PAGE;
  const corrupt = (reason: string): CorruptInput =>
    new CorruptInput({ file, offset: at, reason: `${entry.path}: ${reason}` });

  // Checked before anything is allocated: the size is a u32 from the entry table.
  if (at + entry.compressedSize > tablesAt) {
    throw corrupt(
      `${entry.compressedSize} bytes at ${at} pass the end of the pages at ${tablesAt}`,
    );
  }
  // One mip of one slice is one chunk: its header, then the zlib stream.
  const stored = source.read(at, entry.compressedSize);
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
    rgba:
      format === TEXTURE_FORMAT_DXT5
        ? decodeDxt5(image, width, height)
        : format === TEXTURE_FORMAT_DXT3
          ? decodeDxt3(image, width, height)
          : new Uint8Array(image),
  };
}
