/** Bytes in one BC3 block of 4 × 4 pixels: 8 of alpha, then 8 of colour. */
export const DXT5_BLOCK = 16;

/**
 * Decodes BC3 (DXT5) blocks into `width × height` pixels of R, G, B, A, rows
 * top to bottom. `data` holds `ceil(width / 4) × ceil(height / 4)` blocks, row
 * by row; the caller checks its length. Pixels of an edge block that fall
 * outside the image are dropped. The format's descriptions leave the rounding
 * open; this one is that of the reader that decoded the game's tiles.
 */
export function decodeDxt5(data: Uint8Array, width: number, height: number): Uint8Array {
  const rgba = new Uint8Array(width * height * 4);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const blocksAcross = Math.ceil(width / 4);
  const blocksDown = Math.ceil(height / 4);
  const alphas = new Uint8Array(8);
  const colours = new Uint8Array(12);

  for (let blockY = 0; blockY < blocksDown; blockY++) {
    for (let blockX = 0; blockX < blocksAcross; blockX++) {
      const block = (blockY * blocksAcross + blockX) * DXT5_BLOCK;
      alphaPalette(view.getUint8(block), view.getUint8(block + 1), alphas);
      colourPalette(view.getUint16(block + 8, true), view.getUint16(block + 10, true), colours);
      // 48 bits of alpha indices, read as two 24-bit halves so that the
      // shifts stay within 32-bit integers.
      const alphaLow = view.getUint16(block + 2, true) | (view.getUint8(block + 4) << 16);
      const alphaHigh = view.getUint16(block + 5, true) | (view.getUint8(block + 7) << 16);
      const colourIndices = view.getUint32(block + 12, true);

      for (let pixel = 0; pixel < 16; pixel++) {
        const x = blockX * 4 + (pixel % 4);
        const y = blockY * 4 + Math.floor(pixel / 4);
        if (x >= width || y >= height) {
          continue;
        }
        const alphaIndex =
          pixel < 8 ? (alphaLow >>> (pixel * 3)) & 7 : (alphaHigh >>> ((pixel - 8) * 3)) & 7;
        const colour = ((colourIndices >>> (pixel * 2)) & 3) * 3;
        const out = (y * width + x) * 4;
        rgba[out] = colours[colour] ?? 0;
        rgba[out + 1] = colours[colour + 1] ?? 0;
        rgba[out + 2] = colours[colour + 2] ?? 0;
        rgba[out + 3] = alphas[alphaIndex] ?? 0;
      }
    }
  }
  return rgba;
}

/** Fills the eight alpha values of a block from its endpoints. */
function alphaPalette(a0: number, a1: number, palette: Uint8Array): void {
  palette[0] = a0;
  palette[1] = a1;
  if (a0 > a1) {
    for (let step = 1; step <= 6; step++) {
      palette[step + 1] = Math.floor(((7 - step) * a0 + step * a1 + 3) / 7);
    }
  } else {
    for (let step = 1; step <= 4; step++) {
      palette[step + 1] = Math.floor(((5 - step) * a0 + step * a1 + 2) / 5);
    }
    palette[6] = 0;
    palette[7] = 255;
  }
}

/**
 * Fills the four colours of a block, three channels each, from its 5:6:5
 * endpoints. BC3 always interpolates two colours between the endpoints,
 * whichever of `c0` and `c1` is larger, unlike BC1.
 */
function colourPalette(c0: number, c1: number, palette: Uint8Array): void {
  const first = expand565(c0);
  const second = expand565(c1);
  for (let channel = 0; channel < 3; channel++) {
    const from = first[channel] ?? 0;
    const to = second[channel] ?? 0;
    palette[channel] = from;
    palette[3 + channel] = to;
    palette[6 + channel] = Math.floor((2 * from + to + 1) / 3);
    palette[9 + channel] = Math.floor((from + 2 * to + 1) / 3);
  }
}

/** The 8-bit red, green and blue of a 5:6:5 colour. */
function expand565(colour: number): readonly [number, number, number] {
  const expand5 = (value: number): number => (value * 527 + 23) >> 6;
  const expand6 = (value: number): number => (value * 259 + 33) >> 6;
  return [expand5(colour >>> 11), expand6((colour >>> 5) & 0x3f), expand5(colour & 0x1f)];
}
