import { GLIDE_STRIDE, LINE_FLOATS, STATIC_STRIDE } from "./backend.ts";

// A sprite as its image style draws, in device px round the anchor, with its atlas slot.
export interface Template {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly page: number;
  readonly x: number;
  readonly y: number;
  readonly opacity: number;
}

// Sprites packed as backend.ts lays them out, growing as they are added.
export class SpriteWriter {
  readonly stride: number;
  #bytes: ArrayBuffer;
  #f32: Float32Array;
  #u16: Uint16Array;
  #u32: Uint32Array;
  #u8: Uint8Array;
  count = 0;

  constructor(glide: boolean, capacity = 64) {
    this.stride = glide ? GLIDE_STRIDE : STATIC_STRIDE;
    this.#bytes = new ArrayBuffer(this.stride * capacity);
    this.#f32 = new Float32Array(this.#bytes);
    this.#u16 = new Uint16Array(this.#bytes);
    this.#u32 = new Uint32Array(this.#bytes);
    this.#u8 = new Uint8Array(this.#bytes);
  }

  #room(extra = 1): void {
    const need = (this.count + extra) * this.stride;
    if (need <= this.#bytes.byteLength) return;
    const grown = new ArrayBuffer(Math.max(need, this.#bytes.byteLength * 2));
    new Uint8Array(grown).set(this.#u8);
    this.#bytes = grown;
    this.#f32 = new Float32Array(grown);
    this.#u16 = new Uint16Array(grown);
    this.#u32 = new Uint32Array(grown);
    this.#u8 = new Uint8Array(grown);
  }

  push(x: number, y: number, t: Template, owner: number, fromX = x, fromY = y): void {
    this.#room();
    const at = this.count * this.stride;
    const f = at / 4;
    const h = at / 2;
    this.#f32[f] = x;
    this.#f32[f + 1] = y;
    this.#f32[f + 2] = t.left;
    this.#f32[f + 3] = t.top;
    this.#u16[h + 8] = t.width;
    this.#u16[h + 9] = t.height;
    this.#u16[h + 10] = t.x;
    this.#u16[h + 11] = t.y;
    this.#u32[f + 6] = owner;
    this.#u8[at + 28] = Math.round(Math.min(1, Math.max(0, t.opacity)) * 255);
    this.#u8[at + 29] = t.page;
    if (this.stride === GLIDE_STRIDE) {
      this.#f32[f + 8] = fromX;
      this.#f32[f + 9] = fromY;
    }
    this.count += 1;
  }

  // Appends another writer's sprites of the same stride.
  append(other: SpriteWriter): void {
    this.#room(other.count);
    this.#u8.set(other.bytes(), this.count * this.stride);
    this.count += other.count;
  }

  reset(): void {
    this.count = 0;
  }

  bytes(): Uint8Array {
    return this.#u8.subarray(0, this.count * this.stride);
  }
}

// What a sprite reads back for the perf harness's pop-in counter (tools/perf/popin.ts).
export interface SpriteAt {
  readonly x: number;
  readonly y: number;
  readonly fromX: number;
  readonly fromY: number;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly owner: number;
}

export function readSprites(bytes: Uint8Array, glide: boolean): Array<SpriteAt> {
  const stride = glide ? GLIDE_STRIDE : STATIC_STRIDE;
  const copy = bytes.slice();
  const f32 = new Float32Array(copy.buffer);
  const u16 = new Uint16Array(copy.buffer);
  const u32 = new Uint32Array(copy.buffer);
  const sprites: Array<SpriteAt> = [];
  for (let at = 0; at < copy.byteLength; at += stride) {
    const f = at / 4;
    const h = at / 2;
    const x = f32[f] ?? 0;
    const y = f32[f + 1] ?? 0;
    sprites.push({
      x,
      y,
      fromX: glide ? (f32[f + 8] ?? 0) : x,
      fromY: glide ? (f32[f + 9] ?? 0) : y,
      left: f32[f + 2] ?? 0,
      top: f32[f + 3] ?? 0,
      width: u16[h + 8] ?? 0,
      height: u16[h + 9] ?? 0,
      owner: u32[f + 6] ?? 0,
    });
  }
  return sprites;
}

export class LineWriter {
  #floats = new Float32Array(LINE_FLOATS * 16);
  count = 0;

  push(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    half: number,
    rgba: ArrayLike<number>,
  ): void {
    if ((this.count + 1) * LINE_FLOATS > this.#floats.length) {
      const grown = new Float32Array(this.#floats.length * 2);
      grown.set(this.#floats);
      this.#floats = grown;
    }
    const at = this.count * LINE_FLOATS;
    this.#floats.set([ax, ay, bx, by, half], at);
    this.#floats.set(rgba, at + 5);
    this.count += 1;
  }

  bytes(): Uint8Array {
    return new Uint8Array(this.#floats.buffer, 0, this.count * LINE_FLOATS * 4);
  }
}
