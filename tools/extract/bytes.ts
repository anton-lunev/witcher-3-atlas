import { CorruptInput } from "./errors.ts";

const utf8 = new TextDecoder("utf-8", { fatal: true });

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
  #offset = 0;

  constructor(bytes: Uint8Array, file: string, offset = 0) {
    this.length = bytes.byteLength;
    this.#bytes = bytes;
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.#file = file;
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
    const value = this.#view.getBigUint64(start, true);
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
      this.fail(`64-bit value ${value} is above the safe integer range`, start);
    }
    return Number(value);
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
    return this.#decode(end === -1 ? field : field.subarray(0, end), start);
  }

  /** Returns the UTF-8 text up to the next NUL and consumes the NUL. */
  zString(): string {
    const start = this.#offset;
    const end = this.#bytes.indexOf(0, start);
    if (end === -1) {
      this.fail("string has no terminating NUL", start);
    }
    const text = this.#decode(this.#bytes.subarray(start, end), start);
    this.#offset = end + 1;
    return text;
  }

  /** Throws `CorruptInput` for this file at `offset`, by default the current one. */
  fail(reason: string, offset = this.#offset): never {
    throw new CorruptInput({ file: this.#file, offset, reason });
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

  #decode(bytes: Uint8Array, start: number): string {
    try {
      return utf8.decode(bytes);
    } catch {
      return this.fail("invalid UTF-8", start);
    }
  }
}
