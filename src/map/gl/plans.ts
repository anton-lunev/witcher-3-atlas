import type { State } from "ol/layer/Layer";
import type { FrameState } from "ol/Map";
import {
  BUILDING_MAX_RESOLUTION,
  CAVE_MAX_RESOLUTION,
  type PlanPicture,
  type PlanScene,
  SHADE_OPACITY,
} from "../../interiors/overlay.ts";
import type { GpuTexture, PictureDraw, SpriteBackend } from "./backend.ts";

// docs/ui.md, 6.17, Plans on the GL layer: a plan fades in and out over this long where a zoom
// crosses its limit or its picture arrives, rather than appearing at once.
export const PLAN_FADE_MS = 150;
// docs/performance.md, GL renderer, Indoor plans: the plan textures kept on the graphics card.
export const PLAN_BUDGET_BYTES = 192 * 1024 * 1024;
// A side no texture exceeds; the few larger pictures draw a little soft at the closest zoom.
const MAX_SIDE = 4096;
// Pictures are fetched ahead from one octave above their limit and in a margin round the view.
const AHEAD_FACTOR = 2;
const MARGIN = 0.5;
// Decodes run off the main thread; uploads are held to this many texels a frame, so a zoom's
// landing, when finer textures arrive while the pins glide, keeps its frames short.
const LOADS = 4;
const UPLOAD_TEXELS = 1024 * 1024;
// Compressed pictures kept for a level-of-detail change.
const BLOB_BYTES = 48 * 1024 * 1024;

interface Lod {
  readonly width: number;
  readonly height: number;
  texture: GpuTexture | undefined;
  loading: boolean;
  used: number;
}

interface Fade {
  from: number;
  to: number;
  start: number;
}

// One picture file's textures; identical houses share a file.
interface Held {
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly lods: Map<string, Lod>;
}

interface Arrived {
  readonly held: Held;
  readonly lod: Lod;
  readonly bitmap: ImageBitmap;
}

export interface PlanStats {
  readonly bytes: number;
  readonly textures: number;
  readonly loads: number;
  readonly drawn: number;
}

const ease = (t: number): number => 1 - (1 - t) * (1 - t);

const limitOf = (picture: PlanPicture): number =>
  picture.building ? BUILDING_MAX_RESOLUTION : CAVE_MAX_RESOLUTION;

// The texture a picture needs at `resolution`: halved until no smaller than drawn, at most MAX_SIDE.
function sizeAt(
  picture: PlanPicture,
  resolution: number,
  pixelRatio: number,
): readonly [number, number] {
  const scale = (picture.metresPerPixel / resolution) * pixelRatio;
  const halvings = Math.max(0, Math.floor(Math.log2(1 / scale)));
  let width = Math.max(1, Math.ceil(picture.width / 2 ** halvings));
  let height = Math.max(1, Math.ceil(picture.height / 2 ** halvings));
  const over = Math.max(width, height) / MAX_SIDE;
  if (over > 1) {
    width = Math.max(1, Math.floor(width / over));
    height = Math.max(1, Math.floor(height / over));
  }
  return [width, height];
}

const alphaOf = (fade: Fade, time: number): number =>
  fade.from +
  (fade.to - fade.from) * ease(Math.min(1, Math.max(0, (time - fade.start) / PLAN_FADE_MS)));

// The indoor overlay's pictures as textures, one per picture and level of detail, drawn under the
// pins in the GL layer's canvas (docs/performance.md, GL renderer, Indoor plans).
export class PlanPictures {
  readonly #backend: SpriteBackend;
  readonly #changed: () => void;
  readonly #held = new Map<string, Held>();
  readonly #fades = new Map<PlanPicture, Fade>();
  readonly #shades = new Map<HTMLCanvasElement, GpuTexture>();
  readonly #blobs = new Map<string, Blob>();
  #blobBytes = 0;
  #arrived: Array<Arrived> = [];
  #loading = 0;
  #bytes = 0;
  #frame = 0;
  #loads = 0;
  #drawn = 0;
  #shown = new Set<PlanPicture>();
  #generation = -1;
  #released = false;

  constructor(backend: SpriteBackend, changed: () => void) {
    this.#backend = backend;
    this.#changed = changed;
  }

  stats(): PlanStats {
    let textures = 0;
    for (const held of this.#held.values())
      for (const lod of held.lods.values()) if (lod.texture !== undefined) textures += 1;
    return { bytes: this.#bytes, textures, loads: this.#loads, drawn: this.#drawn };
  }

  // The draws of one frame, shades first, then the pictures in the overlay's order; true while a
  // fade runs or pictures wait to be uploaded.
  frame(
    frameState: FrameState,
    state: State,
    scene: PlanScene,
    moving: boolean,
    out: Array<PictureDraw>,
  ): boolean {
    if (this.#generation !== this.#backend.generation) this.#forgetTextures();
    this.#frame += 1;
    const { viewState, pixelRatio, time } = frameState;
    const { resolution } = viewState;
    const extent = frameState.extent ?? [0, 0, 0, 0];
    const [minX = 0, minY = 0, maxX = 0, maxY = 0] = extent;
    const marginX = (maxX - minX) * MARGIN;
    const marginY = (maxY - minY) * MARGIN;
    const busy = this.#upload();
    let animating = busy;
    const shown = new Set<PlanPicture>();
    const pictures: Array<PictureDraw> = [];
    const shades: Array<PictureDraw> = [];
    const wanted: Array<{ held: Held; lod: Lod; far: number }> = [];
    const [cx = 0, cy = 0] = viewState.center;
    this.#drawn = 0;
    for (const { picture, shade } of scene.shown) {
      shown.add(picture);
      let held = this.#held.get(picture.src);
      if (held === undefined) {
        held = { src: picture.src, width: picture.width, height: picture.height, lods: new Map() };
        this.#held.set(picture.src, held);
      }
      const limit = limitOf(picture);
      const { x, y } = picture.centre;
      const { reach } = picture;
      const inView =
        x + reach >= minX && x - reach <= maxX && y + reach >= minY && y - reach <= maxY;
      const near =
        x + reach >= minX - marginX &&
        x - reach <= maxX + marginX &&
        y + reach >= minY - marginY &&
        y - reach <= maxY + marginY;
      if (near && resolution <= limit * AHEAD_FACTOR) {
        const [width, height] = sizeAt(picture, Math.min(resolution, limit), pixelRatio);
        const key = `${width}x${height}`;
        let lod = held.lods.get(key);
        if (lod === undefined) {
          lod = { width, height, texture: undefined, loading: false, used: 0 };
          held.lods.set(key, lod);
        }
        // During a gesture a picture with any texture keeps it; the finer one is fetched at rest.
        if (lod.texture === undefined && !lod.loading && !(moving && this.#holds(held)))
          wanted.push({ held, lod, far: (inView ? 0 : 1e12) + Math.hypot(x - cx, y - cy) });
        if (lod.texture !== undefined) lod.used = this.#frame;
      }
      const scale = (picture.metresPerPixel / resolution) * pixelRatio;
      const best = this.#best(held, picture.width * scale);
      const texture = best?.texture;
      const target = resolution <= limit && texture !== undefined ? 1 : 0;
      // A picture the overlay newly shows, a level picked or a plan chosen, is there at once; a zoom
      // limit or a picture arriving fades it.
      let fade = this.#fades.get(picture);
      if (!this.#shown.has(picture) || fade === undefined)
        fade = { from: target, to: target, start: time };
      else if (fade.to !== target) fade = { from: alphaOf(fade, time), to: target, start: time };
      this.#fades.set(picture, fade);
      const alpha = alphaOf(fade, time);
      if (alpha !== fade.to) animating = true;
      // Off screen it keeps its fade, so a pan brings it in as it is.
      if (!inView || best === undefined || texture === undefined || alpha <= 0) continue;
      best.used = this.#frame;
      const opacity = alpha * state.opacity;
      const snap = !moving;
      this.#drawn += 1;
      pictures.push({
        texture,
        centre: [x, y],
        width: picture.width * scale,
        height: picture.height * scale,
        rotation: picture.rotation,
        opacity: opacity * picture.opacity,
        snap,
      });
      if (shade !== undefined) {
        const made = this.#shade(shade.canvas);
        const size = (shade.perPixel / resolution) * pixelRatio;
        if (made !== undefined)
          shades.push({
            texture: made,
            centre: [x, y],
            width: shade.canvas.width * size,
            height: shade.canvas.height * size,
            rotation: picture.rotation,
            opacity: opacity * SHADE_OPACITY,
            snap,
          });
      }
    }
    for (const picture of this.#fades.keys()) if (!shown.has(picture)) this.#fades.delete(picture);
    for (const [src, held] of this.#held) if (held.lods.size === 0) this.#held.delete(src);
    this.#shown = shown;
    for (const [canvas, texture] of this.#shades)
      if (!scene.shown.some(({ shade }) => shade?.canvas === canvas)) {
        this.#backend.deleteTexture(texture);
        this.#bytes -= texture.bytes;
        this.#shades.delete(canvas);
      }
    this.#request(wanted.toSorted((one, other) => one.far - other.far));
    this.#trim();
    out.push(...shades, ...pictures);
    return animating || this.#arrived.length > 0;
  }

  // The finest texture held that is no finer than needed, else the finest held.
  #best(held: Held, needed: number): Lod | undefined {
    let best: Lod | undefined;
    for (const lod of held.lods.values()) {
      if (lod.texture === undefined) continue;
      if (best === undefined) {
        best = lod;
        continue;
      }
      const enough = lod.width >= needed;
      const bestEnough = best.width >= needed;
      if (enough ? !bestEnough || lod.width < best.width : !bestEnough && lod.width > best.width)
        best = lod;
    }
    return best;
  }

  #holds(held: Held): boolean {
    for (const lod of held.lods.values()) if (lod.texture !== undefined) return true;
    return false;
  }

  #shade(canvas: HTMLCanvasElement): GpuTexture | undefined {
    const known = this.#shades.get(canvas);
    if (known !== undefined) return known;
    const texture = this.#backend.createTexture(canvas);
    if (texture === undefined) return undefined;
    this.#bytes += texture.bytes;
    this.#shades.set(canvas, texture);
    return texture;
  }

  #request(wanted: ReadonlyArray<{ held: Held; lod: Lod }>): void {
    for (const { held, lod } of wanted) {
      if (this.#loading >= LOADS) return;
      lod.loading = true;
      this.#loading += 1;
      void this.#load(held, lod).finally(() => {
        this.#loading -= 1;
        lod.loading = false;
      });
    }
  }

  async #load(held: Held, lod: Lod): Promise<void> {
    try {
      const blob = await this.#blob(held.src);
      const full = lod.width === held.width && lod.height === held.height;
      // Decoded and scaled off the main thread, premultiplied as the blending expects.
      const bitmap = await createImageBitmap(blob, {
        premultiplyAlpha: "premultiply",
        ...(full
          ? {}
          : { resizeWidth: lod.width, resizeHeight: lod.height, resizeQuality: "high" as const }),
      });
      if (this.#released) {
        bitmap.close();
        return;
      }
      this.#arrived.push({ held, lod, bitmap });
      this.#changed();
    } catch {
      // A picture that fails to load draws nothing, as on the canvas path.
    }
  }

  async #blob(src: string): Promise<Blob> {
    const known = this.#blobs.get(src);
    if (known !== undefined) {
      this.#blobs.delete(src);
      this.#blobs.set(src, known);
      return known;
    }
    const response = await fetch(src);
    if (!response.ok) throw new Error(`${response.status} ${src}`);
    const blob = await response.blob();
    this.#blobs.set(src, blob);
    this.#blobBytes += blob.size;
    for (const [key, each] of this.#blobs) {
      if (this.#blobBytes <= BLOB_BYTES) break;
      this.#blobs.delete(key);
      this.#blobBytes -= each.size;
    }
    return blob;
  }

  // Uploads what arrived, a megatexel a frame, the rest in later frames.
  #upload(): boolean {
    let texels = 0;
    while (this.#arrived.length > 0) {
      if (texels >= UPLOAD_TEXELS) return true;
      const next = this.#arrived.shift();
      if (next === undefined) break;
      const { held, lod, bitmap } = next;
      if (this.#held.get(held.src) === held && lod.texture === undefined) {
        const texture = this.#backend.createTexture(bitmap);
        if (texture !== undefined) {
          lod.texture = texture;
          lod.used = this.#frame;
          this.#bytes += texture.bytes;
          this.#loads += 1;
          texels += bitmap.width * bitmap.height;
        }
      }
      bitmap.close();
    }
    return false;
  }

  // Frees the textures longest unused until the budget holds, never one drawn in this frame.
  #trim(): void {
    if (this.#bytes <= PLAN_BUDGET_BYTES) return;
    const held = [...this.#held.values()].flatMap((each) =>
      [...each.lods.entries()].flatMap(([key, lod]) =>
        lod.texture === undefined || lod.used >= this.#frame ? [] : [{ each, key, lod }],
      ),
    );
    for (const { each, key, lod } of held.toSorted((one, other) => one.lod.used - other.lod.used)) {
      if (this.#bytes <= PLAN_BUDGET_BYTES) return;
      if (lod.texture === undefined) continue;
      this.#backend.deleteTexture(lod.texture);
      this.#bytes -= lod.texture.bytes;
      lod.texture = undefined;
      if (!lod.loading) each.lods.delete(key);
    }
  }

  // A lost context took every texture with it.
  #forgetTextures(): void {
    this.#generation = this.#backend.generation;
    for (const held of this.#held.values())
      for (const [key, lod] of held.lods) {
        lod.texture = undefined;
        if (!lod.loading) held.lods.delete(key);
      }
    this.#shades.clear();
    for (const { bitmap } of this.#arrived) bitmap.close();
    this.#arrived = [];
    this.#bytes = 0;
  }

  lost(): void {
    this.#generation = -1;
  }

  release(): void {
    this.#released = true;
    for (const held of this.#held.values())
      for (const lod of held.lods.values())
        if (lod.texture !== undefined) this.#backend.deleteTexture(lod.texture);
    for (const texture of this.#shades.values()) this.#backend.deleteTexture(texture);
    for (const { bitmap } of this.#arrived) bitmap.close();
    this.#arrived = [];
    this.#held.clear();
    this.#fades.clear();
    this.#shades.clear();
    this.#blobs.clear();
    this.#bytes = 0;
  }
}
