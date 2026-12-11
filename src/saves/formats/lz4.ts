import { CorruptSave } from "../../data/schema.ts";

// One raw LZ4 block (no frame, no checksum) into exactly `size` bytes. `base` is the file offset
// of `src[0]`, which a failure names.
export function decodeLz4Block(src: Uint8Array, size: number, base = 0): Uint8Array {
  const dst = new Uint8Array(size);
  decodeLz4Into(src, dst, base);
  return dst;
}

// Fills all of `dst`, which may be a view into a larger buffer: a match never reaches before
// `dst[0]`, so each block stays independent.
export function decodeLz4Into(src: Uint8Array, dst: Uint8Array, base = 0): void {
  const fail = (reason: string, at: number): never => {
    throw new CorruptSave({ offset: base + at, reason, truncated: false });
  };
  const end = src.length;
  let s = 0;
  let d = 0;
  while (s < end) {
    const tokenAt = s;
    const token = src[s++] ?? 0;
    let literals = token >>> 4;
    if (literals === 15) {
      let byte = 255;
      while (byte === 255) {
        if (s >= end) fail("the LZ4 block ends inside a literal length", tokenAt);
        byte = src[s++] ?? 0;
        literals += byte;
      }
    }
    if (s + literals > end) fail("the LZ4 block ends inside a literal run", tokenAt);
    if (d + literals > dst.length) fail("the LZ4 block decodes past its declared size", tokenAt);
    // Most runs are short, and a subarray per run costs more than copying a few bytes.
    if (literals > 32) {
      dst.set(src.subarray(s, s + literals), d);
      s += literals;
      d += literals;
    } else {
      for (const stop = s + literals; s < stop;) dst[d++] = src[s++] ?? 0;
    }
    if (s === end) break;

    if (s + 2 > end) fail("the LZ4 block ends inside a match offset", s);
    const offset = (src[s] ?? 0) | ((src[s + 1] ?? 0) << 8);
    if (offset === 0) fail("an LZ4 match offset is 0", s);
    if (offset > d) fail("an LZ4 match reaches before the start of the block", s);
    s += 2;
    let length = token & 15;
    if (length === 15) {
      let byte = 255;
      while (byte === 255) {
        if (s >= end) fail("the LZ4 block ends inside a match length", tokenAt);
        byte = src[s++] ?? 0;
        length += byte;
      }
    }
    length += 4;
    if (d + length > dst.length) fail("the LZ4 block decodes past its declared size", tokenAt);
    let from = d - offset;
    if (offset >= length && length > 32) {
      dst.copyWithin(d, from, from + length);
      d += length;
    } else {
      // Byte by byte, an overlapping copy repeats the last `offset` bytes as LZ4 requires.
      for (const stop = d + length; d < stop;) dst[d++] = dst[from++] ?? 0;
    }
  }
  if (d !== dst.length) fail(`the LZ4 block decodes to ${d} bytes, not ${dst.length}`, end);
}
