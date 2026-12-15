import i18next from "i18next";
import { asArray } from "ol/color";
import { buffer as bufferExtent, containsExtent, type Extent } from "ol/extent";
import type { FeatureLike } from "ol/Feature";
import Circle from "ol/geom/Circle";
import Point from "ol/geom/Point";
import Layer, { inView, type State } from "ol/layer/Layer";
import type VectorLayer from "ol/layer/Vector";
import type OlMap from "ol/Map";
import type { FrameState } from "ol/Map";
import type VectorSource from "ol/source/Vector";
import { snap } from "ol/geom/flat/simplify";
import { getUid } from "ol/util";
import { easeOut } from "ol/easing";
import ViewHint from "ol/ViewHint";
import {
  markLookRevision,
  markParts,
  nudgeStep,
  nudgeStepResolution,
} from "../../quests/objective-layer.ts";
import { pinGroupRevision } from "../features.ts";
import { drain, type Gradual } from "../gradual.ts";
import { OBJECTIVE_LAYER_Z, OBJECTIVE_OVERLAY } from "../layer-order.ts";
import { GLIDE_MS } from "../pin-motion.ts";
import { prefersReducedMotion } from "../motion.ts";
import { GL_DRAWS_QUESTS } from "../zoom-frozen-layer.ts";
import { Atlas } from "./atlas.ts";
import {
  type Draw,
  type GpuBuffer,
  GLIDE_STRIDE,
  type GpuMask,
  MASK_HIDDEN,
  MASK_WIDTH,
  RING_FLOATS,
  STATIC_STRIDE,
  type ViewUniforms,
} from "./backend.ts";
import { whenIdle } from "./idle.ts";
import { readSprites, type SpriteAt, SpriteWriter, type Template } from "./instances.ts";
import { Templates } from "./templates.ts";
import { WebGl2Backend } from "./webgl2.ts";

// docs/ui.md 7.2, Quest marks on the GL layer: a part of a mark that a zoom limit, a level or the
// marks themselves bring or take fades over this long.
export const QUEST_FADE_MS = 150;
// docs/performance.md, GL quest marks: the quest art fits one page of this side at any ratio.
const QUEST_PAGE = 1024;
// Nudge steps built ahead on each side of the view's, a quarter octave each: an octave either way.
const AHEAD_STEPS = 4;
// Builds kept: the steps ahead, the view's and one more resting resolution.
const KEPT_BUILDS = 2 * AHEAD_STEPS + 2;
// A build holds the marks within COVER views of its centre either way, so a pan rarely needs
// another; one made in a frame of a zoom or a landing holds the view, its buffer and FRAME_MARGIN
// views more, as the nudge is costly.
const COVER = 1.5;
const FRAME_MARGIN = 0.25;
// Marks styled between two yields of the work ahead.
const MARK_SLICE = 32;
// The objective layer's render buffer, OpenLayers' default, in CSS px.
const RENDER_BUFFER = 100;

type Objectives = VectorLayer<VectorSource>;

// Sprites and circles with the identity of the part each draws. Every sprite is its own owner.
interface Parts {
  readonly bytes: Uint8Array;
  readonly ids: ReadonlyArray<string>;
  readonly rings: Float32Array;
  readonly ringIds: ReadonlyArray<string>;
}

// The marks at one resolution, in OpenLayers' drawing order: the circles, then the images by style
// z-index, each mark's in turn.
interface Build extends Parts {
  readonly key: string;
  // A build made again for a pan's reach keeps its key; the drawn state is cached by this.
  readonly serial: number;
  readonly resolution: number;
  readonly cover: Extent;
  // Whether each sprite fades when it comes or goes; a glow follows the pointer at once.
  readonly fades: ReadonlyArray<boolean>;
  buffer: GpuBuffer | undefined;
  probe: ReadonlyArray<SpriteAt> | undefined;
}

interface Group {
  readonly direction: "in" | "out";
  alpha: number;
  last: number | undefined;
  readonly parts: Parts;
  readonly sprites: GpuBuffer;
  readonly circles: GpuBuffer | undefined;
  readonly probe: ReadonlyArray<SpriteAt> | undefined;
}

// Parts the new build draws elsewhere than the last did: a start moved aside or back at another
// nudge step. They glide from where they were drawn, as the pins glide, instead of jumping.
interface Glide {
  readonly ids: ReadonlySet<string>;
  readonly from: ReadonlyMap<string, readonly [number, number]>;
  readonly to: ReadonlyMap<string, readonly [number, number]>;
  readonly buffer: GpuBuffer;
  readonly probe: ReadonlyArray<SpriteAt> | undefined;
  readonly probeIds: ReadonlyArray<string>;
  start: number | undefined;
  t: number;
}

interface RestView {
  readonly centre: readonly [number, number];
  readonly size: readonly [number, number];
}

interface Entry {
  readonly layer: Objectives;
  readonly builds: Map<string, Build>;
  drawn: Build | undefined;
  groups: Array<Group>;
  glide: Glide | undefined;
  // The drawn build's circles less those fading in, and the mask that hides its sprites fading in.
  steady: { readonly of: string; readonly buffer: GpuBuffer | undefined } | undefined;
  mask: GpuMask;
  masked: string | undefined;
  // The view it rested at last: a zoom keeps the resting spots within its nudge step.
  rest: number | undefined;
  restView: RestView | undefined;
  ahead: { readonly signature: string; cancel: () => void } | undefined;
}

export interface QuestStats {
  readonly bytes: number;
  readonly pages: number;
  // Builds made within a frame, and in idle time ahead, since the layer started.
  readonly live: number;
  readonly ahead: number;
  readonly kept: number;
  readonly fading: number;
}

const isObjectives = (state: State): boolean => state.layer.get("overlay") === OBJECTIVE_OVERLAY;

// A mark's identity across builds and new features: the marker, not its feature or drawn spot.
function markId(feature: FeatureLike): string {
  const geometry = feature.getGeometry();
  const at =
    geometry instanceof Circle
      ? [...geometry.getCenter(), geometry.getRadius()]
      : geometry instanceof Point
        ? geometry.getCoordinates()
        : [];
  return [
    feature.get("quest"),
    feature.get("source"),
    feature.get("kind"),
    feature.get("floorId"),
    ...at,
  ].join("|");
}

function premultiplied(colour: unknown): [number, number, number, number] {
  const [r = 0, g = 0, b = 0, a = 1] =
    typeof colour === "string" || Array.isArray(colour) ? asArray(colour as string) : [0, 0, 0, 1];
  return [(r / 255) * a, (g / 255) * a, (b / 255) * a, a];
}

// The parts whose identity `keep` picks, in their order.
function select(parts: Parts, keep: (id: string) => boolean): Parts {
  const bytes = new Uint8Array(parts.bytes.byteLength);
  const ids: Array<string> = [];
  parts.ids.forEach((id, owner) => {
    if (!keep(id)) return;
    bytes.set(
      parts.bytes.subarray(owner * STATIC_STRIDE, (owner + 1) * STATIC_STRIDE),
      ids.length * STATIC_STRIDE,
    );
    ids.push(id);
  });
  const rings = new Float32Array(parts.rings.length);
  const ringIds: Array<string> = [];
  parts.ringIds.forEach((id, ring) => {
    if (!keep(id)) return;
    rings.set(
      parts.rings.subarray(ring * RING_FLOATS, (ring + 1) * RING_FLOATS),
      ringIds.length * RING_FLOATS,
    );
    ringIds.push(id);
  });
  return {
    bytes: bytes.subarray(0, ids.length * STATIC_STRIDE),
    ids,
    rings: rings.subarray(0, ringIds.length * RING_FLOATS),
    ringIds,
  };
}

function joined(all: ReadonlyArray<Parts>): Parts {
  const bytes = new Uint8Array(all.reduce((sum, parts) => sum + parts.bytes.byteLength, 0));
  const rings = new Float32Array(all.reduce((sum, parts) => sum + parts.rings.length, 0));
  let byte = 0;
  let float = 0;
  for (const parts of all) {
    bytes.set(parts.bytes, byte);
    rings.set(parts.rings, float);
    byte += parts.bytes.byteLength;
    float += parts.rings.length;
  }
  return {
    bytes,
    ids: all.flatMap((parts) => parts.ids),
    rings,
    ringIds: all.flatMap((parts) => parts.ringIds),
  };
}

// Each sprite's spot on the map by its part, the first where a part draws twice.
function spotsOf(parts: Parts): Map<string, readonly [number, number]> {
  const f32 = new Float32Array(
    parts.bytes.buffer,
    parts.bytes.byteOffset,
    parts.bytes.byteLength / 4,
  );
  const spots = new Map<string, readonly [number, number]>();
  parts.ids.forEach((id, owner) => {
    const f = (owner * STATIC_STRIDE) / 4;
    if (!spots.has(id)) spots.set(id, [f32[f] ?? 0, f32[f + 1] ?? 0]);
  });
  return spots;
}

const between = (
  from: readonly [number, number],
  to: readonly [number, number],
  t: number,
): readonly [number, number] => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];

const ringBytes = (rings: Float32Array): Uint8Array =>
  new Uint8Array(rings.buffer, rings.byteOffset, rings.byteLength);

const fadingIn = (groups: ReadonlyArray<Group>): ReadonlySet<string> =>
  new Set(
    groups
      .filter((group) => group.direction === "in")
      .flatMap((group) => [...group.parts.ids, ...group.parts.ringIds]),
  );

// The quest marks on a WebGL2 canvas of their own at the marks' z-index: over the player marker,
// which OpenLayers still draws, and under the hovered or selected name (docs/ui.md 7.2). The
// objective layer keeps its source, styles, nudges and hit tests; this layer draws its styles.
export class GlQuestLayer extends Layer {
  readonly #backend: WebGl2Backend;
  readonly #atlas: Atlas;
  readonly #templates: Templates;
  readonly #entries = new Map<Objectives, Entry>();
  // Kept only for the perf harness's pop-in counter.
  readonly #probe = Reflect.has(window, "__atlasPopIn");
  #failed = false;
  #repacked = false;
  #bytes = 0;
  #live = 0;
  #made = 0;
  #ahead = 0;

  constructor() {
    super({ zIndex: OBJECTIVE_LAYER_Z, properties: { overlay: "gl-quests" } });
    this.#backend = new WebGl2Backend(
      () => this.#lost(),
      () => this.#restored(),
      QUEST_PAGE,
    );
    this.#atlas = new Atlas(this.#backend);
    this.#templates = new Templates(this.#atlas, this.#backend, () => this.changed());
  }

  stats(): QuestStats {
    const entries = [...this.#entries.values()];
    return {
      bytes: this.#bytes,
      pages: this.#atlas.pages,
      live: this.#live,
      ahead: this.#ahead,
      kept: entries.reduce((sum, entry) => sum + entry.builds.size, 0),
      fading: entries.reduce((sum, entry) => sum + entry.groups.length, 0),
    };
  }

  // The parts drawn now and not going, by identity: the mark's then the part's role; for tests.
  shown(): ReadonlyArray<string> {
    if (import.meta.env.PROD) return [];
    return [...this.#entries.values()].flatMap((entry) => [
      ...(entry.drawn?.ids ?? []),
      ...(entry.drawn?.ringIds ?? []),
    ]);
  }

  // Each fade running, its direction, alpha and parts; for tests.
  fades(): ReadonlyArray<{ direction: "in" | "out"; alpha: number; ids: ReadonlyArray<string> }> {
    if (import.meta.env.PROD) return [];
    return [...this.#entries.values()].flatMap((entry) =>
      entry.groups.map(({ direction, alpha, parts }) => ({
        direction,
        alpha,
        ids: [...parts.ids, ...parts.ringIds],
      })),
    );
  }

  // The parts gliding to a new spot and how far along; for tests.
  glides(): ReadonlyArray<{ t: number; ids: ReadonlyArray<string> }> {
    if (import.meta.env.PROD) return [];
    return [...this.#entries.values()].flatMap(({ glide }) =>
      glide === undefined ? [] : [{ t: glide.t, ids: [...glide.ids] }],
    );
  }

  // Runs the work ahead to its end now; for tests.
  flushAhead(): void {
    if (import.meta.env.PROD) return;
    const map = this.getMapInternal();
    if (map === null) return;
    for (const entry of this.#entries.values()) {
      if (entry.ahead === undefined) continue;
      entry.ahead.cancel();
      drain(this.#jobs(entry, map));
    }
  }

  #lost(): void {
    for (const entry of this.#entries.values()) this.#cancelAhead(entry);
    this.#entries.clear();
    this.#bytes = 0;
    const map = this.getMapInternal();
    map?.set(GL_DRAWS_QUESTS, false);
    map?.render();
  }

  #restored(): void {
    this.#atlas.reset();
    this.getMapInternal()?.set(GL_DRAWS_QUESTS, true);
    this.changed();
  }

  #fallback(): null {
    this.#failed = true;
    this.#release();
    this.#lost();
    return null;
  }

  #upload(kind: "static" | "glide" | "ring", bytes: Uint8Array, count: number): GpuBuffer {
    const buffer = this.#backend.createBuffer(kind, bytes, count);
    this.#bytes += buffer.bytes;
    return buffer;
  }

  #free(buffer: GpuBuffer | undefined): void {
    if (buffer === undefined) return;
    this.#bytes -= buffer.bytes;
    this.#backend.deleteBuffer(buffer);
  }

  #freeBuild(build: Build): void {
    this.#free(build.buffer);
    build.buffer = undefined;
  }

  #freeGroup(group: Group): void {
    this.#free(group.sprites);
    this.#free(group.circles);
  }

  #forget(entry: Entry): void {
    this.#cancelAhead(entry);
    for (const build of entry.builds.values()) this.#freeBuild(build);
    entry.builds.clear();
    for (const group of entry.groups) this.#freeGroup(group);
    entry.groups = [];
    this.#free(entry.glide?.buffer);
    entry.glide = undefined;
    this.#free(entry.steady?.buffer);
    entry.steady = undefined;
    entry.drawn = undefined;
    entry.masked = undefined;
    this.#backend.deleteMask(entry.mask);
  }

  #cancelAhead(entry: Entry): void {
    entry.ahead?.cancel();
    entry.ahead = undefined;
  }

  // Everything a build depends on but its resolution and extent.
  // The pins' groups come last, after `§`: a moving view keeps a build made before they regrouped.
  #base(entry: Entry, map: OlMap): string {
    const view = map.getView();
    const look = [
      markLookRevision(entry.layer),
      i18next.language,
      this.#templates.key(),
      this.#templates.loads,
      view.getRotation(),
      view.getMinResolution(),
      view.getMaxResolution(),
    ].join(";");
    return `${look}§${pinGroupRevision(map.getAllLayers())}`;
  }

  // A view resting on a nudge step's own resolution, as a wheel or a button lands, shares its build.
  #at(entry: Entry, resolution: number): { readonly key: string; readonly resolution: number } {
    const step = nudgeStep(entry.layer, resolution);
    const centre = nudgeStepResolution(entry.layer, step);
    return Math.abs(Math.log2(resolution / centre)) < 1e-9
      ? { key: `s${step}`, resolution: centre }
      : { key: `r${resolution}`, resolution };
  }

  // The marks within COVER views of the centre either way, at `resolution`.
  #cover(view: RestView, resolution: number): Extent {
    const [x, y] = view.centre;
    const reach = Math.max(...view.size) * COVER * resolution;
    return [x - reach, y - reach, x + reach, y + reach];
  }

  override render(frameState: FrameState | null): HTMLElement | null {
    const map = this.getMapInternal();
    if (frameState === null || map === null || this.#failed) return null;
    if (this.#backend.isLost()) {
      map.set(GL_DRAWS_QUESTS, false);
      return null;
    }
    this.#templates.pixelRatio = frameState.pixelRatio;
    const { viewState, viewHints } = frameState;
    const moving =
      (viewHints[ViewHint.ANIMATING] ?? 0) > 0 || (viewHints[ViewHint.INTERACTING] ?? 0) > 0;
    const states = frameState.layerStatesArray.filter(isObjectives);
    for (const [layer, entry] of this.#entries)
      if (!states.some((state) => state.layer === layer)) {
        this.#forget(entry);
        this.#entries.delete(layer);
      }
    const draws: Array<Draw> = [];
    let fading = false;
    for (let attempt = 0; ; attempt++) {
      for (const state of states) {
        const entry = this.#entry(state.layer as Objectives);
        if (!state.visible || !inView(state, viewState)) continue;
        fading = this.#frame(entry, map, state, frameState, moving, draws) || fading;
      }
      if (!this.#atlas.full) break;
      // Every page is full: place every sprite again once, then hand the marks to the canvas.
      if (attempt > 0 || this.#repacked) return this.#fallback();
      this.#repacked = true;
      this.#startOver();
      draws.length = 0;
      fading = false;
    }
    if (fading) frameState.animate = true;
    const view: ViewUniforms = {
      centre: [viewState.center[0] ?? 0, viewState.center[1] ?? 0],
      resolution: viewState.resolution,
      rotation: viewState.rotation,
      width: Math.round((frameState.size[0] ?? 0) * frameState.pixelRatio),
      height: Math.round((frameState.size[1] ?? 0) * frameState.pixelRatio),
      pixelRatio: frameState.pixelRatio,
    };
    try {
      this.#backend.draw(view, draws);
    } catch {
      return this.#fallback();
    }
    if (this.#probe) this.#probeFrame(view, draws);
    if (!moving && !fading)
      for (const entry of this.#entries.values()) this.#aheadAtRest(entry, map);
    return this.#backend.canvas;
  }

  #entry(layer: Objectives): Entry {
    let entry = this.#entries.get(layer);
    if (entry === undefined) {
      entry = {
        layer,
        builds: new Map(),
        drawn: undefined,
        groups: [],
        glide: undefined,
        steady: undefined,
        mask: this.#backend.createMask(),
        masked: undefined,
        rest: undefined,
        restView: undefined,
        ahead: undefined,
      };
      this.#entries.set(layer, entry);
    }
    return entry;
  }

  #startOver(): void {
    for (const entry of this.#entries.values()) this.#forget(entry);
    this.#entries.clear();
    this.#backend.clearPages();
    this.#atlas.reset();
  }

  // One objective layer's draws in this frame; true while a fade runs.
  #frame(
    entry: Entry,
    map: OlMap,
    state: State,
    frameState: FrameState,
    moving: boolean,
    draws: Array<Draw>,
  ): boolean {
    const { layer } = entry;
    const { resolution, center } = frameState.viewState;
    const here: RestView = {
      centre: [center[0] ?? 0, center[1] ?? 0],
      size: [frameState.size[0] ?? 0, frameState.size[1] ?? 0],
    };
    if (!moving) {
      entry.rest = resolution;
      entry.restView = here;
    }
    const base = this.#base(entry, map);
    // docs/ui.md 7.2: as OpenLayers keeps its replay through a zoom step while the pins regroup, a
    // moving view keeps the builds made for other groups; a resting one makes them again.
    const look = `${base.slice(0, base.indexOf("§"))}§`;
    for (const [key, build] of entry.builds)
      if (!key.startsWith(moving ? look : `${base}#`)) {
        this.#freeBuild(build);
        entry.builds.delete(key);
      }
    // docs/ui.md 7.2: in the step the view rested in a zoom keeps the resting spots; in another the
    // starts are moved aside at that step's resolution.
    const step = nudgeStep(layer, resolution);
    const rest = entry.rest;
    const at = !moving
      ? this.#at(entry, resolution)
      : rest !== undefined && nudgeStep(layer, rest) === step
        ? this.#at(entry, rest)
        : { key: `s${step}`, resolution: nudgeStepResolution(layer, step) };
    const needed = bufferExtent(frameState.extent ?? [0, 0, 0, 0], RENDER_BUFFER * resolution);
    const key = `${base}#${at.key}`;
    let build =
      entry.builds.get(key) ??
      (moving && entry.drawn?.key.endsWith(`#${at.key}`) === true
        ? entry.drawn
        : moving
          ? [...entry.builds.values()].findLast((each) => each.key.endsWith(`#${at.key}`))
          : undefined);
    if (build === undefined || !containsExtent(build.cover, needed)) {
      if (build !== undefined && build !== entry.drawn) {
        this.#freeBuild(build);
        entry.builds.delete(build.key);
      }
      // A pan keeps going the way it went; a zoom or a landing needs the view alone.
      const cover =
        moving && resolution === rest
          ? this.#cover(here, at.resolution)
          : bufferExtent(needed, FRAME_MARGIN * Math.max(...here.size) * resolution);
      build = drain(this.#make(layer, at.resolution, key, cover));
      entry.builds.set(key, build);
      this.#live += 1;
      this.#trim(entry, at.resolution);
    }
    if (entry.drawn !== build) {
      const before = entry.drawn;
      this.#show(entry, build);
      if (
        before !== undefined &&
        before.buffer !== undefined &&
        entry.builds.get(before.key) !== before
      )
        this.#freeBuild(before);
    }
    return this.#draws(entry, build, state, frameState, moving, draws);
  }

  // Frees the builds farthest in zoom from `resolution` past KEPT_BUILDS, never the drawn one.
  #trim(entry: Entry, resolution: number): void {
    const far = [...entry.builds.entries()]
      .filter(([, build]) => build !== entry.drawn)
      .toSorted(
        ([, one], [, other]) =>
          Math.abs(Math.log2(other.resolution / resolution)) -
          Math.abs(Math.log2(one.resolution / resolution)),
      );
    for (const [key, build] of far) {
      if (entry.builds.size <= KEPT_BUILDS) return;
      this.#freeBuild(build);
      entry.builds.delete(key);
    }
  }

  // The marks' parts at `resolution`, as the objective layer's style function draws them.
  *#make(layer: Objectives, resolution: number, key: string, cover: Extent): Gradual<Build> {
    const features = (layer.getSource()?.getFeaturesInExtent(cover) ?? []).toSorted(
      (one, other) => Number(getUid(one)) - Number(getUid(other)),
    );
    const pr = this.#templates.pixelRatio;
    const tolerance = (0.5 * resolution) / pr;
    const buckets = new Map<
      number,
      Array<{ x: number; y: number; t: Template; id: string; fades: boolean }>
    >();
    const rings: Array<number> = [];
    const ringIds: Array<string> = [];
    for (let index = 0; index < features.length; index++) {
      if (index % MARK_SLICE === MARK_SLICE - 1) yield;
      const feature = features[index];
      if (feature === undefined) continue;
      const parts = markParts(layer, feature, resolution);
      if (parts === undefined) continue;
      const mark = markId(feature);
      for (const { role, style } of parts) {
        const id = `${mark}|${role}`;
        const geometry = style.getGeometryFunction()(feature);
        const image = style.getImage();
        if (image !== null && geometry instanceof Point) {
          const t = this.#templates.of(image);
          if (t === undefined) continue;
          const z = style.getZIndex() ?? 0;
          let bucket = buckets.get(z);
          if (bucket === undefined) {
            bucket = [];
            buckets.set(z, bucket);
          }
          const [x = 0, y = 0] = geometry.getFlatCoordinates();
          bucket.push({ x, y, t, id, fades: role !== "glow" });
        } else if (geometry instanceof Circle) {
          // OpenLayers 10.11.0 snaps a circle's centre and rim point to a grid of half a device pixel.
          const [cx = 0, cy = 0] = geometry.getCenter();
          const x = snap(cx, tolerance);
          const y = snap(cy, tolerance);
          const radius = Math.abs(snap(cx + geometry.getRadius(), tolerance) - x);
          const fill = style.getFill();
          const stroke = style.getStroke();
          // OpenLayers fills a circle, then strokes it; its line dash scales with the ratio.
          if (fill !== null) {
            rings.push(x, y, radius, 0, 0, 0, ...premultiplied(fill.getColor()));
            ringIds.push(id);
          }
          if (stroke !== null) {
            const [dash = 0, gap = 0] = stroke.getLineDash() ?? [];
            const half = ((stroke.getWidth() ?? 1) * pr) / 2;
            rings.push(
              x,
              y,
              radius,
              half,
              dash * pr,
              gap * pr,
              ...premultiplied(stroke.getColor()),
            );
            ringIds.push(id);
          }
        }
      }
    }
    const writer = new SpriteWriter(false, 64);
    const ids: Array<string> = [];
    const fades: Array<boolean> = [];
    for (const z of [...buckets.keys()].toSorted((one, other) => one - other))
      for (const sprite of buckets.get(z) ?? []) {
        writer.push(sprite.x, sprite.y, sprite.t, ids.length);
        ids.push(sprite.id);
        fades.push(sprite.fades);
      }
    this.#made += 1;
    return {
      key,
      serial: this.#made,
      resolution,
      cover,
      bytes: writer.bytes().slice(),
      ids,
      fades,
      rings: Float32Array.from(rings),
      ringIds,
      buffer: undefined,
      probe: undefined,
    };
  }

  // Draws `next` from now on. A part it adds fades in and a part it drops fades out, each from where
  // a running fade had it; nothing fades the first time, nor under reduced motion.
  #show(entry: Entry, next: Build): void {
    const before = entry.drawn;
    entry.drawn = next;
    const old = entry.groups;
    entry.groups = [];
    if (before !== undefined && !prefersReducedMotion()) {
      const alphaOf = new Map<string, number>();
      for (const group of old)
        for (const id of [...group.parts.ids, ...group.parts.ringIds]) alphaOf.set(id, group.alpha);
      const wasFadingIn = fadingIn(old);
      const had = new Set([...before.ids, ...before.ringIds]);
      const has = new Set([...next.ids, ...next.ringIds]);
      const fades = (build: Build) => {
        const steady = new Set(build.ids.filter((_, owner) => build.fades[owner] !== true));
        return (id: string) => !steady.has(id);
      };
      const nextFades = fades(next);
      const beforeFades = fades(before);
      const coming = (id: string) => nextFades(id) && (!had.has(id) || wasFadingIn.has(id));
      const going = (id: string) => !has.has(id);
      const byAlpha = <T>(ids: Iterable<string>, start: number, into: Map<number, Set<T>>) => {
        for (const id of ids) {
          const alpha = alphaOf.get(id) ?? start;
          let set = into.get(alpha);
          if (set === undefined) {
            set = new Set();
            into.set(alpha, set);
          }
          set.add(id as T);
        }
      };
      const comingIn = new Map<number, Set<string>>();
      byAlpha([...has].filter(coming), 0, comingIn);
      for (const [alpha, ids] of comingIn)
        entry.groups.push(
          this.#group(
            "in",
            alpha,
            select(next, (id) => ids.has(id)),
          ),
        );
      // What goes: the parts the drawn build had and the next lacks, and parts already going.
      const goingOut = new Map<number, Array<Parts>>();
      const leave = (alpha: number, parts: Parts) => {
        if (alpha <= 0 || (parts.ids.length === 0 && parts.ringIds.length === 0)) return;
        goingOut.set(alpha, [...(goingOut.get(alpha) ?? []), parts]);
      };
      const fromBefore = new Map<number, Set<string>>();
      byAlpha(
        [...had].filter((id) => going(id) && beforeFades(id)),
        1,
        fromBefore,
      );
      for (const [alpha, ids] of fromBefore)
        leave(
          alpha,
          select(before, (id) => ids.has(id)),
        );
      for (const group of old)
        if (group.direction === "out") leave(group.alpha, select(group.parts, going));
      for (const [alpha, all] of goingOut)
        entry.groups.push(this.#group("out", alpha, joined(all)));
    }
    const glide = entry.glide;
    entry.glide = undefined;
    if (before !== undefined && !prefersReducedMotion())
      entry.glide = this.#glide(before, next, glide, fadingIn(entry.groups));
    if (glide !== undefined) this.#free(glide.buffer);
    for (const group of old) this.#freeGroup(group);
    this.#steady(entry);
  }

  // The parts `next` draws away from where they are drawn now glide there; none past a start that
  // fades in, which comes at its new spot.
  #glide(
    before: Build,
    next: Build,
    running: Glide | undefined,
    coming: ReadonlySet<string>,
  ): Glide | undefined {
    const now = spotsOf(before);
    if (running !== undefined)
      for (const id of running.ids) {
        const from = running.from.get(id);
        const to = running.to.get(id);
        if (from !== undefined && to !== undefined) now.set(id, between(from, to, running.t));
      }
    const to = spotsOf(next);
    const ids = new Set(
      [...to].flatMap(([id, [x, y]]) => {
        const from = now.get(id);
        return from === undefined || coming.has(id) || Math.hypot(from[0] - x, from[1] - y) < 1e-6
          ? []
          : [id];
      }),
    );
    if (ids.size === 0) return undefined;
    const bytes = new Uint8Array(next.ids.length * GLIDE_STRIDE);
    const f32 = new Float32Array(bytes.buffer);
    const probeIds: Array<string> = [];
    next.ids.forEach((id, owner) => {
      const from = now.get(id);
      if (!ids.has(id) || from === undefined) return;
      const at = probeIds.length * GLIDE_STRIDE;
      bytes.set(next.bytes.subarray(owner * STATIC_STRIDE, (owner + 1) * STATIC_STRIDE), at);
      f32[at / 4 + 8] = from[0];
      f32[at / 4 + 9] = from[1];
      probeIds.push(id);
    });
    const used = bytes.subarray(0, probeIds.length * GLIDE_STRIDE);
    return {
      ids,
      from: now,
      to,
      buffer: this.#upload("glide", used, probeIds.length),
      probe: this.#probe ? readSprites(used, true) : undefined,
      probeIds,
      start: undefined,
      t: 0,
    };
  }

  #group(direction: "in" | "out", alpha: number, parts: Parts): Group {
    return {
      direction,
      alpha,
      last: undefined,
      parts,
      sprites: this.#upload("static", parts.bytes, parts.ids.length),
      circles:
        parts.ringIds.length === 0
          ? undefined
          : this.#upload("ring", ringBytes(parts.rings), parts.ringIds.length),
      probe: this.#probe ? readSprites(parts.bytes, false) : undefined,
    };
  }

  // The drawn build's circles less those fading in, and the mask over its sprites fading in or
  // gliding.
  #steady(entry: Entry): void {
    const build = entry.drawn;
    if (build === undefined) return;
    const coming = fadingIn(entry.groups);
    const hidden = new Set([...coming, ...(entry.glide?.ids ?? [])]);
    const signature = `${build.serial}|${[...hidden].join(",")}`;
    if (entry.steady?.of !== signature) {
      this.#free(entry.steady?.buffer);
      const rings = select({ ...build, ids: [] }, (id) => !coming.has(id));
      entry.steady = {
        of: signature,
        buffer:
          rings.ringIds.length === 0
            ? undefined
            : this.#upload("ring", ringBytes(rings.rings), rings.ringIds.length),
      };
    }
    if (entry.masked !== signature && hidden.size > 0) {
      const flags = new Uint8Array(
        Math.max(1, Math.ceil(build.ids.length / MASK_WIDTH)) * MASK_WIDTH,
      );
      build.ids.forEach((id, owner) => {
        if (hidden.has(id)) flags[owner] = MASK_HIDDEN;
      });
      this.#backend.writeMask(entry.mask, flags);
      entry.masked = signature;
    }
  }

  #draws(
    entry: Entry,
    build: Build,
    state: State,
    frameState: FrameState,
    moving: boolean,
    draws: Array<Draw>,
  ): boolean {
    if (build.buffer === undefined) {
      build.buffer = this.#upload("static", build.bytes, build.ids.length);
      build.probe = this.#probe ? readSprites(build.bytes, false) : undefined;
    }
    const time = frameState.time;
    const kept: Array<Group> = [];
    for (const group of entry.groups) {
      // What comes fades during a move too; what goes waits for the view to rest.
      const still = moving && group.direction === "out";
      const step = still ? 0 : Math.max(0, time - (group.last ?? time)) / QUEST_FADE_MS;
      group.last = still ? undefined : time;
      group.alpha =
        group.direction === "in"
          ? Math.min(1, group.alpha + step)
          : Math.max(0, group.alpha - step);
      if (group.direction === "in" ? group.alpha < 1 : group.alpha > 0) kept.push(group);
      else this.#freeGroup(group);
    }
    if (kept.length !== entry.groups.length) {
      entry.groups = kept;
      this.#steady(entry);
    }
    const glide = entry.glide;
    if (glide !== undefined) {
      glide.start ??= time;
      const progress = (time - glide.start) / GLIDE_MS;
      glide.t = easeOut(Math.min(1, Math.max(0, progress)));
      if (progress >= 1) {
        this.#free(glide.buffer);
        entry.glide = undefined;
        this.#steady(entry);
      }
    }
    const { opacity } = state;
    const composite = opacity === 1 ? undefined : entry;
    const coming =
      entry.glide !== undefined || entry.groups.some((group) => group.direction === "in");
    if (entry.steady?.buffer !== undefined)
      draws.push({ buffer: entry.steady.buffer, t: 1, opacity, composite, snap: false });
    for (const group of entry.groups)
      if (group.circles !== undefined)
        draws.push({
          buffer: group.circles,
          t: 1,
          opacity,
          alpha: group.alpha,
          composite,
          snap: false,
        });
    draws.push({
      buffer: build.buffer,
      t: 1,
      opacity,
      composite,
      snap: !moving,
      mask: coming ? entry.mask : undefined,
    });
    if (entry.glide !== undefined)
      draws.push({ buffer: entry.glide.buffer, t: entry.glide.t, opacity, composite, snap: false });
    for (const group of entry.groups)
      draws.push({
        buffer: group.sprites,
        t: 1,
        opacity,
        alpha: group.alpha,
        composite,
        snap: !moving,
      });
    return entry.groups.length > 0 || entry.glide !== undefined;
  }

  // At rest, idle slices build the nudge steps a zoom reaches next, nearest first.
  #aheadAtRest(entry: Entry, map: OlMap): void {
    const drawn = entry.drawn;
    const view = entry.restView;
    if (drawn === undefined || view === undefined) return;
    const signature = `${drawn.key}|${view.centre.join(",")}|${view.size.join("x")}`;
    if (entry.ahead?.signature === signature) return;
    this.#cancelAhead(entry);
    const mapView = map.getView();
    let job: Gradual<void> | undefined = this.#jobs(entry, map);
    const ahead = { signature, cancel: () => {} };
    const slice = (left: () => number) => {
      while (left() > 0) {
        if (entry.ahead !== ahead) return;
        // A gesture's frames come first; the next rest starts the work over.
        if (mapView.getAnimating() || mapView.getInteracting()) {
          entry.ahead = undefined;
          return;
        }
        if (job === undefined || job.next().done === true) {
          job = undefined;
          return;
        }
        if (this.#atlas.full) {
          // A step ahead never forces a repack; a frame that needs it does.
          this.#atlas.full = false;
          return;
        }
      }
      ahead.cancel = whenIdle(slice);
    };
    ahead.cancel = whenIdle(slice);
    entry.ahead = ahead;
  }

  *#jobs(entry: Entry, map: OlMap): Gradual<void> {
    const { rest, restView, layer } = entry;
    if (rest === undefined || restView === undefined) return;
    const view = map.getView();
    const base = this.#base(entry, map);
    const centre = nudgeStep(layer, rest);
    const first = nudgeStep(layer, view.getMinResolution());
    const last = nudgeStep(layer, view.getMaxResolution());
    // The view's own build, made in a frame for the view alone, is made again for a pan's reach.
    const here = this.#at(entry, rest);
    const drawn = entry.builds.get(`${base}#${here.key}`);
    if (
      drawn !== undefined &&
      !containsExtent(drawn.cover, this.#cover(restView, here.resolution))
    ) {
      const build = yield* this.#make(
        layer,
        here.resolution,
        drawn.key,
        this.#cover(restView, here.resolution),
      );
      if (this.#base(entry, map) !== base || this.#atlas.full) return;
      build.buffer = this.#upload("static", build.bytes, build.ids.length);
      build.probe = this.#probe ? readSprites(build.bytes, false) : undefined;
      entry.builds.set(drawn.key, build);
      this.#ahead += 1;
      this.changed();
    }
    for (let distance = 1; distance <= AHEAD_STEPS; distance++)
      for (const step of [centre - distance, centre + distance]) {
        if (step < first || step > last) continue;
        const resolution = nudgeStepResolution(layer, step);
        const key = `${base}#s${step}`;
        const known = entry.builds.get(key);
        // A build made round another centre is made again once the view is off its middle.
        if (
          known !== undefined &&
          containsExtent(known.cover, this.#cover(restView, resolution / 2))
        )
          continue;
        const build = yield* this.#make(layer, resolution, key, this.#cover(restView, resolution));
        if (this.#base(entry, map) !== base || this.#atlas.full) return;
        if (known !== undefined && known !== entry.drawn) this.#freeBuild(known);
        build.buffer = this.#upload("static", build.bytes, build.ids.length);
        build.probe = this.#probe ? readSprites(build.bytes, false) : undefined;
        entry.builds.set(key, build);
        this.#ahead += 1;
        this.#trim(entry, rest);
      }
  }

  // The perf harness's pop-in counter reads drawImage calls; this layer reports its sprites, those
  // fading in marked so.
  #probeFrame(view: ViewUniforms, draws: ReadonlyArray<Draw>): void {
    const state: unknown = Reflect.get(window, "__atlasPopIn");
    const frames: unknown =
      typeof state === "object" && state !== null ? Reflect.get(state, "frames") : undefined;
    if (!Array.isArray(frames)) return;
    const now = document.timeline.currentTime;
    const time = typeof now === "number" ? now : performance.now();
    const last: unknown = frames.at(-1);
    const frame =
      typeof last === "object" && last !== null && Reflect.get(last, "time") === time
        ? last
        : { time, sprites: [], tiles: [], width: view.width, height: view.height };
    if (frame !== last) frames.push(frame);
    const out: unknown = Reflect.get(frame, "sprites");
    if (!Array.isArray(out)) return;
    const listed = new Map<
      GpuBuffer,
      {
        probe: ReadonlyArray<SpriteAt>;
        ids: ReadonlyArray<string>;
        skip: ReadonlySet<string>;
        fading: boolean;
      }
    >();
    for (const entry of this.#entries.values()) {
      const build = entry.drawn;
      if (build?.buffer !== undefined && build.probe !== undefined)
        listed.set(build.buffer, {
          probe: build.probe,
          ids: build.ids,
          skip: fadingIn(entry.groups),
          fading: false,
        });
      for (const group of entry.groups)
        if (group.probe !== undefined)
          listed.set(group.sprites, {
            probe: group.probe,
            ids: group.parts.ids,
            skip: new Set(),
            fading: group.direction === "in",
          });
      const glide = entry.glide;
      if (glide?.probe !== undefined)
        listed.set(glide.buffer, {
          probe: glide.probe.map((sprite) => ({
            ...sprite,
            x: sprite.fromX + (sprite.x - sprite.fromX) * glide.t,
            y: sprite.fromY + (sprite.y - sprite.fromY) * glide.t,
          })),
          ids: glide.probeIds,
          skip: new Set(),
          fading: false,
        });
    }
    const cos = Math.cos(view.rotation);
    const sin = Math.sin(view.rotation);
    const [cx, cy] = view.centre;
    const scale = view.pixelRatio / view.resolution;
    for (const draw of draws) {
      const found = listed.get(draw.buffer);
      if (found === undefined) continue;
      found.probe.forEach((sprite, owner) => {
        if (found.skip.has(found.ids[owner] ?? "")) return;
        const dx = sprite.x - cx;
        const dy = sprite.y - cy;
        const px = view.width / 2 + (cos * dx + sin * dy) * scale + sprite.left;
        const py = view.height / 2 - (-sin * dx + cos * dy) * scale + sprite.top;
        const w = sprite.width;
        const h = sprite.height;
        if (px + w < 0 || py + h < 0 || px > view.width || py > view.height) return;
        if (w > 4 && h > 4 && w <= 96 && h <= 96 && w <= 2.2 * h)
          out.push({
            x: px + w / 2,
            y: py + h / 2,
            w,
            h,
            ...(found.fading ? { fading: true } : {}),
          });
      });
    }
  }

  #release(): void {
    for (const entry of this.#entries.values()) this.#forget(entry);
    this.#entries.clear();
    this.#templates.release();
    this.#backend.dispose();
  }

  override disposeInternal(): void {
    if (!this.#failed) this.#release();
    super.disposeInternal();
  }
}
