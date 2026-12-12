import { CorruptInput } from "./errors.ts";

export const asBuffer = (bytes: Uint8Array): Buffer =>
  Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

export function mentions(bytes: Uint8Array, needles: ReadonlyArray<Buffer>): boolean {
  const buffer = asBuffer(bytes);
  return needles.some((needle) => buffer.includes(needle));
}

const utf8 = new TextDecoder("utf-8", { fatal: true });
// Decodes any byte, so a magic of arbitrary bytes compares unequal instead of failing to decode.
const latin1 = new TextDecoder("latin1");

/** `bytes` as UTF-8 text; text that is not UTF-8 is corrupt input for `file` at `offset`. */
export function utf8Text(bytes: Uint8Array, file: string, offset = 0): string {
  try {
    return utf8.decode(bytes);
  } catch {
    throw new CorruptInput({ file, offset, reason: "invalid UTF-8" });
  }
}

/** What a reader made by `part` shares with the reader it was taken from; not exported, only `part` passes one. */
interface Part {
  readonly view: DataView;
  readonly begin: number;
  readonly length: number;
}

/**
 * A cursor over the bytes of one game file. Every read is little-endian,
 * advances the cursor and throws `CorruptInput` naming the file and the offset
 * where it started instead of reading past the end, so a truncated file stops
 * the reader rather than producing fewer values.
 */
export class ByteReader {
  readonly length: number;
  readonly #bytes: Uint8Array;
  readonly #view: DataView;
  // Where the reader's offset 0 is in `#bytes` and `#view`: not 0 for a part.
  readonly #begin: number;
  readonly #file: string;
  readonly #base: number;
  #offset = 0;

  /**
   * `base` is the file offset of the first of `bytes`, for a reader over one
   * part of a file: reads and `seek` count from the start of `bytes`, errors
   * name offsets in the file. The fifth argument is for the method `part` only.
   */
  constructor(bytes: Uint8Array, file: string, offset = 0, base = 0, part?: Part) {
    this.length = part?.length ?? bytes.byteLength;
    this.#bytes = bytes;
    this.#view = part?.view ?? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.#begin = part?.begin ?? 0;
    this.#file = file;
    this.#base = base;
    this.seek(offset);
  }

  /**
   * A reader over `length` bytes from `start` of this one, sharing its bytes
   * and its view: a reader per value then costs no `DataView`. Its errors name
   * file offsets like this reader's.
   */
  part(start: number, length: number): ByteReader {
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(length) ||
      start < 0 ||
      length < 0 ||
      start + length > this.length
    ) {
      this.fail(`cannot take ${length} bytes at ${start} of ${this.length}`, start);
    }
    return new ByteReader(this.#bytes, this.#file, 0, this.#base + start, {
      view: this.#view,
      begin: this.#begin + start,
      length,
    });
  }

  get offset(): number {
    return this.#offset;
  }

  /**
   * Moves the cursor to `offset`; `length` itself is allowed. A target that is
   * not finite is reported at the current offset, and the reason names it.
   */
  seek(offset: number): void {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > this.length) {
      this.fail(
        `cannot seek to ${offset} in ${this.length} bytes`,
        Number.isFinite(offset) ? offset : this.#offset,
      );
    }
    this.#offset = offset;
  }

  u8(): number {
    return this.#view.getUint8(this.#take(1));
  }

  i8(): number {
    return this.#view.getInt8(this.#take(1));
  }

  u16(): number {
    return this.#view.getUint16(this.#take(2), true);
  }

  i16(): number {
    return this.#view.getInt16(this.#take(2), true);
  }

  u32(): number {
    return this.#view.getUint32(this.#take(4), true);
  }

  i32(): number {
    return this.#view.getInt32(this.#take(4), true);
  }

  /** Throws when the value does not fit a number exactly. */
  u64(): number {
    const start = this.#offset;
    const at = this.#take(8);
    const low = this.#view.getUint32(at, true);
    const high = this.#view.getUint32(at + 4, true);
    // Number.MAX_SAFE_INTEGER is 2^53 - 1, so the high half may use 21 bits.
    if (high > 0x1f_ffff) {
      this.fail("64-bit value is above the safe integer range", start);
    }
    return high * 0x1_0000_0000 + low;
  }

  /** The full unsigned 64-bit range, which `u64` refuses above 2^53 - 1. */
  bigUint64(): bigint {
    return this.#view.getBigUint64(this.#take(8), true);
  }

  bigInt64(): bigint {
    return this.#view.getBigInt64(this.#take(8), true);
  }

  f32(): number {
    return this.#view.getFloat32(this.#take(4), true);
  }

  f64(): number {
    return this.#view.getFloat64(this.#take(8), true);
  }

  /**
   * The variable-length integer of `docs/data-sources.md`: the first byte holds
   * the sign flag `0x80`, the continuation flag `0x40` and 6 value bits, each
   * later byte the continuation flag `0x80` and 7 value bits, lowest bits
   * first. The resource container's `String` reads the sign flag as "single-byte
   * characters"; an encoding without it is a `count`.
   */
  varInt(): { readonly value: number; readonly sign: boolean } {
    const start = this.#offset;
    const first = this.u8();
    let value = first & 0x3f;
    let more = (first & 0x40) !== 0;
    let scale = 0x40;
    while (more) {
      const next = this.u8();
      value += (next & 0x7f) * scale;
      scale *= 0x80;
      more = (next & 0x80) !== 0;
    }
    if (!Number.isSafeInteger(value)) {
      this.fail("variable-length integer is above the safe integer range", start);
    }
    return { value, sign: (first & 0x80) !== 0 };
  }

  /** A `varInt` used as a count, which has no sign: the sign flag set is corrupt input at the count's start. */
  count(): number {
    const start = this.#offset;
    const { value, sign } = this.varInt();
    if (sign) {
      this.fail("count has the sign flag 0x80 set", start);
    }
    return value;
  }

  /** A view on the same memory, not a copy. */
  bytes(length: number): Uint8Array {
    const start = this.#take(length);
    return this.#bytes.subarray(start, start + length);
  }

  /** Consumes `length` bytes and returns the UTF-8 text before the first NUL in them. */
  fixedString(length: number): string {
    const start = this.#offset;
    const field = this.bytes(length);
    const end = field.indexOf(0);
    return utf8Text(end === -1 ? field : field.subarray(0, end), this.#file, this.#base + start);
  }

  /** Consumes the ASCII magic `expected`, or throws at its start that the file is not `what`. */
  magic(expected: string, what: string): void {
    const start = this.#offset;
    if (latin1.decode(this.bytes(expected.length)) !== expected) {
      this.fail(`not ${what}: the magic is not ${expected}`, start);
    }
  }

  /** Returns the UTF-8 text up to the next NUL and consumes the NUL. */
  zString(): string {
    const start = this.#begin + this.#offset;
    const end = this.#bytes.indexOf(0, start);
    // A part ends before the end of `#bytes`: a NUL after it is not this reader's.
    if (end === -1 || end >= this.#begin + this.length) {
      this.fail("string has no terminating NUL");
    }
    return this.fixedString(end + 1 - start);
  }

  /**
   * Throws `CorruptInput` for this file at `offset` of the reader's bytes, by
   * default the current one; the error names that place in the file.
   * An `offset` computed from corrupt values can be NaN or infinite, which the
   * error cannot hold, so the error then names the current offset and the
   * reason names the bad one.
   */
  fail(reason: string, offset = this.#offset): never {
    throw Number.isFinite(offset)
      ? new CorruptInput({ file: this.#file, offset: this.#base + offset, reason })
      : new CorruptInput({
          file: this.#file,
          offset: this.#base + this.#offset,
          reason: `${reason} (at offset ${offset})`,
        });
  }

  /** Advances past `size` bytes and returns where they start in `#bytes` and `#view`. */
  #take(size: number): number {
    const start = this.#offset;
    if (!Number.isSafeInteger(size) || size < 0 || size > this.length - start) {
      this.fail(`cannot read ${size} bytes with ${this.length - start} left`, start);
    }
    this.#offset = start + size;
    return this.#begin + start;
  }
}
