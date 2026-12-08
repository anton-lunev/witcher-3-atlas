import { CorruptInput } from "./errors.ts";

const utf8 = new TextDecoder("utf-8", { fatal: true });
// Decodes any byte, so a magic of arbitrary bytes compares unequal instead of failing to decode.
const latin1 = new TextDecoder("latin1");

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
  readonly #file: string;
  readonly #base: number;
  #offset = 0;

  /**
   * `base` is the file offset of the first of `bytes`, for a reader over one
   * part of a file: reads and `seek` count from the start of `bytes`, errors
   * name offsets in the file.
   */
  constructor(bytes: Uint8Array, file: string, offset = 0, base = 0) {
    this.length = bytes.byteLength;
    this.#bytes = bytes;
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.#file = file;
    this.#base = base;
    this.seek(offset);
  }

  get offset(): number {
    return this.#offset;
  }

  /** Moves the cursor to `offset`; `length` itself is allowed. */
  seek(offset: number): void {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > this.length) {
      this.fail(`cannot seek to ${offset} in ${this.length} bytes`, offset);
    }
    this.#offset = offset;
  }

  u8(): number {
    return this.#view.getUint8(this.#take(1));
  }

  u16(): number {
    return this.#view.getUint16(this.#take(2), true);
  }

  u32(): number {
    return this.#view.getUint32(this.#take(4), true);
  }

  i32(): number {
    return this.#view.getInt32(this.#take(4), true);
  }

  /** Throws when the value does not fit a number exactly. */
  u64(): number {
    const start = this.#take(8);
    const low = this.#view.getUint32(start, true);
    const high = this.#view.getUint32(start + 4, true);
    // Number.MAX_SAFE_INTEGER is 2^53 - 1, so the high half may use 21 bits.
    if (high > 0x1f_ffff) {
      this.fail("64-bit value is above the safe integer range", start);
    }
    return high * 0x1_0000_0000 + low;
  }

  f32(): number {
    return this.#view.getFloat32(this.#take(4), true);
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
    try {
      return utf8.decode(end === -1 ? field : field.subarray(0, end));
    } catch {
      return this.fail("invalid UTF-8", start);
    }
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
    const end = this.#bytes.indexOf(0, this.#offset);
    if (end === -1) {
      this.fail("string has no terminating NUL");
    }
    return this.fixedString(end + 1 - this.#offset);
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

  /** Advances past `size` bytes and returns the offset where they start. */
  #take(size: number): number {
    const start = this.#offset;
    if (!Number.isSafeInteger(size) || size < 0 || size > this.length - start) {
      this.fail(`cannot read ${size} bytes with ${this.length - start} left`, start);
    }
    this.#offset = start + size;
    return start;
  }
}
