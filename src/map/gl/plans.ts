import type { State } from "ol/layer/Layer";
import type { FrameState } from "ol/Map";
import {
  BUILDING_MAX_RESOLUTION,
  CAVE_MAX_RESOLUTION,
  type PlanPicture,
  type PlanScene,
  SHADE_OPACITY,
} from "../../interiors/overlay.ts";
import { prefersReducedMotion } from "../motion.ts";
import { GL_DIAGNOSTICS, type PictureDraw, type SpriteBackend } from "./backend.ts";
import { type Need, PlanTextures } from "./plan-textures.ts";

// docs/ui.md, 6.17, Plans on the GL layer: a plan fades in and out over this long where a zoom
// crosses its limit or its picture arrives, rather than appearing at once.
export const PLAN_FADE_MS = 150;
// A side no texture exceeds; the few larger pictures draw a little soft at the closest zoom.
const MAX_SIDE = 4096;
// Pictures are fetched ahead from one octave above their limit and in a margin round the view.
const AHEAD_FACTOR = 2;
const MARGIN = 0.5;

interface Fade {
  from: number;
  to: number;
  start: number;
  chosen: boolean;
  immediate: boolean;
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
  readonly #textures: PlanTextures;
  readonly #fades = new Map<PlanPicture, Fade>();
  #drawn = 0;

  constructor(backend: SpriteBackend, changed: () => void) {
    this.#textures = new PlanTextures(backend, changed);
  }

  readonly stats = GL_DIAGNOSTICS
    ? (): PlanStats => ({ ...this.#textures.stats!(), drawn: this.#drawn })
    : undefined;

  // The draws of one frame, shades first, then the pictures in the overlay's order; true while a
  // fade runs or pictures wait to be uploaded.
  frame(
    frameState: FrameState,
    state: State,
    scene: PlanScene,
    moving: boolean,
    out: Array<PictureDraw>,
  ): boolean {
    const { viewState, pixelRatio, time } = frameState;
    const { resolution } = viewState;
    const extent = frameState.extent ?? [0, 0, 0, 0];
    const [minX = 0, minY = 0, maxX = 0, maxY = 0] = extent;
    const marginX = (maxX - minX) * MARGIN;
    const marginY = (maxY - minY) * MARGIN;
    const reduced = prefersReducedMotion();
    const shown = new Set<PlanPicture>();
    const visible = new Set<PlanPicture>();
    const pictures: Array<PictureDraw> = [];
    const shades: Array<PictureDraw> = [];
    const wanted = new Map<string | HTMLCanvasElement, Need>();
    const [cx = 0, cy = 0] = viewState.center;
    if (GL_DIAGNOSTICS) this.#drawn = 0;
    for (const { picture, shade } of scene.shown) {
      shown.add(picture);
      const limit = limitOf(picture);
      const { x, y } = picture.centre;
      const reach = shade
        ? Math.max(
            picture.reach,
            (Math.hypot(shade.canvas.width, shade.canvas.height) * shade.perPixel) / 2,
          )
        : picture.reach;
      const inView =
        x + reach >= minX && x - reach <= maxX && y + reach >= minY && y - reach <= maxY;
      const near =
        x + reach >= minX - marginX &&
        x - reach <= maxX + marginX &&
        y + reach >= minY - marginY &&
        y - reach <= maxY + marginY;
      if (inView) visible.add(picture);
      if (!near || resolution > limit * AHEAD_FACTOR) continue;
      const [width, height] = sizeAt(picture, Math.min(resolution, limit), pixelRatio);
      const far = (inView ? 0 : 1e12) + Math.hypot(x - cx, y - cy);
      const { src } = picture;
      const known = wanted.get(src);
      if (known) {
        known.far = Math.min(known.far, far);
        known.width = Math.max(known.width, width);
        known.height = Math.max(known.height, height);
      } else wanted.set(src, { src, width, height, far });
      if (shade && inView) {
        const canvas = shade.canvas;
        wanted.set(canvas, { src: canvas, width: canvas.width, height: canvas.height, far });
      }
    }
    let animating = this.#textures.frame(wanted, moving);
    for (const { picture, shade, chosen } of scene.shown) {
      const { x, y } = picture.centre;
      const scale = (picture.metresPerPixel / resolution) * pixelRatio;
      const texture = this.#textures.best(picture.src, picture.width * scale, visible.has(picture));
      const within = resolution <= limitOf(picture);
      const target = within && texture !== undefined ? 1 : 0;
      const previous = this.#fades.get(picture);
      const immediate = chosen && within && (previous?.chosen !== true || previous.immediate);
      let fade = previous;
      if (!fade || reduced || immediate || fade.chosen !== chosen || fade.immediate)
        fade = { from: target, to: target, start: time, chosen, immediate: immediate && !texture };
      else if (fade.to !== target)
        fade = { from: alphaOf(fade, time), to: target, start: time, chosen, immediate: false };
      this.#fades.set(picture, fade);
      const alpha = alphaOf(fade, time);
      if (!visible.has(picture) || texture === undefined) continue;
      if (alpha !== fade.to) animating = true;
      if (alpha <= 0) continue;
      const opacity = alpha * state.opacity;
      const snap = !moving;
      if (GL_DIAGNOSTICS) this.#drawn += 1;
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
        const made = this.#textures.best(shade.canvas, shade.canvas.width);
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
    out.push(...shades, ...pictures);
    return animating;
  }

  hide(): void {
    if (!this.#fades.size) return;
    this.#textures.frame(new Map(), false);
    this.#fades.clear();
    if (GL_DIAGNOSTICS) this.#drawn = 0;
  }

  lost(): void {
    this.#textures.clear();
    if (GL_DIAGNOSTICS) this.#drawn = 0;
  }

  release(): void {
    this.#textures.release();
    this.#fades.clear();
  }
}
