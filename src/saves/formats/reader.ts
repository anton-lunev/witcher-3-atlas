import { CorruptSave } from "../../data/schema.ts";

// Latin-1 maps every byte to one character, so a damaged name still decodes and then fails a lookup.
const latin1 = new TextDecoder("latin1");

// Every read is little-endian and bounds-checked. `base` is added to each offset a failure names,
// so a reader over the body reports file offsets, as the body's own stored offsets are.
export class SaveReader {
  readonly bytes: Uint8Array;
  readonly length: number;
  readonly base: number;
  readonly #view: DataView;

  constructor(bytes: Uint8Array, base = 0) {
    this.bytes = bytes;
    this.length = bytes.byteLength;
    this.base = base;
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  fail(reason: string, at: number, truncated = false): never {
    throw new CorruptSave({ offset: this.base + at, reason, truncated });
  }

  need(at: number, size: number, what: string): void {
    if (!Number.isSafeInteger(at) || at < 0 || size < 0 || at + size > this.length) {
      this.fail(`${what} runs past the end of its data`, Math.max(0, Math.min(at, this.length)));
    }
  }

  u8(at: number): number {
    this.need(at, 1, "a byte");
    return this.#view.getUint8(at);
  }

  u16(at: number): number {
    this.need(at, 2, "a u16");
    return this.#view.getUint16(at, true);
  }

  u32(at: number): number {
    this.need(at, 4, "a u32");
    return this.#view.getUint32(at, true);
  }

  i32(at: number): number {
    this.need(at, 4, "an i32");
    return this.#view.getInt32(at, true);
  }

  f32(at: number, what: string): number {
    this.need(at, 4, what);
    const value = this.#view.getFloat32(at, true);
    if (!Number.isFinite(value)) this.fail(`${what} is not a finite number`, at);
    return value;
  }

  text(at: number, length: number, what: string): string {
    this.need(at, length, what);
    return latin1.decode(this.bytes.subarray(at, at + length));
  }

  is(at: number, magic: string): boolean {
    if (at < 0 || at + magic.length > this.length) return false;
    for (let index = 0; index < magic.length; index++) {
      if (this.bytes[at + index] !== magic.charCodeAt(index)) return false;
    }
    return true;
  }

  expect(at: number, magic: string): void {
    if (!this.is(at, magic)) this.fail(`expected "${magic}"`, at);
  }
}
