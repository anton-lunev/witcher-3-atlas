import i18next from "i18next";
import { asArray } from "ol/color";
import type { FeatureLike } from "ol/Feature";
import Circle from "ol/geom/Circle";
import LineString from "ol/geom/LineString";
import Point from "ol/geom/Point";
import type BaseLayer from "ol/layer/Base";
import Layer, { inView, type State } from "ol/layer/Layer";
import type OlMap from "ol/Map";
import type { FrameState } from "ol/Map";
import type ImageStyle from "ol/style/Image";
import type Style from "ol/style/Style";
import ViewHint from "ol/ViewHint";
import { markMilestone } from "../../lib/milestones.ts";
import { prefersReducedMotion } from "../motion.ts";
import { carriesCount, isCountDisc } from "../symbols.ts";
import { planScene } from "../../interiors/overlay.ts";
import {
  clusterFeatures,
  drawnClusters,
  type Entering,
  enteringPins,
  ENTER_FADE_MS,
  frameGlides,
  hoverStyles,
  layerBadgeVersion,
  layerLevelOf,
  layerLookVersion,
  layerHovered,
  levelBadgeStyle,
  mayHaveBadge,
  PIN_RENDER_BUFFER,
  pinClusterSource,
  type PinClusterSource,
  spreadLeaders,
  unbadgedStyles,
} from "../features.ts";
import { drain, type Gradual, SLICE_ITEMS } from "../gradual.ts";
import {
  GL_PIN_LAYER_Z,
  HIGHLIGHT_PIN_LAYER_Z,
  INDOOR_OVERLAY,
  PIN_OVERLAY,
} from "../layer-order.ts";
import { canvasArtEpoch, pinArtEpoch } from "../pin-art.ts";
import { GLIDE_MS, glideProgress, type PinMotion } from "../pin-motion.ts";
import { GL_DRAWS_NAMES, GL_DRAWS_PINS, ZoomFrozenLayer } from "../zoom-frozen-layer.ts";
import { Atlas } from "./atlas.ts";
import {
  GL_DIAGNOSTICS,
  type Draw,
  type GpuBuffer,
  type GpuMask,
  MASK_FADE,
  MASK_GLIDE,
  MASK_HIDDEN,
  MASK_WIDTH,
  type PictureDraw,
  type SpriteBackend,
  type ViewUniforms,
} from "./backend.ts";
import { whenIdle } from "./idle.ts";
import { GlNames, NAME_FADE_MS } from "./names.ts";
import { LineWriter, SpriteWriter, type Template } from "./instances.ts";
import { PlanPictures, type PlanStats } from "./plans.ts";
import { Templates } from "./templates.ts";
import { WebGl2Backend } from "./webgl2.ts";

// docs/performance.md, GL renderer: the instance buffers kept on the graphics card for steps and
// glides other than the ones drawn now. Measured on Velen·Novigrad, every pin shown, 2026-12-14.
export const BUDGET_BYTES = 48 * 1024 * 1024;
// Octaves added to a kept buffer's distance when it belongs to a pin set not drawn now.
const OTHER_SET = 100;
// Steps and glide plans are prepared ahead within this many octaves of the step drawn now: one
// zoom button press, or a few wheel notches.
const AHEAD_OCTAVES = 1;
export { ENTER_FADE_MS };

type PinLayer = ZoomFrozenLayer<FeatureLike>;
type Glides = PinMotion["glides"];

// A run of a buffer's instances with one style z-index.
interface Range {
  readonly z: number;
  readonly first: number;
  readonly count: number;
}

// The level badges of a list or a glide, which follow the levels drawn and so change without it.
interface Badges {
  readonly buffer: GpuBuffer;
  readonly ranges: ReadonlyArray<Range>;
}

interface Built {
  readonly list: ReadonlyArray<FeatureLike>;
  readonly key: string;
  readonly epoch: number;
  // The step key it was made for ahead of time; undefined for a list made live.
  readonly step: number | undefined;
  readonly buffer: GpuBuffer;
  readonly ranges: ReadonlyArray<Range>;
  // The lone indoor pins of the list, by their place in it, for the levels of `levelOf`.
  indoor: { readonly levelOf: unknown; readonly owners: ReadonlyArray<number> } | undefined;
  badgeKey?: number;
  badges: Badges | undefined;
}

interface GlideBuilt {
  readonly glides: Glides;
  readonly key: string;
  readonly epoch: number;
  readonly list: ReadonlyArray<FeatureLike>;
  readonly from: number | undefined;
  readonly buffer: GpuBuffer;
  badgeKey?: number;
  // One byte per owner of `list`: MASK_GLIDE for the clusters that show once the glide lands.
  readonly flags: Uint8Array;
  badges: Badges | undefined;
  readonly countsOut: GpuBuffer | undefined;
  readonly countsIn: GpuBuffer | undefined;
}

// Separate draws keep the fading counts above other pins without rebuilding the list.
interface Landing {
  readonly list: ReadonlyArray<FeatureLike>;
  readonly key: string;
  readonly at: number;
  readonly owners: ReadonlyArray<number>;
  readonly base: GpuBuffer | undefined;
  readonly old: GpuBuffer | undefined;
  readonly fresh: GpuBuffer | undefined;
}

interface Small {
  readonly of: unknown;
  readonly key: string;
  readonly buffer: GpuBuffer;
}

interface Entry {
  readonly layer: PinLayer;
  readonly cluster: PinClusterSource;
  readonly built: Map<ReadonlyArray<FeatureLike>, Built>;
  readonly glides: Map<Glides, GlideBuilt>;
  mask: GpuMask;
  glideMask?: { mask: GpuMask; of: Entering; glides: Glides };
  masked:
    | { list: unknown; glides: unknown; hovered: unknown; entering: unknown; landing: unknown }
    | undefined;
  // The clusters of a list made only of pins a level change showed, while they fade in.
  entered:
    | {
        readonly list: unknown;
        readonly of: Entering;
        readonly owners: ReadonlyMap<number, number>;
      }
    | undefined;
  hover: Small | undefined;
  lines: Small | undefined;
  // What the last frame drew, which eviction keeps.
  shown: Built | undefined;
  gliding: GlideBuilt | undefined;
  glided: { readonly motion: PinMotion; readonly list: ReadonlyArray<FeatureLike> } | undefined;
  landing: Landing | undefined;
}

interface Made {
  readonly bytes: Uint8Array;
  readonly count: number;
  readonly ranges: ReadonlyArray<Range>;
}

export interface GlStats {
  // Bytes of instance data on the graphics card.
  readonly bytes: number;
  readonly pages: number;
  readonly resets: number;
  // Pin lists made since the layer started, and the milliseconds that took; badge buffers apart.
  readonly listsMade: number;
  readonly listMs: number;
  // Milliseconds of idle slices spent grouping and listing ahead.
  readonly aheadMs: number;
  readonly badgesMade: number;
  readonly plans: PlanStats;
  readonly layers: ReadonlyArray<{
    // The steps kept for the pins drawn now, and the buffers kept for other recent pin sets.
    readonly steps: ReadonlyArray<number>;
    readonly others: number;
    readonly live: number;
    readonly glides: number;
    // What makes a kept list stale: its look and its pin set.
    readonly version: number;
    readonly epoch: number;
  }>;
}

const isPinLayer = (layer: BaseLayer): layer is PinLayer =>
  layer instanceof ZoomFrozenLayer && layer.get("overlay") === PIN_OVERLAY;

const stylesOf = (styles: Style | Array<Style> | void): ReadonlyArray<Style> =>
  styles === undefined ? [] : Array.isArray(styles) ? styles : [styles];

const zOf = (style: Style): number => style.getZIndex() ?? 0;

const pointOf = (feature: FeatureLike): readonly [number, number] | undefined => {
  const geometry = feature.getGeometry();
  if (!(geometry instanceof Point)) return undefined;
  const flat = geometry.getFlatCoordinates();
  return [flat[0] ?? 0, flat[1] ?? 0];
};

const padded = (owners: number): Uint8Array =>
  new Uint8Array(Math.max(1, Math.ceil(owners / MASK_WIDTH)) * MASK_WIDTH);

const distance = (step: number | undefined, current: number | undefined): number =>
  step === undefined || current === undefined || step <= 0 || current <= 0
    ? step === current
      ? 0
      : Number.POSITIVE_INFINITY
    : Math.abs(Math.log2(step / current));

export type PinReader = (
  map: OlMap | null,
  clusters: ReadonlyArray<FeatureLike>,
  point: typeof pointOf,
  members: typeof clusterFeatures,
) => unknown;

// One canvas keeps every pin layer in the same frame during a throw (docs/ui.md 7.2).
export class GlPinsLayer extends Layer {
  readonly #backend: SpriteBackend;
  readonly #atlas: Atlas;
  readonly #entries = new Map<BaseLayer, Entry>();
  readonly #templates: Templates;
  readonly #styles = new WeakMap<FeatureLike, { stamp: string; styles: ReadonlyArray<Style> }>();
  #failed = false;
  #pixelRatio = 1;
  #bytes = 0;
  #resets = 0;
  #drawn = false;
  #ahead: { readonly signature: string; cancel: () => void } | undefined;
  #listsMade = 0;
  #listMs = 0;
  #aheadMs = 0;
  #badgesMade = 0;
  readonly #plans: PlanPictures;
  readonly #names: GlNames;
  #nameOverflow = false;
  #repackingNames = false;
  #removeProbes: (() => void) | undefined;

  constructor() {
    super({ zIndex: GL_PIN_LAYER_Z, properties: { overlay: "gl-pins" } });
    this.#backend = new WebGl2Backend(
      () => this.#lost(),
      () => this.#restored(),
    );
    this.#atlas = new Atlas(this.#backend);
    this.#templates = new Templates(this.#atlas, this.#backend, () => this.changed());
    this.#plans = new PlanPictures(this.#backend, () => this.changed());
    this.#names = new GlNames({
      template: (image) => {
        const template = this.#template(image);
        if (this.#atlas.full) {
          this.#nameOverflow = true;
          this.#atlas.full = false;
        }
        return template;
      },
      upload: (bytes, count) => this.#upload("static", bytes, count),
      free: (buffer) => this.#free(buffer),
      createMask: () => this.#backend.createMask(),
      writeMask: (mask, flags) => this.#backend.writeMask(mask, flags),
      deleteMask: (mask) => this.#backend.deleteMask(mask),
      templateKey: () => this.#templateKey(),
    });
    if (GL_DIAGNOSTICS) {
      const probes = {
        __atlasPinsProbe: (read: PinReader) =>
          read(
            this.getMapInternal(),
            [...this.#entries.values()].flatMap((entry) => entry.shown?.list ?? []),
            pointOf,
            clusterFeatures,
          ),
        __atlasNamesProbe: this.#names.debug?.boxes,
        __atlasGlStats: this.debug?.stats,
      };
      for (const [key, probe] of Object.entries(probes))
        if (Reflect.has(window, key)) Reflect.set(window, key, probe);
      this.#removeProbes = () => {
        for (const [key, probe] of Object.entries(probes))
          if (Reflect.get(window, key) === probe) Reflect.deleteProperty(window, key);
      };
    }
  }

  #cancelAhead(): void {
    this.#ahead?.cancel();
    this.#ahead = undefined;
  }

  #fallback(): null {
    this.#failed = true;
    this.#release();
    this.#lost();
    return null;
  }

  // Drawing hands back to OpenLayers' canvas while the context is lost.
  #lost(): void {
    this.#cancelAhead();
    this.#plans.lost();
    this.#entries.clear();
    this.#names.reset();
    this.#nameOverflow = false;
    this.#repackingNames = false;
    this.#bytes = 0;
    const map = this.getMapInternal();
    map?.set(GL_DRAWS_PINS, false);
    map?.set(GL_DRAWS_NAMES, false);
    map?.render();
  }

  #restored(): void {
    this.#atlas.reset();
    const map = this.getMapInternal();
    map?.set(GL_DRAWS_PINS, true);
    map?.set(GL_DRAWS_NAMES, true);
    this.changed();
  }

  // The place names the GL layer draws; for tests, the hit test and the perf harness.
  names(): GlNames {
    return this.#names;
  }

  readonly debug = GL_DIAGNOSTICS
    ? {
        names: () => this.#names.debug!,
        stats: (): GlStats => {
          return {
            bytes: this.#bytes,
            pages: this.#atlas.pages,
            resets: this.#resets,
            listsMade: this.#listsMade,
            listMs: this.#listMs,
            aheadMs: this.#aheadMs,
            badgesMade: this.#badgesMade,
            plans: this.#plans.stats!(),
            // Only browser tests inspect the individual steps behind the aggregate counters.
            layers: import.meta.env.PROD
              ? []
              : [...this.#entries.values()].map((entry) => ({
                  steps: [...entry.built.values()]
                    .flatMap((built) =>
                      built.step === undefined || built.epoch !== entry.cluster.listEpoch
                        ? []
                        : [built.step],
                    )
                    .toSorted((one, other) => one - other),
                  others: [...entry.built.values()].filter(
                    (built) => built.step !== undefined && built.epoch !== entry.cluster.listEpoch,
                  ).length,
                  live: [...entry.built.values()].filter((built) => built.step === undefined)
                    .length,
                  glides: entry.glides.size,
                  version: layerLookVersion(entry.layer),
                  epoch: entry.cluster.listEpoch,
                })),
          };
        },
        flushAhead: (): void => {
          if (import.meta.env.PROD) return;
          const map = this.getMapInternal();
          if (map === null) return;
          this.#cancelAhead();
          for (const job of this.#jobs(map)) {
            drain(job());
            if (this.#atlas.full) {
              this.#atlas.full = false;
              break;
            }
          }
        },
      }
    : undefined;

  override render(frameState: FrameState | null): HTMLElement | null {
    const map = this.getMapInternal();
    if (frameState === null || map === null || this.#failed) return null;
    if (this.#backend.isLost()) {
      map.set(GL_DRAWS_PINS, false);
      map.set(GL_DRAWS_NAMES, false);
      return null;
    }
    this.#pixelRatio = frameState.pixelRatio;
    this.#templates.pixelRatio = frameState.pixelRatio;
    this.#atlas.redraw(pinArtEpoch(), canvasArtEpoch);
    const { viewState, viewHints } = frameState;
    const moving =
      (viewHints[ViewHint.ANIMATING] ?? 0) > 0 || (viewHints[ViewHint.INTERACTING] ?? 0) > 0;
    const states = frameState.layerStatesArray
      .filter((state) => isPinLayer(state.layer) && inView(state, viewState))
      .toSorted((one, other) => (one.zIndex ?? 0) - (other.zIndex ?? 0));
    const draws: Array<Draw> = [];
    const highlights: Array<Draw> = [];
    let gliding = false;
    let pins = 0;
    const layers: Array<{
      layer: PinLayer;
      cluster: PinClusterSource;
      state: State;
      motion: PinMotion | undefined;
    }> = [];
    for (const state of states) {
      const layer = state.layer;
      const cluster = isPinLayer(layer) ? pinClusterSource(layer) : undefined;
      if (!isPinLayer(layer) || cluster === undefined) continue;
      cluster.loadFeatures(
        frameState.extent ?? [0, 0, 0, 0],
        layer.glResolution(frameState),
        viewState.projection,
      );
      const motion = frameGlides(layer, frameState.time);
      gliding ||= motion !== undefined;
      layers.push({ layer, cluster, state, motion });
    }
    for (const [layer, entry] of this.#entries)
      if (!states.some((state) => state.layer === layer)) this.#forget(entry);
    if (gliding) frameState.animate = true;
    if (moving || gliding) this.#cancelAhead();
    const pictures: Array<PictureDraw> = [];
    const indoor = frameState.layerStatesArray.find(
      (state) => state.layer.get("overlay") === INDOOR_OVERLAY,
    );
    const scene = indoor === undefined ? undefined : planScene(indoor.layer);
    if (indoor === undefined || scene === undefined || !indoor.visible) this.#plans.hide();
    else if (this.#plans.frame(frameState, indoor, scene, moving, pictures))
      frameState.animate = true;
    // Idle labels share the pin atlas. Retry them once without speculative zoom steps.
    if (this.#nameOverflow && !moving) {
      if (this.#repackingNames) return this.#fallback();
      this.#nameOverflow = false;
      this.#repackingNames = true;
      this.#startOver();
    }
    // Repack only the current frame. If even that cannot fit, let the canvas layers draw it.
    for (let attempt = 0; ; attempt++) {
      for (const { layer, cluster, state, motion } of layers)
        pins += this.#layerDraws(
          this.#entry(layer, cluster),
          state,
          motion,
          frameState,
          moving,
          (state.zIndex ?? 0) >= HIGHLIGHT_PIN_LAYER_Z ? highlights : draws,
        );
      if (!this.#atlas.full) break;
      if (attempt > 0) return this.#fallback();
      this.#startOver();
      draws.length = 0;
      highlights.length = 0;
      pins = 0;
    }
    if (!this.#trim()) return this.#fallback();
    if (map.get(GL_DRAWS_NAMES) === true) this.#names.frame(map, frameState, moving, draws);
    draws.push(...highlights);
    if (this.#nameOverflow) map.render();
    else if (this.#repackingNames && !moving && !gliding && !this.#names.busy())
      this.#repackingNames = false;
    const view: ViewUniforms = {
      centre: [viewState.center[0] ?? 0, viewState.center[1] ?? 0],
      resolution: viewState.resolution,
      rotation: viewState.rotation,
      width: Math.round((frameState.size[0] ?? 0) * frameState.pixelRatio),
      height: Math.round((frameState.size[1] ?? 0) * frameState.pixelRatio),
      pixelRatio: frameState.pixelRatio,
    };
    try {
      this.#backend.draw(view, [...pictures, ...draws]);
    } catch {
      return this.#fallback();
    }
    if (GL_DIAGNOSTICS)
      window.__atlasPopIn?.gl?.frame(
        view,
        draws,
        PIN_RENDER_BUFFER,
        MASK_FADE,
        MASK_GLIDE,
        MASK_HIDDEN,
      );
    if (!this.#drawn && pins > 0) {
      this.#drawn = true;
      markMilestone("atlas:pins-drawn");
    }
    if (!moving && !gliding && !this.#repackingNames && !this.#nameOverflow) this.#aheadAtRest(map);
    return this.#backend.canvas;
  }

  #entry(layer: PinLayer, cluster: PinClusterSource): Entry {
    let entry = this.#entries.get(layer);
    if (entry === undefined || entry.cluster !== cluster) {
      if (entry !== undefined) this.#forget(entry);
      entry = {
        layer,
        cluster,
        built: new Map(),
        glides: new Map(),
        mask: this.#backend.createMask(),
        masked: undefined,
        entered: undefined,
        hover: undefined,
        lines: undefined,
        shown: undefined,
        gliding: undefined,
        glided: undefined,
        landing: undefined,
      };
      this.#entries.set(layer, entry);
    }
    return entry;
  }

  #forget(entry: Entry): void {
    for (const built of entry.built.values()) this.#drop(built);
    for (const glide of entry.glides.values()) this.#drop(glide);
    if (entry.hover !== undefined) this.#free(entry.hover.buffer);
    if (entry.lines !== undefined) this.#free(entry.lines.buffer);
    this.#dropLanding(entry);
    this.#backend.deleteMask(entry.mask);
    if (entry.glideMask) this.#backend.deleteMask(entry.glideMask.mask);
    this.#entries.delete(entry.layer);
  }

  #drop(made: {
    readonly buffer: GpuBuffer;
    badges: Badges | undefined;
    readonly countsOut?: GpuBuffer | undefined;
    readonly countsIn?: GpuBuffer | undefined;
  }): void {
    this.#free(made.buffer);
    if (made.countsOut !== undefined) this.#free(made.countsOut);
    if (made.countsIn !== undefined) this.#free(made.countsIn);
    if (made.badges !== undefined) this.#free(made.badges.buffer);
    made.badges = undefined;
  }

  #free(buffer: GpuBuffer): void {
    this.#bytes -= buffer.bytes;
    this.#backend.deleteBuffer(buffer);
  }

  #upload(kind: "static" | "glide" | "line", bytes: Uint8Array, count: number): GpuBuffer {
    const buffer = this.#backend.createBuffer(kind, bytes, count);
    this.#bytes += buffer.bytes;
    return buffer;
  }

  // Every atlas page is full: every sprite is placed again, once.
  #startOver(): void {
    this.#cancelAhead();
    if (GL_DIAGNOSTICS) this.#resets += 1;
    this.#backend.clearPages();
    for (const entry of [...this.#entries.values()]) this.#forget(entry);
    this.#names.reset();
    this.#atlas.reset();
  }

  #templateKey(): string {
    return this.#templates.key();
  }

  // What a list's buffer depends on besides the list: the styles, the art and the atlas.
  #key(layer: PinLayer): string {
    return `${layerLookVersion(layer)}|${i18next.language}|${this.#atlas.generation}|${this.#backend.generation}|${this.#pixelRatio}|${this.#templates.loads}`;
  }

  #usable(entry: Entry, built: Built | undefined, key: string): boolean {
    return (
      built !== undefined &&
      built.key === key &&
      (built.step === undefined || built.epoch === entry.cluster.listEpoch)
    );
  }

  #layerDraws(
    entry: Entry,
    state: State,
    motion: PinMotion | undefined,
    frameState: FrameState,
    moving: boolean,
    draws: Array<Draw>,
  ): number {
    const { layer } = entry;
    const key = this.#key(layer);
    const list = drawnClusters(layer);
    let built = entry.built.get(list);
    if (built === undefined || !this.#usable(entry, built, key)) {
      if (built !== undefined) this.#drop(built);
      const made = drain(this.#makeList(entry, list));
      built = {
        list,
        key,
        epoch: entry.cluster.listEpoch,
        step: entry.cluster.keptKey(list),
        buffer: this.#upload("static", made.bytes, made.count),
        ranges: made.ranges,
        indoor: undefined,
        badges: undefined,
      };
      entry.built.set(list, built);
    }
    if (entry.shown !== built) {
      // A list made live for a selection or a spread never comes back; a dropped step list or one
      // drawn in an old look neither.
      for (const [other, each] of entry.built)
        if (
          each !== built &&
          (each.step === undefined || !entry.cluster.keeps(each.epoch) || each.key !== key)
        ) {
          this.#drop(each);
          entry.built.delete(other);
        }
      for (const [glides, each] of entry.glides)
        if (
          each.key !== key ||
          !entry.cluster.keeps(each.epoch) ||
          (each.from === undefined && each.list !== list)
        ) {
          this.#drop(each);
          entry.glides.delete(glides);
        }
    }
    entry.shown = built;
    const glide = motion === undefined ? undefined : this.#glideFor(entry, motion, list, key);
    entry.gliding = glide;
    const hovered = layerHovered(layer);
    const at = hovered === undefined ? -1 : list.indexOf(hovered);
    const entering = enteringPins(layer, frameState.time);
    if (entering === undefined) entry.entered = undefined;
    else frameState.animate = true;
    const entered = entering === undefined ? undefined : this.#entered(entry, list, entering);
    const landing = this.#landing(entry, motion, list, key, frameState.time);
    const masked =
      glide !== undefined || at >= 0 || (entered?.size ?? 0) > 0 || landing !== undefined;
    const known = entry.masked;
    if (
      masked &&
      (known?.list !== list ||
        known.glides !== glide?.glides ||
        known.hovered !== hovered ||
        known.entering !== entering ||
        known.landing !== landing)
    ) {
      let flags = glide?.flags;
      if (at >= 0 || entered?.size || landing !== undefined) {
        flags = flags === undefined ? padded(list.length) : flags.slice();
        for (const [owner, flag] of entered ?? []) if (flags[owner] === 0) flags[owner] = flag;
        for (const owner of landing?.owners ?? []) flags[owner] = MASK_HIDDEN;
        if (at >= 0) flags[at] = MASK_HIDDEN;
      }
      this.#backend.writeMask(entry.mask, flags ?? padded(list.length));
      entry.masked = { list, glides: glide?.glides, hovered, entering, landing };
    }
    const t = motion === undefined ? 1 : glideProgress(motion, frameState.time);
    const fade =
      entering === undefined
        ? 1
        : Math.min(1, Math.max(0, (frameState.time - entering.at) / ENTER_FADE_MS));
    const opacity = state.opacity;
    const composite = opacity === 1 ? undefined : entry;
    const lines = this.#leaders(entry, key, frameState.viewState.resolution);
    if (lines !== undefined)
      draws.push({ buffer: lines.buffer, t: 1, opacity, composite, snap: false });
    const badges = this.#listBadges(entry, built);
    const ranged: Draw = {
      buffer: built.buffer,
      t: 1,
      opacity,
      composite,
      snap: !moving,
      mask: masked ? entry.mask : undefined,
      glideHides: glide !== undefined && t < 1,
      fade: masked ? fade : 1,
    };
    // Each z-index's pins, then its badges, as OpenLayers draws a z-index's styles together.
    const zs = [
      ...new Set([...built.ranges, ...(badges?.ranges ?? [])].map(({ z }) => z)),
    ].toSorted((one, other) => one - other);
    for (const z of zs) {
      for (const range of built.ranges)
        if (range.z === z) draws.push({ ...ranged, first: range.first, count: range.count });
      if (badges !== undefined)
        for (const range of badges.ranges)
          if (range.z === z)
            draws.push({
              ...ranged,
              buffer: badges.buffer,
              first: range.first,
              count: range.count,
            });
    }
    if (landing !== undefined) {
      frameState.animate = true;
      const into = Math.min(1, Math.max(0, (frameState.time - landing.at) / NAME_FADE_MS));
      const draw = { t: 1, opacity, composite, snap: !moving };
      // The new count covers the old at full strength by half time, so the label never thins.
      for (const [buffer, fade] of [
        [landing.base, 1],
        [landing.old, Math.min(1, 2 * (1 - into))],
        [landing.fresh, Math.min(1, 2 * into)],
      ] as const)
        if (buffer !== undefined) draws.push({ buffer, ...draw, fade });
    }
    const hover =
      at >= 0 && hovered !== undefined && !motion?.hidden.has(hovered)
        ? this.#hover(entry, hovered, `${key}|${layerBadgeVersion(layer)}`)
        : undefined;
    if (hover === undefined && entry.hover !== undefined) {
      this.#free(entry.hover.buffer);
      entry.hover = undefined;
    }
    if (hover !== undefined) {
      const flag = entered?.get(at);
      const alpha =
        flag === undefined ? 1 : Math.min(1, fade + (flag - MASK_FADE) / (MASK_GLIDE - MASK_FADE));
      draws.push({ buffer: hover.buffer, t: 1, opacity, composite, snap: !moving, fade: alpha });
    }
    if (glide !== undefined && t < 1) {
      const mask = entering && this.#glideMask(entry, glide.glides, entering);
      const draw = { t, opacity, snap: false, mask, fade };
      draws.push({ buffer: glide.buffer, ...draw });
      const into = Math.min(1, Math.max(0, (frameState.time - (motion?.start ?? 0)) / GLIDE_MS));
      if (glide.countsOut !== undefined)
        draws.push({ buffer: glide.countsOut, ...draw, alpha: Math.min(1, 2 * (1 - into)) });
      if (glide.countsIn !== undefined)
        draws.push({ buffer: glide.countsIn, ...draw, alpha: Math.min(1, 2 * into) });
      const moved = this.#glideBadges(entry, glide);
      if (moved !== undefined) draws.push({ buffer: moved.buffer, ...draw });
    } else if (entry.glideMask) {
      this.#backend.deleteMask(entry.glideMask.mask);
      delete entry.glideMask;
    }
    return built.buffer.count;
  }

  #landing(
    entry: Entry,
    motion: PinMotion | undefined,
    list: ReadonlyArray<FeatureLike>,
    key: string,
    time: number,
  ): Landing | undefined {
    if (motion !== undefined) {
      entry.glided = { motion, list };
      this.#dropLanding(entry);
      return undefined;
    }
    const glided = entry.glided;
    entry.glided = undefined;
    if (glided !== undefined && glided.list === list && !prefersReducedMotion()) {
      this.#dropLanding(entry);
      entry.landing = this.#makeLanding(entry, glided.motion, list, key, time);
    }
    const landing = entry.landing;
    if (
      landing !== undefined &&
      (landing.list !== list ||
        landing.key !== key ||
        prefersReducedMotion() ||
        time - landing.at >= NAME_FADE_MS)
    ) {
      this.#dropLanding(entry);
      return undefined;
    }
    return landing;
  }

  #makeLanding(
    entry: Entry,
    motion: PinMotion,
    list: ReadonlyArray<FeatureLike>,
    key: string,
    at: number,
  ): Landing | undefined {
    const { layer } = entry;
    const drawnAs = new Set<FeatureLike>(motion.glides.map(({ feature }) => feature));
    const arriving = new Map<string, Array<FeatureLike>>();
    for (const { feature, to } of motion.glides) {
      const spot = `${to[0]},${to[1]}`;
      const known = arriving.get(spot);
      if (known === undefined) arriving.set(spot, [feature]);
      else known.push(feature);
    }
    const sorted = (feature: FeatureLike) =>
      stylesOf(unbadgedStyles(layer, feature)).toSorted((one, other) => zOf(one) - zOf(other));
    const base = new SpriteWriter(false, 16);
    const old = new SpriteWriter(false, 16);
    const fresh = new SpriteWriter(false, 16);
    const owners: Array<number> = [];
    const push = (writer: SpriteWriter, style: Style, x: number, y: number) => {
      const image = style.getImage();
      const t = image === null ? undefined : this.#template(image);
      if (t !== undefined) writer.push(x, y, t, 0);
    };
    list.forEach((cluster, owner) => {
      if (!motion.hidden.has(cluster) || drawnAs.has(cluster)) return;
      const spot = pointOf(cluster);
      const styles = sorted(cluster);
      if (spot === undefined || !styles.some(carriesCount)) return;
      const [x, y] = spot;
      owners.push(owner);
      for (const style of styles) push(carriesCount(style) ? fresh : base, style, x, y);
      const disc = styles.some(isCountDisc);
      for (const ghost of arriving.get(`${x},${y}`) ?? [])
        for (const style of sorted(ghost)) if (disc || carriesCount(style)) push(old, style, x, y);
    });
    if (owners.length === 0) return undefined;
    const upload = (writer: SpriteWriter) =>
      writer.count === 0 ? undefined : this.#upload("static", writer.bytes(), writer.count);
    return {
      list,
      key,
      at,
      owners,
      base: upload(base),
      old: upload(old),
      fresh: upload(fresh),
    };
  }

  #dropLanding(entry: Entry): void {
    const landing = entry.landing;
    if (landing === undefined) return;
    for (const buffer of [landing.base, landing.old, landing.fresh])
      if (buffer !== undefined) this.#free(buffer);
    entry.landing = undefined;
  }

  #glideMask(entry: Entry, glides: Glides, entering: Entering): GpuMask {
    if (entry.glideMask?.of === entering && entry.glideMask.glides === glides)
      return entry.glideMask.mask;
    const mask = entry.glideMask?.mask ?? this.#backend.createMask();
    const flags = padded(glides.length);
    glides.forEach(({ feature }, index) => {
      flags[index] = fadeFlag(feature, entering);
    });
    this.#backend.writeMask(mask, flags);
    entry.glideMask = { mask, of: entering, glides };
    return mask;
  }

  // The clusters of `list` made only of pins a level change showed: those fade in. A cluster that
  // also holds a pin drawn before is not new and shows at once.
  #entered(
    entry: Entry,
    list: ReadonlyArray<FeatureLike>,
    entering: Entering,
  ): ReadonlyMap<number, number> {
    const known = entry.entered;
    if (known?.list === list && known.of === entering) return known.owners;
    const owners = new Map<number, number>();
    list.forEach((cluster, owner) => {
      const flag = fadeFlag(cluster, entering);
      if (flag) owners.set(owner, flag);
    });
    entry.entered = { list, of: entering, owners };
    return owners;
  }

  // A list's level badges, made again only when the levels drawn change (setLayerIndoor), never the
  // list itself; only its lone indoor pins are looked at.
  #listBadges(entry: Entry, built: Built): Badges | undefined {
    const { layer } = entry;
    const full = layerBadgeVersion(layer);
    if (built.badgeKey === full) return built.badges;
    built.badgeKey = full;
    const levelOf = layerLevelOf(layer);
    if (built.indoor?.levelOf !== levelOf) {
      const owners: Array<number> = [];
      for (let owner = 0; owner < built.list.length; owner++) {
        const cluster = built.list[owner];
        if (cluster !== undefined && mayHaveBadge(layer, cluster)) owners.push(owner);
      }
      built.indoor = { levelOf, owners };
    }
    if (built.badges !== undefined) this.#free(built.badges.buffer);
    built.badges = undefined;
    if (built.indoor.owners.length === 0) return undefined;
    const buckets = new Map<number, SpriteWriter>();
    for (const owner of built.indoor.owners) {
      const cluster = built.list[owner];
      const style = cluster === undefined ? undefined : levelBadgeStyle(layer, cluster);
      const image = style?.getImage();
      const geometry = cluster === undefined ? undefined : style?.getGeometryFunction()(cluster);
      if (style === undefined || image == null || !(geometry instanceof Point)) continue;
      const t = this.#template(image);
      if (t === undefined) continue;
      const z = zOf(style);
      let bucket = buckets.get(z);
      if (bucket === undefined) {
        bucket = new SpriteWriter(false, 16);
        buckets.set(z, bucket);
      }
      const [x = 0, y = 0] = geometry.getFlatCoordinates();
      bucket.push(x, y, t, owner);
    }
    const made = joined(buckets);
    if (made.count === 0) return undefined;
    if (GL_DIAGNOSTICS) this.#badgesMade += 1;
    built.badges = {
      buffer: this.#upload("static", made.bytes, made.count),
      ranges: made.ranges,
    };
    return built.badges;
  }

  #glideBadges(entry: Entry, glide: GlideBuilt): Badges | undefined {
    const { layer } = entry;
    const full = layerBadgeVersion(layer);
    if (glide.badgeKey === full) return glide.badges;
    glide.badgeKey = full;
    if (glide.badges !== undefined) this.#free(glide.badges.buffer);
    glide.badges = undefined;
    const writer = new SpriteWriter(true, 16);
    for (const [index, { feature, from, to }] of glide.glides.entries()) {
      if (!mayHaveBadge(layer, feature)) continue;
      const image = levelBadgeStyle(layer, feature)?.getImage();
      const t = image == null ? undefined : this.#template(image);
      if (t === undefined) continue;
      const [fromX = 0, fromY = 0] = from;
      const [toX = 0, toY = 0] = to;
      writer.push(toX, toY, t, index, fromX, fromY);
    }
    if (writer.count === 0) return undefined;
    const bytes = writer.bytes();
    if (GL_DIAGNOSTICS) this.#badgesMade += 1;
    glide.badges = {
      buffer: this.#upload("glide", bytes, writer.count),
      ranges: [],
    };
    return glide.badges;
  }

  #glideFor(
    entry: Entry,
    motion: PinMotion,
    list: ReadonlyArray<FeatureLike>,
    key: string,
  ): GlideBuilt {
    const known = entry.glides.get(motion.glides);
    if (known !== undefined && known.key === key && known.list === list) return known;
    if (known !== undefined) {
      this.#drop(known);
      entry.glides.delete(motion.glides);
    }
    return drain(this.#makeGlide(entry, motion, list, key, undefined));
  }

  *#makeGlide(
    entry: Entry,
    motion: PinMotion,
    list: ReadonlyArray<FeatureLike>,
    key: string,
    from: number | undefined,
  ): Gradual<GlideBuilt> {
    const writer = new SpriteWriter(true);
    const countsOut = new SpriteWriter(true, 16);
    const countsIn = new SpriteWriter(true, 16);
    const splits = new Map<FeatureLike, number | undefined>();
    const sorted = (feature: FeatureLike) =>
      stylesOf(unbadgedStyles(entry.layer, feature)).toSorted(
        (one, other) => zOf(one) - zOf(other),
      );
    for (let index = 0; index < motion.glides.length; index++) {
      if (index % SLICE_ITEMS === SLICE_ITEMS - 1) yield;
      const glide = motion.glides[index];
      if (glide === undefined) continue;
      const [fromX = 0, fromY = 0] = glide.from;
      const [toX = 0, toY = 0] = glide.to;
      const push = (into: SpriteWriter, style: Style) => {
        const image = style.getImage();
        const t = image === null ? undefined : this.#template(image);
        if (t !== undefined) into.push(toX, toY, t, index, fromX, fromY);
      };
      const styles = sorted(glide.feature);
      if (glide.was === undefined || clusterFeatures(glide.feature).length === 1) {
        for (const style of styles) push(writer, style);
        if (glide.was && clusterFeatures(glide.was).length > 1 && !splits.has(glide.was))
          splits.set(glide.was, index);
        continue;
      }
      splits.set(glide.was, undefined);
      const was = sorted(glide.was).filter(carriesCount);
      const counts = styles.filter(carriesCount);
      const changed = was.length !== counts.length || counts.some((style, at) => style !== was[at]);
      for (const style of styles) push(changed && carriesCount(style) ? countsIn : writer, style);
      if (changed) for (const style of was) push(countsOut, style);
    }
    // When only singles remain, fade one count at the split instead of duplicating it on every pin.
    let visited = 0;
    for (const [group, index] of splits) {
      if (++visited % SLICE_ITEMS === 0) yield;
      if (index === undefined) continue;
      const glide = motion.glides[index];
      if (glide === undefined) continue;
      const [x = 0, y = 0] = glide.from;
      for (const style of sorted(group)) {
        if (!carriesCount(style)) continue;
        const image = style.getImage();
        const t = image === null ? undefined : this.#template(image);
        if (t !== undefined) countsOut.push(x, y, t, index, x, y);
      }
    }
    const flags = padded(list.length);
    for (let index = 0; index < list.length; index++) {
      if (index % SLICE_ITEMS === SLICE_ITEMS - 1) yield;
      const cluster = list[index];
      if (cluster !== undefined && motion.hidden.has(cluster)) flags[index] = MASK_GLIDE;
    }
    const bytes = writer.bytes();
    const made: GlideBuilt = {
      glides: motion.glides,
      key,
      epoch: entry.cluster.listEpoch,
      list,
      from,
      buffer: this.#upload("glide", bytes, writer.count),
      flags,
      badges: undefined,
      countsOut:
        countsOut.count === 0
          ? undefined
          : this.#upload("glide", countsOut.bytes(), countsOut.count),
      countsIn:
        countsIn.count === 0 ? undefined : this.#upload("glide", countsIn.bytes(), countsIn.count),
    };
    entry.glides.set(motion.glides, made);
    return made;
  }

  // OpenLayers' order within a layer: the style z-index buckets, within each the clusters in draw
  // order and each cluster's styles in turn. Each sprite carries its cluster's index for the mask.
  *#makeList(entry: Entry, list: ReadonlyArray<FeatureLike>): Gradual<Made> {
    const { layer } = entry;
    // The time spent making it, without the idle waits between slices.
    let resumed = GL_DIAGNOSTICS ? performance.now() : 0;
    let spent = 0;
    const stamp = `${layerLookVersion(layer)}|${i18next.language}`;
    const buckets = new Map<number, SpriteWriter>();
    for (let owner = 0; owner < list.length; owner++) {
      if (owner % SLICE_ITEMS === SLICE_ITEMS - 1) {
        if (GL_DIAGNOSTICS) spent += performance.now() - resumed;
        yield;
        resumed = GL_DIAGNOSTICS ? performance.now() : 0;
      }
      const feature = list[owner];
      if (feature === undefined) continue;
      let styles = this.#styles.get(feature);
      if (styles?.stamp !== stamp) {
        styles = { stamp, styles: stylesOf(unbadgedStyles(layer, feature)) };
        this.#styles.set(feature, styles);
      }
      for (const style of styles.styles) {
        const image = style.getImage();
        const geometry = style.getGeometryFunction()(feature);
        if (image === null || !(geometry instanceof Point)) continue;
        const t = this.#template(image);
        if (t === undefined) continue;
        const z = zOf(style);
        let bucket = buckets.get(z);
        if (bucket === undefined) {
          bucket = new SpriteWriter(false, 256);
          buckets.set(z, bucket);
        }
        const flat = geometry.getFlatCoordinates();
        bucket.push(flat[0] ?? 0, flat[1] ?? 0, t, owner);
      }
    }
    const made = joined(buckets);
    if (GL_DIAGNOSTICS) this.#listsMade += 1;
    if (GL_DIAGNOSTICS) this.#listMs += spent + performance.now() - resumed;
    return made;
  }

  #hover(entry: Entry, hovered: FeatureLike, key: string): Small | undefined {
    if (entry.hover?.of === hovered && entry.hover.key === key) return entry.hover;
    if (entry.hover !== undefined) this.#free(entry.hover.buffer);
    entry.hover = undefined;
    const at = pointOf(hovered);
    if (at === undefined) return undefined;
    const writer = new SpriteWriter(false, 4);
    const styles = stylesOf(hoverStyles(entry.layer, hovered)).toSorted(
      (one, other) => zOf(one) - zOf(other),
    );
    for (const style of styles) {
      const image = style.getImage();
      const t = image === null ? undefined : this.#template(image);
      if (t !== undefined) writer.push(at[0], at[1], t, 0);
    }
    const bytes = writer.bytes();
    entry.hover = {
      of: hovered,
      key,
      buffer: this.#upload("static", bytes, writer.count),
    };
    return entry.hover;
  }

  // A spread's leader lines and dots, under the layer's pins (features.ts spreadPins).
  #leaders(entry: Entry, key: string, resolution: number): Small | undefined {
    const leaders = spreadLeaders(entry.layer);
    if (leaders.size === 0) {
      if (entry.lines !== undefined) this.#free(entry.lines.buffer);
      entry.lines = undefined;
      return undefined;
    }
    const full = `${key}|${resolution}`;
    if (entry.lines?.of === leaders && entry.lines.key === full) return entry.lines;
    if (entry.lines !== undefined) this.#free(entry.lines.buffer);
    const writer = new LineWriter();
    const pr = this.#pixelRatio;
    // OpenLayers draws a z-index's circles before its lines, so the lines cross the dots.
    for (const circles of [true, false])
      for (const [stand, styles] of leaders) {
        for (const style of styles) {
          const geometry = style.getGeometryFunction()(stand);
          const stroke = style.getStroke();
          const fill = style.getFill();
          if (!circles && geometry instanceof LineString && stroke !== null) {
            const colour = premultiplied(stroke.getColor());
            const half = ((stroke.getWidth() ?? 1) * pr) / 2;
            const flat = geometry.getFlatCoordinates();
            for (let i = 0; i + 3 < flat.length; i += 2)
              writer.push(
                flat[i] ?? 0,
                flat[i + 1] ?? 0,
                flat[i + 2] ?? 0,
                flat[i + 3] ?? 0,
                half,
                colour,
              );
          } else if (circles && geometry instanceof Circle) {
            const [x = 0, y = 0] = geometry.getCenter();
            const radius = (geometry.getRadius() / resolution) * pr;
            const width = (stroke?.getWidth() ?? 0) * pr;
            if (stroke !== null)
              writer.push(x, y, x, y, radius + width / 2, premultiplied(stroke.getColor()));
            if (fill !== null)
              writer.push(x, y, x, y, radius - width / 2, premultiplied(fill.getColor()));
          }
        }
      }
    entry.lines = {
      of: leaders,
      key: full,
      buffer: this.#upload("line", writer.bytes(), writer.count),
    };
    return entry.lines;
  }

  #template(image: ImageStyle): Template | undefined {
    return this.#templates.of(image);
  }

  // At rest, the steps a zoom reaches next are grouped and put on the graphics card in idle time,
  // nearest first, then the glides from this step to those within an octave (docs/performance.md).
  #signature(map: OlMap): string {
    const view = map.getView();
    return [
      view.getMinResolution(),
      view.getMaxResolution(),
      this.#backend.generation,
      this.#atlas.generation,
      ...[...this.#entries.values()].map(
        (entry) =>
          `${entry.cluster.currentKey()}|${this.#key(entry.layer)}|${entry.cluster.listEpoch}`,
      ),
    ].join(";");
  }

  #aheadAtRest(map: OlMap): void {
    const view = map.getView();
    const signature = this.#signature(map);
    if (this.#ahead?.signature === signature) return;
    this.#ahead?.cancel();
    const jobs = this.#jobs(map);
    let job: Gradual<void> | undefined;
    const ahead = { signature, cancel: () => {} };
    const slice = (left: () => number) => {
      const start = GL_DIAGNOSTICS ? performance.now() : 0;
      try {
        if (signature !== this.#signature(map)) {
          this.#cancelAhead();
          return;
        }
        // A gesture's frames come first: the work waits until the view rests again.
        while (left() > 0 && !view.getAnimating() && !view.getInteracting()) {
          if (job === undefined) {
            const next = jobs.next();
            if (next.done === true) return;
            job = next.value();
          }
          if (job.next().done === true) job = undefined;
          if (this.#atlas.full) {
            // A speculative step must not force a repack on every frame at rest.
            this.#atlas.full = false;
            return;
          }
        }
        ahead.cancel = whenIdle(slice);
      } finally {
        if (GL_DIAGNOSTICS) this.#aheadMs += performance.now() - start;
      }
    };
    ahead.cancel = whenIdle(slice);
    this.#ahead = ahead;
  }

  *#jobs(map: OlMap): Generator<() => Gradual<void>, void, void> {
    const view = map.getView();
    const finest = view.getMinResolution();
    const coarsest = view.getMaxResolution();
    const plans = [...this.#entries.values()].map((entry) => {
      const current = entry.cluster.currentKey();
      const ladder = entry.cluster.ladder(finest, coarsest);
      const near = ladder.toSorted(
        (one, other) => distance(one, current) - distance(other, current),
      );
      return { entry, current, near };
    });
    const longest = Math.max(0, ...plans.map((plan) => plan.near.length));
    const within = (step: number, current: number | undefined) =>
      distance(step, current) <= AHEAD_OCTAVES + 1e-9;
    // The steps within an octave, then the glides from the step drawn now, then the steps beyond.
    for (let rank = 0; rank < longest; rank++)
      for (const { entry, current, near } of plans) {
        const step = near[rank];
        if (step !== undefined && within(step, current))
          yield () => this.#prepareStep(entry, step, current);
      }
    for (const { entry, current, near } of plans)
      for (const step of near)
        if (current !== undefined && step !== current && within(step, current))
          yield () => this.#prepareGlide(entry, current, step);
    for (let rank = 0; rank < longest; rank++)
      for (const { entry, current, near } of plans) {
        const step = near[rank];
        if (step !== undefined && !within(step, current))
          yield () => this.#prepareStep(entry, step, current);
      }
    // A second notch can land before the map rests: glides from the neighbouring steps too.
    for (const { entry, current, near } of plans)
      for (const from of near.slice(1, 3))
        for (const step of near)
          if (step !== from && within(step, from) && within(from, current))
            yield () => this.#prepareGlide(entry, from, step);
  }

  *#prepareStep(entry: Entry, step: number, current: number | undefined): Gradual<void> {
    const epoch = entry.cluster.listEpoch;
    const list = yield* entry.cluster.stepGradually(step);
    const key = this.#key(entry.layer);
    if (this.#usable(entry, entry.built.get(list), key)) return;
    const made = yield* this.#makeList(entry, list);
    if (this.#atlas.full || key !== this.#key(entry.layer) || epoch !== entry.cluster.listEpoch)
      return;
    if (this.#usable(entry, entry.built.get(list), key)) return;
    const old = entry.built.get(list);
    if (old !== undefined) {
      this.#drop(old);
      entry.built.delete(list);
    }
    if (!this.#trim(made.bytes.byteLength, distance(step, current))) return;
    const built: Built = {
      list,
      key,
      epoch,
      step,
      buffer: this.#upload("static", made.bytes, made.count),
      ranges: made.ranges,
      indoor: undefined,
      badges: undefined,
    };
    entry.built.set(list, built);
    this.#listBadges(entry, built);
    this.#trim();
  }

  *#prepareGlide(entry: Entry, from: number, to: number): Gradual<void> {
    const epoch = entry.cluster.listEpoch;
    const motion = yield* entry.cluster.glideGradually(from, to);
    if (motion === undefined || epoch !== entry.cluster.listEpoch) return;
    const list = yield* entry.cluster.stepGradually(to);
    const key = this.#key(entry.layer);
    const known = entry.glides.get(motion.glides);
    if (known !== undefined && known.key === key && known.list === list) return;
    if (known !== undefined) {
      this.#drop(known);
      entry.glides.delete(motion.glides);
    }
    const made = yield* this.#makeGlide(entry, motion, list, key, from);
    if (this.#atlas.full || epoch !== entry.cluster.listEpoch || key !== this.#key(entry.layer)) {
      this.#drop(made);
      entry.glides.delete(motion.glides);
    }
    this.#trim();
  }

  // Frees the buffers farthest from what each layer draws now until the budget has room for work
  // at `reach` octaves; false when everything kept is nearer.
  #trim(incoming = 0, reach = -1): boolean {
    for (;;) {
      if (this.#bytes + incoming <= BUDGET_BYTES) return true;
      let worst: { entry: Entry; built?: Built; glide?: GlideBuilt; far: number } | undefined;
      for (const each of this.#entries.values()) {
        const current = each.cluster.currentKey();
        for (const built of each.built.values()) {
          if (built === each.shown) continue;
          // Another pin set's lists go before any of the current one's.
          const other = built.epoch === each.cluster.listEpoch ? 0 : OTHER_SET;
          const far = distance(built.step, current) + other;
          if (worst === undefined || far > worst.far) worst = { entry: each, built, far };
        }
        for (const glide of each.glides.values()) {
          if (glide === each.gliding) continue;
          const other = glide.epoch === each.cluster.listEpoch ? 0 : OTHER_SET;
          const far = (glide.from === current ? 0.5 : distance(glide.from, current) + 1) + other;
          if (worst === undefined || far > worst.far) worst = { entry: each, glide, far };
        }
      }
      if (worst === undefined || worst.far <= reach) return false;
      if (worst.built !== undefined) {
        this.#drop(worst.built);
        worst.entry.built.delete(worst.built.list);
      } else if (worst.glide !== undefined) {
        this.#drop(worst.glide);
        worst.entry.glides.delete(worst.glide.glides);
      }
    }
  }

  #release(): void {
    this.#cancelAhead();
    this.#plans.release();
    for (const entry of [...this.#entries.values()]) this.#forget(entry);
    this.#names.dispose();
    this.#removeProbes?.();
    this.#templates.release();
    this.#backend.dispose();
  }

  override disposeInternal(): void {
    if (!this.#failed) this.#release();
    super.disposeInternal();
  }
}

function fadeFlag(cluster: FeatureLike, entering: Entering): number {
  const members = clusterFeatures(cluster);
  if (!members.length) return 0;
  let since = entering.at;
  for (const member of members) {
    const at = entering.pins.get(member);
    if (at === undefined) return 0;
    since = Math.min(since, at);
  }
  return MASK_FADE + Math.floor(((entering.at - since) / ENTER_FADE_MS) * (MASK_GLIDE - MASK_FADE));
}

// Buckets by style z-index, lowest first, as one buffer and its runs.
function joined(buckets: ReadonlyMap<number, SpriteWriter>): Made {
  const zs = [...buckets.keys()].toSorted((one, other) => one - other);
  const ranges: Array<Range> = [];
  let first = 0;
  for (const z of zs) {
    const count = buckets.get(z)?.count ?? 0;
    ranges.push({ z, first, count });
    first += count;
  }
  const [only] = zs;
  const single = only === undefined ? undefined : buckets.get(only);
  if (zs.length <= 1)
    return { bytes: single?.bytes() ?? new Uint8Array(), count: single?.count ?? 0, ranges };
  const all = new SpriteWriter(false, 1);
  for (const z of zs) {
    const bucket = buckets.get(z);
    if (bucket !== undefined) all.append(bucket);
  }
  return { bytes: all.bytes(), count: all.count, ranges };
}

function premultiplied(colour: unknown): [number, number, number, number] {
  const [r = 0, g = 0, b = 0, a = 1] =
    typeof colour === "string" || Array.isArray(colour) ? asArray(colour as string) : [0, 0, 0, 1];
  return [(r / 255) * a, (g / 255) * a, (b / 255) * a, a];
}
