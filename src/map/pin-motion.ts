import type { Coordinate } from "ol/coordinate";
import { easeOut } from "ol/easing";
import { buffer, boundingExtent, intersects, type Extent } from "ol/extent";
import type Feature from "ol/Feature";
import type { FeatureLike } from "ol/Feature";
import Point from "ol/geom/Point";
import { getVectorContext } from "ol/render";
import type RenderEvent from "ol/render/Event";
import type Style from "ol/style/Style";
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
  return geometry instanceof Point ? geometry.getCoordinates() : undefined;
};

// Each pin where it is drawn now, so a zoom step during a glide starts from where the glide is.
export function drawnPins<Pin>(
  clusters: ReadonlyArray<Feature>,
  motion: PinMotion | undefined,
  pinsOf: (cluster: FeatureLike) => ReadonlyArray<Pin>,
  time: number,
): Map<Pin, Drawn> {
  const drawn = new Map<Pin, Drawn>();
  for (const cluster of clusters) {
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
export function planGlides<Pin>(
  before: ReadonlyMap<Pin, Drawn>,
  after: ReadonlyArray<Feature>,
  pinsOf: (cluster: FeatureLike) => ReadonlyArray<Pin>,
  part: (from: Coordinate, pins: Array<Pin>) => Feature,
  planned: number,
): PinMotion | undefined {
  const glides: Array<Glide> = [];
  const hidden = new Set<FeatureLike>();
  for (const cluster of after) {
    const to = pointOf(cluster);
    if (to === undefined) continue;
    const pins = pinsOf(cluster);
    // At close zoom most pins stand alone. Skip building a source map for each of them.
    const [single] = pins;
    if (pins.length === 1 && single !== undefined) {
      const old = before.get(single);
      if (old === undefined) continue;
      const { at: from } = old;
      if (pinsOf(old.cluster).length === 1 && from[0] === to[0] && from[1] === to[1]) continue;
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

// Clusters that move from one spot to another without a zoom, as a spread opens or closes.
export function moveGlides(
  glides: ReadonlyArray<{
    readonly feature: Feature;
    readonly from: Coordinate;
    readonly to: Coordinate;
  }>,
  planned: number,
): PinMotion | undefined {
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

interface GlideSprite {
  readonly glide: Glide;
  readonly path: Extent;
  readonly styles: ReadonlyArray<Style>;
}

// Each glide's path box and z-sorted styles, made at its first frame and kept by its glides array,
// which `startedAt` carries over: a frame then sorts and allocates nothing per pin.
const sprites = new WeakMap<ReadonlyArray<Glide>, ReadonlyArray<GlideSprite>>();
const point = new Point([0, 0]);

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
  const context = getVectorContext(event);
  for (const { glide, path, styles } of spritesOf(motion, styleOf)) {
    if (!intersects(seen, path)) continue;
    const [fromX = 0, fromY = 0] = glide.from;
    const [toX = 0, toY = 0] = glide.to;
    const flat = point.getFlatCoordinates();
    flat[0] = fromX + (toX - fromX) * t;
    flat[1] = fromY + (toY - fromY) * t;
    point.changed();
    for (const style of styles) {
      context.setStyle(style);
      context.drawGeometry(point);
    }
  }
  return t >= 1;
}
