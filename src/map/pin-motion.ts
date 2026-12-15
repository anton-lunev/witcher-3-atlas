import type { Coordinate } from "ol/coordinate";
import { easeOut } from "ol/easing";
import { buffer, boundingExtent, intersects, type Extent } from "ol/extent";
import type Feature from "ol/Feature";
import type { FeatureLike } from "ol/Feature";
import Point from "ol/geom/Point";
import { getVectorContext } from "ol/render";
import type RenderEvent from "ol/render/Event";
import type Style from "ol/style/Style";
import { multiply as multiplyTransform } from "ol/transform";
import { drain, type Gradual, SLICE_ITEMS } from "./gradual.ts";
import { ZOOM_DURATION_MS } from "./motion.ts";

// docs/ui.md section 8.
export const GLIDE_MS = ZOOM_DURATION_MS;

interface Glide {
  readonly feature: Feature;
  readonly from: Coordinate;
  readonly to: Coordinate;
}

// Clusters whose members changed with a zoom step: drawn by `drawGlides`, hidden from the layer.
export interface PinMotion {
  readonly planned: number;
  readonly start: number;
  readonly glides: ReadonlyArray<Glide>;
  readonly hidden: ReadonlySet<FeatureLike>;
}

// Where a pin is drawn now: in which cluster, and where that cluster is.
export interface Drawn {
  readonly cluster: Feature;
  readonly at: Coordinate;
}

const pointOf = (feature: FeatureLike): Coordinate | undefined => {
  const geometry = feature.getGeometry();
  return geometry instanceof Point ? geometry.getFlatCoordinates() : undefined;
};

// Each pin where it is drawn now, so a zoom step during a glide starts from where the glide is.
export const drawnPins = <Pin>(
  clusters: ReadonlyArray<Feature>,
  motion: PinMotion | undefined,
  pinsOf: (cluster: FeatureLike) => ReadonlyArray<Pin>,
  time: number,
): Map<Pin, Drawn> => drain(drawnPinsGradually(clusters, motion, pinsOf, time));

export function* drawnPinsGradually<Pin>(
  clusters: ReadonlyArray<Feature>,
  motion: PinMotion | undefined,
  pinsOf: (cluster: FeatureLike) => ReadonlyArray<Pin>,
  time: number,
): Gradual<Map<Pin, Drawn>> {
  const drawn = new Map<Pin, Drawn>();
  for (let index = 0; index < clusters.length; index++) {
    if (index % SLICE_ITEMS === SLICE_ITEMS - 1) yield;
    const cluster = clusters[index];
    if (cluster === undefined) continue;
    const at = pointOf(cluster);
    if (at === undefined || motion?.hidden.has(cluster) === true) continue;
    for (const pin of pinsOf(cluster)) drawn.set(pin, { cluster, at });
  }
  if (motion === undefined) return drawn;
  const t = progress(motion, time);
  for (const glide of motion.glides) {
    const at = between(glide, t);
    for (const pin of pinsOf(glide.feature)) drawn.set(pin, { cluster: glide.feature, at });
  }
  return drawn;
}

// A cluster that split glides out from the cluster it was part of; clusters that join glide into
// the new cluster, which shows once they arrive. Clusters with the same members do not move.
export const planGlides = <Pin>(
  before: ReadonlyMap<Pin, Drawn>,
  after: ReadonlyArray<Feature>,
  pinsOf: (cluster: FeatureLike) => ReadonlyArray<Pin>,
  part: (from: Coordinate, pins: Array<Pin>) => Feature,
  planned: number,
): PinMotion | undefined => drain(planGlidesGradually(before, after, pinsOf, part, planned));

export function* planGlidesGradually<Pin>(
  before: ReadonlyMap<Pin, Drawn>,
  after: ReadonlyArray<Feature>,
  pinsOf: (cluster: FeatureLike) => ReadonlyArray<Pin>,
  part: (from: Coordinate, pins: Array<Pin>) => Feature,
  planned: number,
): Gradual<PinMotion | undefined> {
  const glides: Array<Glide> = [];
  const hidden = new Set<FeatureLike>();
  for (let index = 0; index < after.length; index++) {
    if (index % SLICE_ITEMS === SLICE_ITEMS - 1) yield;
    const cluster = after[index];
    if (cluster === undefined) continue;
    const to = pointOf(cluster);
    if (to === undefined) continue;
    const pins = pinsOf(cluster);
    // At close zoom most pins stand alone. Skip building a source map for each of them.
    const [single] = pins;
    if (pins.length === 1 && single !== undefined) {
      const old = before.get(single);
      if (old === undefined) continue;
      const { at: from } = old;
      if (
        from[0] === to[0] &&
        from[1] === to[1] &&
        (old.cluster === cluster || pinsOf(old.cluster).length === 1)
      )
        continue;
      glides.push({ feature: cluster, from, to });
      hidden.add(cluster);
      continue;
    }
    const sources = new Map<Feature, { readonly from: Coordinate; readonly pins: Array<Pin> }>();
    for (const pin of pins) {
      const old = before.get(pin);
      if (old === undefined) continue;
      const group = sources.get(old.cluster);
      if (group === undefined) sources.set(old.cluster, { from: old.at, pins: [pin] });
      else group.pins.push(pin);
    }
    const [only] = sources;
    if (sources.size === 1 && only !== undefined) {
      const [old, { from, pins: group }] = only;
      const [fromX, fromY] = from;
      const [toX, toY] = to;
      if (pinsOf(old).length === group.length && fromX === toX && fromY === toY) continue;
      glides.push({ feature: cluster, from, to });
      hidden.add(cluster);
      continue;
    }
    for (const [old, { from, pins: group }] of sources) {
      const ghost = pinsOf(old).length === group.length ? old : part(from, group);
      glides.push({ feature: ghost, from, to });
    }
    if (sources.size > 1) hidden.add(cluster);
  }
  return glides.length === 0 ? undefined : { planned, start: UNSTARTED, glides, hidden };
}

const UNSTARTED = Number.POSITIVE_INFINITY;

// A plan made ahead, set to start with the first frame after `planned`.
export const restarted = (motion: PinMotion, planned: number): PinMotion => ({
  ...motion,
  planned,
  start: UNSTARTED,
});

// How far a glide is at `time`, eased, from 0 to 1.
export const glideProgress = (motion: PinMotion, time: number): number => progress(motion, time);

// Clusters that move from one spot to another without a zoom, as a spread opens or closes.
export function moveGlides(glides: ReadonlyArray<Glide>, planned: number): PinMotion | undefined {
  if (glides.length === 0) return undefined;
  return {
    planned,
    start: UNSTARTED,
    glides,
    hidden: new Set(glides.map(({ feature }) => feature)),
  };
}

// The clock starts with the first frame begun after the clusters were made: the task that made
// them, names and React included, can outlast a glide on real data (docs/ui.md section 8).
export const startedAt = (motion: PinMotion, frameTime: number): PinMotion =>
  motion.start === UNSTARTED && frameTime > motion.planned
    ? { ...motion, start: frameTime }
    : motion;

const progress = (motion: PinMotion, time: number): number =>
  easeOut(Math.min(1, Math.max(0, (time - motion.start) / GLIDE_MS)));

const between = (glide: Glide, t: number): Coordinate => {
  const [fromX = 0, fromY = 0] = glide.from;
  const [toX = 0, toY = 0] = glide.to;
  return [fromX + (toX - fromX) * t, fromY + (toY - fromY) * t];
};

export function glidesAt(
  motion: PinMotion,
  time: number,
): Array<{ readonly feature: FeatureLike; readonly at: Coordinate }> {
  const t = progress(motion, time);
  return motion.glides.map((glide) => ({ feature: glide.feature, at: between(glide, t) }));
}

const zOf = (style: Style): number => style.getZIndex() ?? 0;

interface DirectBlit {
  readonly img: CanvasImageSource;
  readonly ox: number;
  readonly oy: number;
  readonly w: number;
  readonly h: number;
  readonly ax: number;
  readonly ay: number;
  readonly dw: number;
  readonly dh: number;
  readonly opacity: number;
}

interface GlideSprite {
  readonly glide: Glide;
  readonly path: Extent;
  readonly styles: ReadonlyArray<Style>;
  // Pre-extracted blits for simple upright point icons, keyed by canvas pixel ratio.
  blitsRatio: number;
  blits: ReadonlyArray<DirectBlit> | null;
}

// Each glide's path box and z-sorted styles, made at its first frame and kept by its glides array,
// which `startedAt` carries over: a frame then sorts and allocates nothing per pin.
const sprites = new WeakMap<ReadonlyArray<Glide>, ReadonlyArray<GlideSprite>>();
const point = new Point([0, 0]);

const extractBlits = (
  styles: ReadonlyArray<Style>,
  pixelRatio: number,
): ReadonlyArray<DirectBlit> | null => {
  const blits: Array<DirectBlit> = [];
  for (let i = 0; i < styles.length; i++) {
    const style = styles[i];
    if (style === undefined) continue;
    if (style.getFill() !== null || style.getStroke() !== null || style.getText() !== null) {
      return null;
    }
    const imageStyle = style.getImage();
    if (imageStyle === null) continue;
    if (imageStyle.getRotation() !== 0) return null;
    const img = imageStyle.getImage(pixelRatio);
    const size = imageStyle.getSize();
    const anchor = imageStyle.getAnchor();
    const origin = imageStyle.getOrigin();
    if (!img || !size || !anchor || !origin) return null;
    const [scaleX = 1, scaleY = 1] = imageStyle.getScaleArray();
    if (scaleX < 0 || scaleY < 0) return null;
    const imgRatio = imageStyle.getPixelRatio(pixelRatio);
    const sx = (scaleX * pixelRatio) / imgRatio;
    const sy = (scaleY * pixelRatio) / imgRatio;
    // As OpenLayers' immediate renderer draws an image style, origin unscaled included.
    const w = (size[0] ?? 0) * imgRatio;
    const h = (size[1] ?? 0) * imgRatio;
    if (w <= 0 || h <= 0) return null;
    blits.push({
      img,
      ox: origin[0] ?? 0,
      oy: origin[1] ?? 0,
      w,
      h,
      ax: (anchor[0] ?? 0) * imgRatio * sx,
      ay: (anchor[1] ?? 0) * imgRatio * sy,
      dw: w * sx,
      dh: h * sy,
      opacity: imageStyle.getOpacity(),
    });
  }
  return blits;
};

const spritesOf = (
  motion: PinMotion,
  styleOf: (feature: FeatureLike) => Style | Array<Style> | undefined,
): ReadonlyArray<GlideSprite> => {
  const made = sprites.get(motion.glides);
  if (made !== undefined) return made;
  const next = motion.glides.flatMap((glide) => {
    const styles = styleOf(glide.feature);
    if (styles === undefined) return [];
    return [
      {
        glide,
        path: boundingExtent([glide.from, glide.to]),
        styles: (Array.isArray(styles) ? styles : [styles]).toSorted(
          (one, other) => zOf(one) - zOf(other),
        ),
        blitsRatio: 0,
        blits: null,
      },
    ];
  });
  sprites.set(motion.glides, next);
  return next;
};

// Immediate drawing over the layer's frame: the layer's own replay, and the place names built from
// it, stay as they are until the glide ends. True once the last frame of the glide is drawn.
export function drawGlides(
  event: RenderEvent,
  motion: PinMotion,
  styleOf: (feature: FeatureLike) => Style | Array<Style> | undefined,
  reach: number,
): boolean {
  const { frameState } = event;
  if (frameState === undefined) return true;
  const t = progress(motion, frameState.time);
  const seen = buffer(frameState.extent ?? [0, 0, 0, 0], reach * frameState.viewState.resolution);
  const inv = event.inversePixelTransform;
  const ctx =
    event.context instanceof CanvasRenderingContext2D &&
    inv !== undefined &&
    frameState.viewState.rotation === 0
      ? event.context
      : undefined;
  const canvasRatio = inv !== undefined ? Math.hypot(inv[0] ?? 1, inv[1] ?? 0) : 1;
  const transform =
    ctx !== undefined && inv !== undefined
      ? multiplyTransform(inv.slice(), frameState.coordinateToPixelTransform)
      : undefined;
  const a = transform?.[0] ?? 1;
  const b = transform?.[1] ?? 0;
  const c = transform?.[2] ?? 0;
  const d = transform?.[3] ?? 1;
  const tx = transform?.[4] ?? 0;
  const ty = transform?.[5] ?? 0;
  const baseAlpha = ctx?.globalAlpha ?? 1;
  let currentOpacity = 1;
  let vectorContext: ReturnType<typeof getVectorContext> | undefined;
  const list = spritesOf(motion, styleOf);
  for (let i = 0; i < list.length; i++) {
    const sprite = list[i];
    if (sprite === undefined || !intersects(seen, sprite.path)) continue;
    const { glide, styles } = sprite;
    const [fromX = 0, fromY = 0] = glide.from;
    const [toX = 0, toY = 0] = glide.to;
    const wx = fromX + (toX - fromX) * t;
    const wy = fromY + (toY - fromY) * t;
    if (ctx !== undefined) {
      if (sprite.blitsRatio !== canvasRatio) {
        sprite.blits = extractBlits(styles, canvasRatio);
        sprite.blitsRatio = canvasRatio;
      }
      if (sprite.blits !== null) {
        const px = a * wx + c * wy + tx;
        const py = b * wx + d * wy + ty;
        for (let j = 0; j < sprite.blits.length; j++) {
          const blit = sprite.blits[j];
          if (blit === undefined) continue;
          if (blit.opacity !== currentOpacity) {
            ctx.globalAlpha = baseAlpha * blit.opacity;
            currentOpacity = blit.opacity;
          }
          ctx.drawImage(
            blit.img,
            blit.ox,
            blit.oy,
            blit.w,
            blit.h,
            px - blit.ax,
            py - blit.ay,
            blit.dw,
            blit.dh,
          );
        }
        continue;
      }
      if (currentOpacity !== 1) {
        ctx.globalAlpha = baseAlpha;
        currentOpacity = 1;
      }
    }
    vectorContext ??= getVectorContext(event);
    const flat = point.getFlatCoordinates();
    flat[0] = wx;
    flat[1] = wy;
    point.changed();
    for (const style of styles) {
      vectorContext.setStyle(style);
      vectorContext.drawGeometry(point);
    }
  }
  if (ctx !== undefined && currentOpacity !== 1) ctx.globalAlpha = baseAlpha;
  return t >= 1;
}
