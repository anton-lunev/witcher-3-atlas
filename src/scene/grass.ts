import type { SceneAssets } from "./assets.ts";
import { type Frame, seen } from "./camera.ts";

const TILE = 12;
const STRIDE = 5;
const layers = [
  { radius: 7, count: 18, limit: 165, fine: false },
  { radius: 3, count: 42, limit: 78, fine: true },
];
const maxFloats = layers.reduce((n, l) => n + STRIDE * ((2 * l.radius + 1) * l.count) ** 2, 0);

function random(n: number): number {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

// Neighbouring tiles interpolate the same corners, including across the world origin.
function patchNoise(x: number, y: number): number {
  const i = Math.floor(x),
    j = Math.floor(y);
  const u = x - i,
    v = y - j;
  const sx = u * u * (3 - 2 * u),
    sy = v * v * (3 - 2 * v);
  const stepX = 73856093,
    stepY = 19349663;
  const k = Math.imul(i, stepX) + Math.imul(j, stepY);
  const a = random(k) * (1 - sx) + random(k + stepX) * sx;
  const b = random(k + stepY) * (1 - sx) + random(k + stepX + stepY) * sx;
  return a + (b - a) * sy - 0.5;
}

function sprite(type: number, r: number): number {
  if (type === 8) return r < 0.55 ? 6 + Math.floor(r * 7) : 15;
  if (type === 5) return r < 0.72 ? 6 + Math.floor(r * 5) : 5;
  if (type === 4 && r < 0.28) return r < 0.16 ? 6 : r < 0.23 ? 7 : 15;
  if (type === 6 && r < 0.35) return 15;
  if (type === 7 && r < 0.067) return 11 + Math.floor(r * 44);
  if (type === 3 && r < 0.039) return r < 0.009 ? 14 : 10;
  return Math.floor(r * 6);
}

interface Patch {
  readonly data: Float32Array;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly reach: number;
  readonly fine: boolean;
  visible: boolean;
}

type Land = Pick<SceneAssets, "manifest" | "roads" | "terrain" | "cover">;

function tile(
  { manifest, roads, terrain, cover }: Land,
  tx: number,
  ty: number,
  { count, fine, radius }: (typeof layers)[number],
): Patch {
  const { minX, minY, size } = manifest.world;
  const { cover: side, roads: roadSide } = manifest.overview;
  const values = new Float32Array(count * count * STRIDE);
  let at = 0,
    low = Infinity,
    high = -Infinity;
  for (let j = 0; j < count; j++)
    for (let i = 0; i < count; i++) {
      const key =
        Math.imul(tx * count + i, 73856093) ^
        Math.imul(ty * count + j, 19349663) ^
        (fine ? 97531 : 0);
      const x = (tx + (i + random(key)) / count) * TILE,
        y = (ty + (j + random(key + 1)) / count) * TILE;
      const u = (x - minX) / size,
        v = 1 - (y - minY) / size;
      if (u < 0 || v < 0 || u >= 1 || v >= 1) continue;
      const sx = Math.floor(u * side + 0.62 * (random(key + 17) - 0.5)),
        sy = Math.floor(v * side + 0.62 * (random(key + 19) - 0.5));
      if (sx < 0 || sy < 0 || sx >= side || sy >= side) continue;
      const type = cover[sx + side * sy]! >> 4;
      if (type === 0 || roads[Math.floor(u * roadSide) + roadSide * Math.floor(v * roadSide)] !== 0)
        continue;
      const patch =
        2.9 * patchNoise(x * 0.27 + y * 0.13, y * 0.27 - x * 0.13) +
        1.65 * patchNoise(x * 0.85, y * 0.85);
      const z = terrain.ground(x, y);
      const bank = z - terrain.level(x, y);
      const marsh = type === 8 && bank < 0.42;
      if (bank < (marsh ? -0.11 : 0.16)) continue;
      const short = type === 1 || type === 6 || (type === 8 && !marsh);
      if (marsh && patch < 0.14 + random(key + 10) * 0.57) continue;
      if (random(key + 2) > (short ? 0.38 : type === 4 ? 0.78 : 0.94) + 0.2 * patch) continue;
      low = Math.min(low, z);
      high = Math.max(high, z);
      const id = sprite(marsh ? 1 : type, random(key + 3));
      const height =
        (short ? 0.27 : type === 4 ? 0.38 : 0.51) * (0.64 + 0.68 * random(key + 4) + 0.105 * patch);
      values[at++] = x;
      values[at++] = y;
      values[at++] = z;
      values[at++] = fine ? -height * 0.81 : height;
      values[at++] = id + random(key + 5) * 0.999;
    }
  return {
    data: values.subarray(0, at),
    x: (tx + 0.5) * TILE,
    y: (ty + 0.5) * TILE,
    z: at ? (low + high) / 2 : 0,
    radius: at ? Math.hypot(TILE / Math.SQRT2, (high - low) / 2) + 1 : 0,
    reach: radius * TILE,
    fine,
    visible: false,
  };
}

// The same world cells survive pans and rotations. Only the entering strip needs height samples.
export class Grass {
  readonly #assets: Land;
  readonly #data = new Float32Array(maxFloats);
  #tiles = new Map<string, Patch>();
  #last = "";
  constructor(assets: Land) {
    this.#assets = assets;
  }

  invalidate(): void {
    this.#last = "";
    this.#tiles.clear();
  }

  #refresh({ x, y, distance }: Frame): boolean {
    const col = Math.floor(x / TILE),
      row = Math.floor(y / TILE);
    const key = col + ":" + row + ":" + layers.filter((layer) => distance < layer.limit).length;
    if (this.#last === key) return false;
    this.#last = key;
    const next = new Map<string, Patch>();
    for (const layer of layers) {
      const { radius, count, limit } = layer;
      if (distance >= limit) continue;
      for (let ty = row - radius; ty <= row + radius; ty++)
        for (let tx = col - radius; tx <= col + radius; tx++) {
          const id = tx + ":" + ty + ":" + count;
          next.set(id, this.#tiles.get(id) ?? tile(this.#assets, tx, ty, layer));
        }
    }
    this.#tiles = next;
    return true;
  }

  update(frame: Frame, shadow = false): Float32Array<ArrayBuffer> | undefined {
    let dirty = this.#refresh(frame);
    for (const patch of this.#tiles.values()) {
      const { x, y, z, radius, reach } = patch;
      const visible =
        radius > 0 &&
        (x - frame.x) ** 2 + (y - frame.y) ** 2 < (reach + radius) ** 2 &&
        (shadow ? !patch.fine : seen(frame, x, y, z, radius) !== undefined);
      if (visible !== patch.visible) {
        patch.visible = visible;
        dirty = true;
      }
    }
    if (!dirty) return;
    let at = 0;
    for (const { visible, data } of this.#tiles.values()) {
      if (!visible) continue;
      this.#data.set(data, at);
      at += data.length;
    }
    return this.#data.subarray(0, at);
  }
}
