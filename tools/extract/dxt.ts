import { endianness } from "node:os";

/** Bytes in one BC3 block of 4 × 4 pixels: 8 of alpha, then 8 of colour. */
export const DXT5_BLOCK = 16;

/** Bytes of BC3 data for a `width × height` image: whole blocks, row by row, edge blocks included. */
export function dxt5Size(width: number, height: number): number {
  return Math.ceil(width / 4) * Math.ceil(height / 4) * DXT5_BLOCK;
}

/**
 * Decodes BC3 (DXT5) blocks into `width × height` pixels of R, G, B, A, rows
 * top to bottom. `data` holds `dxt5Size(width, height)` bytes; the caller
 * checks its length, because bytes missing from shorter data read as zeros
 * instead of failing. Pixels of an edge block that fall outside the image are
 * dropped. The format's descriptions leave the rounding open; this one is that
 * of the reader that decoded the game's tiles.
 */
export function decodeDxt5(data: Uint8Array, width: number, height: number): Uint8Array {
  const rgba = new Uint8Array(width * height * 4);
  // One store per pixel: this loop is where the extractor spends its time. The
  // palettes hold R, G, B, A in bits 0, 8, 16 and 24, the byte order of a
  // little-endian word.
  const pixels = new Uint32Array(rgba.buffer);
  const blocksAcross = Math.ceil(width / 4);
  const blocksDown = Math.ceil(height / 4);
  const alphas = new Uint32Array(8);
  const colours = new Uint32Array(4);

  for (let blockY = 0; blockY < blocksDown; blockY++) {
    const rows = Math.min(4, height - blockY * 4);
    for (let blockX = 0; blockX < blocksAcross; blockX++) {
      const columns = Math.min(4, width - blockX * 4);
      const block = (blockY * blocksAcross + blockX) * DXT5_BLOCK;
      alphaPalette(data[block] ?? 0, data[block + 1] ?? 0, alphas);
      colourPalette(u16(data, block + 8), u16(data, block + 10), colours);
      // 48 bits of alpha indices as two 24-bit halves of two rows each, so
      // that the shifts stay within 32-bit integers.
      const alphaLow = u16(data, block + 2) | ((data[block + 4] ?? 0) << 16);
      const alphaHigh = u16(data, block + 5) | ((data[block + 7] ?? 0) << 16);
      const colourIndices = u16(data, block + 12) | (u16(data, block + 14) << 16);
      for (let row = 0; row < rows; row++) {
        const alphaRow = row < 2 ? alphaLow >>> (row * 12) : alphaHigh >>> ((row - 2) * 12);
        const colourRow = colourIndices >>> (row * 8);
        const out = (blockY * 4 + row) * width + blockX * 4;
        for (let column = 0; column < columns; column++) {
          pixels[out + column] =
            (colours[(colourRow >>> (column * 2)) & 3] ?? 0) |
            (alphas[(alphaRow >>> (column * 3)) & 7] ?? 0);
        }
      }
    }
  }
  if (endianness() === "BE") {
    Buffer.from(rgba.buffer).swap32();
  }
  return rgba;
}

/** Bytes in one BC1 block of 4 × 4 pixels: 8 of colour. */
export const DXT1_BLOCK = 8;

/** Bytes of BC1 data for a `width × height` image: whole blocks, row by row, edge blocks included. */
export function dxt1Size(width: number, height: number): number {
  return Math.ceil(width / 4) * Math.ceil(height / 4) * DXT1_BLOCK;
}

/**
 * Decodes BC1 (DXT1) blocks into `width × height` pixels of R, G, B, A, rows
 * top to bottom, as `decodeDxt5` does. A block whose first endpoint is not
 * above the second has three colours, the third halfway, and index 3 is
 * transparent black; otherwise it has four, as in BC3. `data` holds
 * `dxt1Size(width, height)` bytes, checked by the caller.
 */
export function decodeDxt1(data: Uint8Array, width: number, height: number): Uint8Array {
  const rgba = new Uint8Array(width * height * 4);
  const colours = new Uint32Array(4);
  const blocksAcross = Math.ceil(width / 4);
  for (let blockY = 0; blockY < Math.ceil(height / 4); blockY++) {
    for (let blockX = 0; blockX < blocksAcross; blockX++) {
      const block = (blockY * blocksAcross + blockX) * DXT1_BLOCK;
      const c0 = u16(data, block);
      const c1 = u16(data, block + 2);
      colourPalette(c0, c1, colours);
      if (c0 <= c1) {
        const [first = 0, second = 0] = colours;
        colours[2] =
          half(first & 0xff, second & 0xff) |
          (half((first >>> 8) & 0xff, (second >>> 8) & 0xff) << 8) |
          (half((first >>> 16) & 0xff, (second >>> 16) & 0xff) << 16);
      }
      const indices = u16(data, block + 4) | (u16(data, block + 6) << 16);
      for (let row = 0; row < Math.min(4, height - blockY * 4); row++) {
        for (let column = 0; column < Math.min(4, width - blockX * 4); column++) {
          const index = (indices >>> (row * 8 + column * 2)) & 3;
          const colour = colours[index] ?? 0;
          const transparent = c0 <= c1 && index === 3;
          const out = ((blockY * 4 + row) * width + blockX * 4 + column) * 4;
          rgba[out] = transparent ? 0 : colour & 0xff;
          rgba[out + 1] = transparent ? 0 : (colour >>> 8) & 0xff;
          rgba[out + 2] = transparent ? 0 : (colour >>> 16) & 0xff;
          rgba[out + 3] = transparent ? 0 : 255;
        }
      }
    }
  }
  return rgba;
}

/**
 * Decodes BC2 (DXT3) blocks into `width × height` pixels of R, G, B, A, rows
 * top to bottom, as `decodeDxt5` does. A block is 8 bytes of explicit alpha,
 * four bits per pixel in row order with the low nibble first, then 8 bytes of
 * colour that always interpolate two colours, as in BC3. `data` holds
 * `dxt5Size(width, height)` bytes, the same as BC3, checked by the caller.
 */
export function decodeDxt3(data: Uint8Array, width: number, height: number): Uint8Array {
  const rgba = new Uint8Array(width * height * 4);
  const colours = new Uint32Array(4);
  const blocksAcross = Math.ceil(width / 4);
  for (let blockY = 0; blockY < Math.ceil(height / 4); blockY++) {
    for (let blockX = 0; blockX < blocksAcross; blockX++) {
      const block = (blockY * blocksAcross + blockX) * DXT5_BLOCK;
      colourPalette(u16(data, block + 8), u16(data, block + 10), colours);
      const indices = u16(data, block + 12) | (u16(data, block + 14) << 16);
      for (let row = 0; row < Math.min(4, height - blockY * 4); row++) {
        const alphas = u16(data, block + row * 2);
        for (let column = 0; column < Math.min(4, width - blockX * 4); column++) {
          const colour = colours[(indices >>> (row * 8 + column * 2)) & 3] ?? 0;
          const out = ((blockY * 4 + row) * width + blockX * 4 + column) * 4;
          rgba[out] = colour & 0xff;
          rgba[out + 1] = (colour >>> 8) & 0xff;
          rgba[out + 2] = (colour >>> 16) & 0xff;
          rgba[out + 3] = ((alphas >>> (column * 4)) & 0xf) * 17;
        }
      }
    }
  }
  return rgba;
}

/** The channel halfway from `a` to `b`, rounded up. */
const half = (a: number, b: number): number => Math.floor((a + b + 1) / 2);

/** The little-endian 16-bit value at `at`. */
function u16(data: Uint8Array, at: number): number {
  return (data[at] ?? 0) | ((data[at + 1] ?? 0) << 8);
}

/** Fills the eight alpha values of a block from its endpoints, each in bits 24 to 31. */
function alphaPalette(a0: number, a1: number, palette: Uint32Array): void {
  palette[0] = a0 << 24;
  palette[1] = a1 << 24;
  if (a0 > a1) {
    for (let step = 1; step <= 6; step++) {
      palette[step + 1] = Math.floor(((7 - step) * a0 + step * a1 + 3) / 7) << 24;
    }
  } else {
    for (let step = 1; step <= 4; step++) {
      palette[step + 1] = Math.floor(((5 - step) * a0 + step * a1 + 2) / 5) << 24;
    }
    palette[6] = 0;
    palette[7] = 255 << 24;
  }
}

/**
 * Fills the four colours of a block, red in bits 0 to 7, green in 8 to 15 and
 * blue in 16 to 23, from its 5:6:5 endpoints. BC3 always interpolates two
 * colours between the endpoints, whichever of `c0` and `c1` is larger, unlike
 * BC1.
 */
function colourPalette(c0: number, c1: number, palette: Uint32Array): void {
  const r0 = expand5(c0 >>> 11);
  const g0 = expand6((c0 >>> 5) & 0x3f);
  const b0 = expand5(c0 & 0x1f);
  const r1 = expand5(c1 >>> 11);
  const g1 = expand6((c1 >>> 5) & 0x3f);
  const b1 = expand5(c1 & 0x1f);
  palette[0] = r0 | (g0 << 8) | (b0 << 16);
  palette[1] = r1 | (g1 << 8) | (b1 << 16);
  palette[2] = third(r0, r1) | (third(g0, g1) << 8) | (third(b0, b1) << 16);
  palette[3] = third(r1, r0) | (third(g1, g0) << 8) | (third(b1, b0) << 16);
}

const expand5 = (value: number): number => (value * 527 + 23) >> 6;
const expand6 = (value: number): number => (value * 259 + 33) >> 6;
/** The channel a third of the way from `near` to `far`. */
const third = (near: number, far: number): number => Math.floor((2 * near + far + 1) / 3);
