import { GL_DIAGNOSTICS, mipBytes, type GpuTexture, type SpriteBackend } from "./backend.ts";

// docs/performance.md, Indoor plans.
export const PLAN_BUDGET_BYTES = 192 * 1024 * 1024;
const LOADS = 4;
const UPLOAD_TEXELS = 1024 * 1024;
const BLOB_BYTES = 48 * 1024 * 1024;

type TextureBackend = Pick<SpriteBackend, "createTexture" | "deleteTexture" | "uploadRows">;

type Source = string | HTMLCanvasElement;

export interface Need {
  readonly src: Source;
  width: number;
  height: number;
  far: number;
}

interface Cached {
  readonly texture: GpuTexture;
  used: number;
}

interface Pending {
  readonly controller: AbortController;
  readonly width: number;
  readonly height: number;
  image?: ImageBitmap | HTMLCanvasElement;
  texture?: GpuTexture;
  rows: number;
  failed?: boolean;
}

const fits = (a: Pick<Need, "width" | "height">, b: Need) =>
  a.width === b.width && a.height === b.height;

// If even the current view exceeds the budget, trade detail in its largest pictures for coverage.
function fit(needs: Array<Need>): void {
  let bytes = needs.reduce((sum, need) => sum + mipBytes(need.width, need.height), 0);
  while (bytes > PLAN_BUDGET_BYTES) {
    let largest: Need | undefined;
    for (const need of needs)
      if (
        typeof need.src === "string" &&
        need.width * need.height > (largest === undefined ? 1 : largest.width * largest.height)
      )
        largest = need;
    if (!largest) break;
    bytes -= mipBytes(largest.width, largest.height);
    largest.width = Math.ceil(largest.width / 2);
    largest.height = Math.ceil(largest.height / 2);
    bytes += mipBytes(largest.width, largest.height);
  }
}

export class PlanTextures {
  readonly #backend: TextureBackend;
  readonly #changed: () => void;
  readonly #cached = new Map<Source, Set<Cached>>();
  readonly #pending = new Map<Source, Pending>();
  readonly #blobs = new Map<string, Blob>();
  #blobBytes = 0;
  #decoding = new Set<Pending>();
  #waiting = false;
  #frame = 0;
  #bytes = 0;
  #loads = 0;
  #textures = 0;

  constructor(backend: TextureBackend, changed: () => void) {
    this.#backend = backend;
    this.#changed = changed;
  }

  readonly stats = GL_DIAGNOSTICS
    ? () => ({ bytes: this.#bytes, textures: this.#textures, loads: this.#loads })
    : undefined;

  best(src: Source, needed: number, visible = true): GpuTexture | undefined {
    const held = this.#cached.get(src);
    if (!held) return undefined;
    let best: Cached | undefined;
    for (const each of held) {
      const width = each.texture.width;
      const before = best?.texture.width;
      if (
        before === undefined ||
        (before < needed ? width > before : width >= needed && width < before)
      )
        best = each;
    }
    if (best && visible) best.used = this.#frame;
    return best?.texture;
  }

  frame(wanted: Map<Source, Need>, moving: boolean): boolean {
    this.#frame += 1;
    const needs = [...wanted.values()].toSorted((one, other) => one.far - other.far);
    fit(needs);
    for (const [src, held] of this.#cached)
      if (typeof src !== "string" && !wanted.has(src)) {
        for (const { texture } of held) this.#free(texture);
        if (GL_DIAGNOSTICS) this.#textures -= held.size;
        this.#cached.delete(src);
      }
    const keep = new Set<Cached>();
    for (const need of needs) {
      const held = this.#cached.get(need.src);
      if (!held) continue;
      const ready = [...held].find(({ texture }) => fits(texture, need));
      if (ready || moving) {
        const chosen = ready?.texture ?? this.best(need.src, need.width);
        for (const each of held)
          if (each.texture === chosen) {
            each.used = this.#frame;
            keep.add(each);
          }
        wanted.delete(need.src);
      }
    }
    for (const [src, job] of this.#pending) {
      const need = wanted.get(src);
      if (!need || !fits(job, need)) this.#cancel(src, job);
    }
    let loading = 0;
    for (const job of this.#decoding) if (job.controller.signal.aborted) loading += 1;
    for (const [src, job] of this.#pending)
      if (typeof src === "string" && !job.failed) loading += 1;

    let remaining = UPLOAD_TEXELS;
    let busy = false;
    let waiting = false;
    for (const { src, width, height } of needs) {
      if (!wanted.has(src)) continue;
      let job = this.#pending.get(src);
      if (!job) {
        if (typeof src === "string" && loading >= LOADS) {
          waiting = true;
          continue;
        }
        job = { controller: new AbortController(), width, height, rows: 0 };
        this.#pending.set(src, job);
        if (typeof src === "string") {
          loading += 1;
          void this.#load(src, job);
        } else job.image = src;
      }
      if (!job.image) continue;
      const rows = Math.min(height - job.rows, Math.floor(remaining / width));
      if (rows <= 0) {
        busy = true;
        continue;
      }
      if (!job.texture) {
        const bytes = mipBytes(width, height);
        this.#trim(bytes, keep);
        const texture =
          this.#bytes + bytes <= PLAN_BUDGET_BYTES
            ? this.#backend.createTexture(width, height)
            : undefined;
        if (!texture) {
          this.#cancel(src, job);
          continue;
        }
        job.texture = texture;
        this.#bytes += texture.bytes;
      }
      this.#backend.uploadRows(job.texture, job.image, job.rows, rows);
      remaining -= rows * width;
      job.rows += rows;
      if (job.rows < height) {
        busy = true;
        continue;
      }
      if (job.image instanceof ImageBitmap) job.image.close();
      this.#pending.delete(src);
      if (typeof src === "string") loading -= 1;
      const cached = { texture: job.texture, used: this.#frame };
      const held = this.#cached.get(src) ?? new Set<Cached>();
      held.add(cached);
      this.#cached.set(src, held);
      keep.add(cached);
      if (GL_DIAGNOSTICS) this.#loads += 1;
      if (GL_DIAGNOSTICS) this.#textures += 1;
    }
    this.#waiting = waiting;
    return busy || (waiting && loading < LOADS);
  }

  async #load(src: string, job: Pending): Promise<void> {
    const { signal } = job.controller;
    try {
      const blob = await this.#blob(src, signal);
      signal.throwIfAborted();
      this.#decoding.add(job);
      const image = await createImageBitmap(blob, {
        premultiplyAlpha: "premultiply",
        resizeWidth: job.width,
        resizeHeight: job.height,
        resizeQuality: "high",
      });
      // createImageBitmap has no abort signal. Discard a stale decode before it reaches the GPU.
      if (signal.aborted) image.close();
      else job.image = image;
    } catch {
      // Retry a broken picture only after it leaves the request set.
      job.failed = true;
    } finally {
      this.#decoding.delete(job);
      if (!signal.aborted || this.#waiting) this.#changed();
    }
  }

  async #blob(src: string, signal: AbortSignal): Promise<Blob> {
    const known = this.#blobs.get(src);
    if (known !== undefined) {
      this.#blobs.delete(src);
      this.#blobs.set(src, known);
      return known;
    }
    const response = await fetch(src, { signal });
    if (!response.ok) throw new Error(`${response.status} ${src}`);
    const blob = await response.blob();
    signal.throwIfAborted();
    this.#blobs.set(src, blob);
    this.#blobBytes += blob.size;
    for (const [key, each] of this.#blobs) {
      if (this.#blobBytes <= BLOB_BYTES) break;
      this.#blobs.delete(key);
      this.#blobBytes -= each.size;
    }
    return blob;
  }

  #cancel(src: Source, job: Pending): void {
    job.controller.abort();
    if (job.image instanceof ImageBitmap) job.image.close();
    if (job.texture) this.#free(job.texture);
    this.#pending.delete(src);
  }

  #free(texture: GpuTexture): void {
    this.#backend.deleteTexture(texture);
    this.#bytes -= texture.bytes;
  }

  #trim(bytes: number, keep: ReadonlySet<Cached>): void {
    if (this.#bytes + bytes <= PLAN_BUDGET_BYTES) return;
    const candidates = [...this.#cached].flatMap(([src, held]) =>
      [...held].flatMap((each) => (keep.has(each) ? [] : [{ src, held, each }])),
    );
    for (const { src, held, each } of candidates.toSorted((a, b) => a.each.used - b.each.used)) {
      if (this.#bytes + bytes <= PLAN_BUDGET_BYTES) break;
      this.#free(each.texture);
      if (GL_DIAGNOSTICS) this.#textures -= 1;
      held.delete(each);
      if (!held.size) this.#cached.delete(src);
    }
  }

  clear(): void {
    this.#waiting = false;
    for (const [src, job] of this.#pending) this.#cancel(src, job);
    for (const held of this.#cached.values()) for (const { texture } of held) this.#free(texture);
    this.#cached.clear();
    if (GL_DIAGNOSTICS) this.#textures = 0;
  }

  release(): void {
    this.clear();
    this.#blobs.clear();
    this.#blobBytes = 0;
  }
}
