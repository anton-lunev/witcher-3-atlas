import { deflateSync } from "node:zlib";
import { DXT5_BLOCK, dxt5Size } from "../extract/dxt.ts";
import {
  TEXTURE_CACHE_MAGIC,
  TEXTURE_CACHE_VERSION,
  TEXTURE_CHUNK_HEADER,
  TEXTURE_ENTRY,
  TEXTURE_FOOTER,
  TEXTURE_FORMAT_DXT3,
  TEXTURE_FORMAT_DXT5,
  TEXTURE_PAGE,
  fnv1a64,
} from "../extract/textures.ts";

/** One texture to store in a fixture cache, under a forward-slash path. */
export interface TextureFixture {
  readonly path: string;
  readonly width: number;
  readonly height: number;
  readonly format: number;
  readonly rgba: Uint8Array;
}

/**
 * Writes a texture cache in the layout of `docs/data-sources.md`, section
 * Texture cache: each texture as one chunk starting on its own page, an empty
 * chunk-offset table, the paths, one entry per texture in the given order, and
 * the footer. Format 8 is encoded as BC3, format 13 as BC2; any other format stores `rgba` as
 * given. The hash, timestamp and unknown fields are zero, except the two that
 * hold the same value in every entry of the game's cache. A width, height or
 * format that does not fit its field is a plain `Error`.
 */
export function writeTextureCache(textures: ReadonlyArray<TextureFixture>): Uint8Array {
  const encoder = new TextEncoder();
  let pages = 0;
  let pathTableSize = 0;
  const layout = textures.map((texture) => {
    checkField(texture, "width", texture.width, 0xffff);
    checkField(texture, "height", texture.height, 0xffff);
    checkField(texture, "format", texture.format, 0xff);
    const image =
      texture.format === TEXTURE_FORMAT_DXT5 || texture.format === TEXTURE_FORMAT_DXT3
        ? encodeSolidBlocks(texture, texture.format)
        : texture.rgba;
    const stream = deflateSync(image);
    const chunk = new Uint8Array(TEXTURE_CHUNK_HEADER + stream.length);
    const header = new DataView(chunk.buffer);
    header.setUint32(0, stream.length, true);
    header.setUint32(4, image.length, true);
    // Byte 8, the number of chunks that follow, stays 0.
    chunk.set(stream, TEXTURE_CHUNK_HEADER);
    const page = pages;
    pages += Math.ceil(chunk.length / TEXTURE_PAGE);
    const path = encoder.encode(`${texture.path.replaceAll("/", "\\")}\0`);
    const pathOffset = pathTableSize;
    pathTableSize += path.length;
    return { texture, image, chunk, page, path, pathOffset };
  });

  const tablesAt = pages * TEXTURE_PAGE;
  const entriesAt = tablesAt + pathTableSize;
  const footerAt = entriesAt + textures.length * TEXTURE_ENTRY;
  const bytes = new Uint8Array(footerAt + TEXTURE_FOOTER);
  const view = new DataView(bytes.buffer);
  for (const [index, { texture, image, chunk, page, path, pathOffset }] of layout.entries()) {
    bytes.set(chunk, page * TEXTURE_PAGE);
    bytes.set(path, tablesAt + pathOffset);
    const entry = entriesAt + index * TEXTURE_ENTRY;
    view.setInt32(entry + 4, pathOffset, true);
    view.setUint32(entry + 8, page, true);
    view.setUint32(entry + 12, chunk.length, true);
    view.setUint32(entry + 16, image.length, true);
    view.setUint32(entry + 20, 16, true);
    view.setUint16(entry + 24, texture.width, true);
    view.setUint16(entry + 26, texture.height, true);
    view.setUint16(entry + 28, 1, true);
    view.setUint16(entry + 30, 1, true);
    view.setUint16(entry + 38, 1, true);
    view.setUint8(entry + 48, texture.format);
  }

  view.setBigUint64(footerAt, fnv1a64(bytes.subarray(tablesAt, footerAt)), true);
  view.setUint32(footerAt + 8, pages, true);
  view.setUint32(footerAt + 12, textures.length, true);
  view.setUint32(footerAt + 16, pathTableSize, true);
  view.setUint32(footerAt + 20, 0, true);
  bytes.set(encoder.encode(TEXTURE_CACHE_MAGIC), footerAt + 24);
  view.setUint32(footerAt + 28, TEXTURE_CACHE_VERSION, true);
  return bytes;
}

/** A plain error when `value`, the texture's `field`, is not a whole number from 0 to `max`, which its entry field holds. */
function checkField(texture: TextureFixture, field: string, value: number, max: number): void {
  if (!Number.isInteger(value) || value < 0 || value > max) {
    throw new Error(`${texture.path}: ${field} ${value} does not fit its field, 0 to ${max}`);
  }
}

/**
 * BC3 blocks, or BC2 for `TEXTURE_FORMAT_DXT3`, that decode back to `rgba` exactly. Each
 * 4 × 4 block must be one colour whose red, green and blue are 0 or 255, which both endpoints
 * then hold with every index zero, and for BC2 an alpha that 4 bits hold (a multiple of 17);
 * anything else is a fixture mistake.
 */
export function encodeSolidBlocks(
  { path, width, height, rgba }: Pick<TextureFixture, "path" | "width" | "height" | "rgba">,
  format: number = TEXTURE_FORMAT_DXT5,
): Uint8Array {
  if (width % 4 !== 0 || height % 4 !== 0 || rgba.length !== width * height * 4) {
    throw new Error(
      `${path}: ${width} × ${height} with ${rgba.length} bytes is not whole 4 × 4 blocks of R, G, B, A`,
    );
  }
  const blocksAcross = width / 4;
  const blocksDown = height / 4;
  const blocks = new Uint8Array(dxt5Size(width, height));
  const view = new DataView(blocks.buffer);
  for (let blockY = 0; blockY < blocksDown; blockY++) {
    for (let blockX = 0; blockX < blocksAcross; blockX++) {
      const first = (blockY * 4 * width + blockX * 4) * 4;
      const colour = rgba.subarray(first, first + 4);
      for (let pixel = 0; pixel < 16; pixel++) {
        const at = ((blockY * 4 + Math.floor(pixel / 4)) * width + blockX * 4 + (pixel % 4)) * 4;
        if (rgba.subarray(at, at + 4).some((value, channel) => value !== colour[channel])) {
          throw new Error(`${path}: block ${blockX}, ${blockY} is not one colour`);
        }
      }
      const [red = 0, green = 0, blue = 0, alpha = 0] = colour;
      if (![red, green, blue].every((value) => value === 0 || value === 255)) {
        throw new Error(`${path}: block ${blockX}, ${blockY} has a channel other than 0 or 255`);
      }
      const block = (blockY * blocksAcross + blockX) * DXT5_BLOCK;
      const packed = ((red >> 3) << 11) | ((green >> 2) << 5) | (blue >> 3);
      if (format === TEXTURE_FORMAT_DXT3) {
        if (alpha % 17 !== 0)
          throw new Error(`${path}: block ${blockX}, ${blockY} has an alpha 4 bits cannot hold`);
        blocks.fill((alpha / 17) * 0x11, block, block + 8);
      } else {
        view.setUint8(block, alpha);
        view.setUint8(block + 1, alpha);
      }
      view.setUint16(block + 8, packed, true);
      view.setUint16(block + 10, packed, true);
    }
  }
  return blocks;
}
