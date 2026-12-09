/**
 * A `size` × `size` RGBA image at half the size. Each pixel is the average of
 * a 2 × 2 block, with each colour weighted by its alpha so that a transparent
 * neighbour does not darken an edge. `size` is even.
 */
export function reduce(rgba: Uint8Array, size: number): Uint8Array {
  const half = size / 2;
  const out = new Uint8Array(half * half * 4);
  for (let y = 0; y < half; y++) {
    for (let x = 0; x < half; x++) {
      // The four pixels of the block: north-west, north-east, south-west, south-east.
      const nw = (2 * y * size + 2 * x) * 4;
      const ne = nw + 4;
      const sw = nw + size * 4;
      const se = sw + 4;
      const nwAlpha = rgba[nw + 3]!;
      const neAlpha = rgba[ne + 3]!;
      const swAlpha = rgba[sw + 3]!;
      const seAlpha = rgba[se + 3]!;
      const alpha = nwAlpha + neAlpha + swAlpha + seAlpha;
      const target = (y * half + x) * 4;
      for (let channel = 0; channel < 3; channel++) {
        const weighted =
          rgba[nw + channel]! * nwAlpha +
          rgba[ne + channel]! * neAlpha +
          rgba[sw + channel]! * swAlpha +
          rgba[se + channel]! * seAlpha;
        // Rounded to nearest: floor((2S + A) / 2A) is floor(S / A + 1/2).
        out[target + channel] = alpha === 0 ? 0 : Math.floor((2 * weighted + alpha) / (2 * alpha));
      }
      out[target + 3] = (alpha + 2) >> 2;
    }
  }
  return out;
}

/**
 * One `size` × `size` RGBA image from four of `size / 2`, in the order
 * north-west, north-east, south-west, south-east. A missing quarter stays
 * transparent; four missing quarters give `undefined`.
 */
export function assemble(
  quarters: readonly [
    Uint8Array | undefined,
    Uint8Array | undefined,
    Uint8Array | undefined,
    Uint8Array | undefined,
  ],
  size: number,
): Uint8Array | undefined {
  if (quarters.every((quarter) => quarter === undefined)) {
    return undefined;
  }
  const half = size / 2;
  const row = half * 4;
  const out = new Uint8Array(size * size * 4);
  quarters.forEach((quarter, index) => {
    if (quarter === undefined) {
      return;
    }
    const left = (index % 2) * half;
    const top = Math.floor(index / 2) * half;
    for (let y = 0; y < half; y++) {
      out.set(quarter.subarray(y * row, (y + 1) * row), ((top + y) * size + left) * 4);
    }
  });
  return out;
}

/** True when every alpha of the RGBA image is 0. */
export function isTransparent(rgba: Uint8Array): boolean {
  for (let at = 3; at < rgba.length; at += 4) {
    if (rgba[at] !== 0) {
      return false;
    }
  }
  return true;
}
