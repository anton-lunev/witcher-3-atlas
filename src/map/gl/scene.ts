import i18next from "i18next";
import { asArray } from "ol/color";
import type { FeatureLike } from "ol/Feature";
import Circle from "ol/geom/Circle";
import LineString from "ol/geom/LineString";
import Point from "ol/geom/Point";
import ImageState from "ol/ImageState";
import type BaseLayer from "ol/layer/Base";
import Layer, { inView, type State } from "ol/layer/Layer";
import type OlMap from "ol/Map";
import type { FrameState } from "ol/Map";
import type ImageStyle from "ol/style/Image";
import type Style from "ol/style/Style";
import ViewHint from "ol/ViewHint";
import { markMilestone } from "../../lib/milestones.ts";
import {
  baseStyles,
  clusterFeatures,
  drawnClusters,
  frameGlides,
  hoverStyles,
  layerLookVersion,
  layerHovered,
  pinArtEpoch,
  pinClusterSource,
  type PinClusterSource,
  spreadLeaders,
  PIN_RENDER_BUFFER,
} from "../features.ts";
import { drain, type Gradual, SLICE_ITEMS } from "../gradual.ts";
import { GL_PIN_LAYER_Z, HIGHLIGHT_PIN_LAYER_Z, PIN_OVERLAY } from "../layer-order.ts";
import { glideProgress, type PinMotion } from "../pin-motion.ts";
import { GL_DRAWS_NAMES, GL_DRAWS_PINS, ZoomFrozenLayer } from "../zoom-frozen-layer.ts";
import { Atlas, type ImageSource } from "./atlas.ts";
import {
  type Draw,
  type GpuBuffer,
  type GpuMask,
  MASK_GLIDE,
  MASK_HIDDEN,
  MASK_WIDTH,
  type SpriteBackend,
  type ViewUniforms,
} from "./backend.ts";
import { whenIdle } from "./idle.ts";
import { GlNames } from "./names.ts";
import {
  LineWriter,
  readSprites,
  type SpriteAt,
  SpriteWriter,
  type Template,
} from "./instances.ts";
import { WebGl2Backend } from "./webgl2.ts";

// docs/performance.md, GL renderer: the instance buffers kept on the graphics card for steps and
// glides other than the ones drawn now. Measured on Velen·Novigrad, every pin shown, 2026-12-14.
export const BUDGET_BYTES = 48 * 1024 * 1024;
// Octaves added to a kept buffer's distance when it belongs to a pin set not drawn now.
const OTHER_SET = 100;
// Steps and glide plans are prepared ahead within this many octaves of the step drawn now: one
// zoom button press, or a few wheel notches.
const AHEAD_OCTAVES = 1;

type PinLayer = ZoomFrozenLayer<FeatureLike>;
type Glides = PinMotion["glides"];

interface Built {
  readonly list: ReadonlyArray<FeatureLike>;
  readonly key: string;
  readonly epoch: number;
  // The step key it was made for ahead of time; undefined for a list made live.
  readonly step: number | undefined;
  readonly buffer: GpuBuffer;
  readonly sprites: ReadonlyArray<SpriteAt> | undefined;
}

interface GlideBuilt {
  readonly glides: Glides;
  readonly key: string;
  readonly epoch: number;
  readonly list: ReadonlyArray<FeatureLike>;
  readonly from: number | undefined;
  readonly buffer: GpuBuffer;
  // One byte per owner of `list`: MASK_GLIDE for the clusters that show once the glide lands.
  readonly flags: Uint8Array;
  readonly sprites: ReadonlyArray<SpriteAt> | undefined;
}

interface Small {
  readonly of: unknown;
  readonly key: string;
  readonly buffer: GpuBuffer;
  readonly sprites: ReadonlyArray<SpriteAt> | undefined;
}

interface Entry {
  readonly layer: PinLayer;
  readonly cluster: PinClusterSource;
  readonly built: Map<ReadonlyArray<FeatureLike>, Built>;
  readonly glides: Map<Glides, GlideBuilt>;
  mask: GpuMask;
  masked: { list: unknown; glides: unknown; hovered: unknown } | undefined;
  hover: Small | undefined;
  lines: Small | undefined;
  // What the last frame drew, which eviction keeps.
  shown: Built | undefined;
  gliding: GlideBuilt | undefined;
}

interface Made {
  readonly bytes: Uint8Array;
  readonly count: number;
}

export interface GlStats {
  // Bytes of instance data on the graphics card.
  readonly bytes: number;
  readonly pages: number;
  readonly resets: number;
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

interface PopInFrame {
  readonly time: number;
  readonly sprites: Array<{ x: number; y: number; w: number; h: number }>;
  readonly tiles: Array<unknown>;
  readonly width: number;
  readonly height: number;
}

const popInFrames = (): Array<PopInFrame> | undefined => {
  const state: unknown = Reflect.get(window, "__atlasPopIn");
  if (typeof state !== "object" || state === null) return undefined;
  const frames: unknown = Reflect.get(state, "frames");
  return Array.isArray(frames) ? (frames as Array<PopInFrame>) : undefined;
};

// One canvas keeps every pin layer in the same frame during a throw (docs/ui.md 7.2).
export class GlPinsLayer extends Layer {
  readonly #backend: SpriteBackend;
  readonly #atlas: Atlas;
  readonly #entries = new Map<BaseLayer, Entry>();
  readonly #templates = new WeakMap<ImageStyle, { t: Template; at: string }>();
  readonly #styles = new WeakMap<FeatureLike, { stamp: string; styles: ReadonlyArray<Style> }>();
  readonly #waiting = new Map<ImageStyle, () => void>();
  #failed = false;
  // Kept only for the perf harness's pop-in counter.
  readonly #probe = Reflect.has(window, "__atlasPopIn");
  #pixelRatio = 1;
  #bytes = 0;
  #loads = 0;
  #resets = 0;
  #drawn = false;
  #ahead: { readonly signature: string; cancel: () => void } | undefined;
  readonly #names: GlNames;
  #nameOverflow = false;
  #repackingNames = false;
  readonly #nameBoxes = () => this.#names.boxes();

  constructor() {
    super({ zIndex: GL_PIN_LAYER_Z, properties: { overlay: "gl-pins" } });
    this.#backend = new WebGl2Backend(
      () => this.#lost(),
      () => this.#restored(),
    );
    this.#atlas = new Atlas(this.#backend);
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
      probe: this.#probe,
    });
    // The perf harness's screenshots (tools/perf/gl-shots.ts) hover and click pins it lists and
    // read what the layer keeps on the card.
    if (Reflect.has(window, "__atlasPinsProbe"))
      Reflect.set(window, "__atlasPinsProbe", () => this.#spots());
    if (Reflect.has(window, "__atlasNamesProbe"))
      Reflect.set(window, "__atlasNamesProbe", this.#nameBoxes);
    if (Reflect.has(window, "__atlasGlStats"))
      Reflect.set(window, "__atlasGlStats", () => this.stats());
  }

  #spots(): Array<{ x: number; y: number; count: number; mixed: boolean }> {
    const map = this.getMapInternal();
    if (map === null) return [];
    return [...this.#entries.values()].flatMap((entry) =>
      (entry.shown?.list ?? []).flatMap((cluster) => {
        const at = pointOf(cluster);
        const pixel = at === undefined ? null : map.getPixelFromCoordinate([at[0], at[1]]);
        const [x, y] = pixel ?? [];
        return x === undefined || y === undefined
          ? []
          : [
              {
                x,
                y,
                count: clusterFeatures(cluster).length,
                mixed: new Set(clusterFeatures(cluster).map((pin) => pin.pinType)).size > 1,
              },
            ];
      }),
    );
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

  stats(): GlStats {
    return {
      bytes: this.#bytes,
      pages: this.#atlas.pages,
      resets: this.#resets,
      layers: [...this.#entries.values()].map((entry) => ({
        steps: [...entry.built.values()]
          .flatMap((built) =>
            built.step === undefined || built.epoch !== entry.cluster.listEpoch ? [] : [built.step],
          )
          .toSorted((one, other) => one - other),
        others: [...entry.built.values()].filter(
          (built) => built.step !== undefined && built.epoch !== entry.cluster.listEpoch,
        ).length,
        live: [...entry.built.values()].filter((built) => built.step === undefined).length,
        glides: entry.glides.size,
        version: layerLookVersion(entry.layer),
        epoch: entry.cluster.listEpoch,
      })),
    };
  }

  // Runs the work ahead to its end now; for tests.
  flushAhead(): void {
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
  }

  override render(frameState: FrameState | null): HTMLElement | null {
    const map = this.getMapInternal();
    if (frameState === null || map === null || this.#failed) return null;
    if (this.#backend.isLost()) {
      map.set(GL_DRAWS_PINS, false);
      map.set(GL_DRAWS_NAMES, false);
      return null;
    }
    this.#pixelRatio = frameState.pixelRatio;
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
    const nameSprites = new Map<GpuBuffer, ReadonlyArray<SpriteAt> | undefined>();
    if (map.get(GL_DRAWS_NAMES) === true)
      this.#names.frame(map, frameState, moving, draws, nameSprites);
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
      this.#backend.draw(view, draws);
    } catch {
      return this.#fallback();
    }
    if (this.#probe) this.#probeFrame(view, draws, nameSprites);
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
        hover: undefined,
        lines: undefined,
        shown: undefined,
        gliding: undefined,
      };
      this.#entries.set(layer, entry);
    }
    return entry;
  }

  #forget(entry: Entry): void {
    for (const built of entry.built.values()) this.#free(built.buffer);
    for (const glide of entry.glides.values()) this.#free(glide.buffer);
    if (entry.hover !== undefined) this.#free(entry.hover.buffer);
    if (entry.lines !== undefined) this.#free(entry.lines.buffer);
    this.#backend.deleteMask(entry.mask);
    this.#entries.delete(entry.layer);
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
    this.#resets += 1;
    this.#backend.clearPages();
    for (const entry of [...this.#entries.values()]) this.#forget(entry);
    this.#names.reset();
    this.#atlas.reset();
  }

  #templateKey(): string {
    return `${this.#atlas.generation}|${this.#backend.generation}|${pinArtEpoch()}|${this.#pixelRatio}`;
  }

  // What a list's buffer depends on besides the list: the styles, the art and the atlas.
  #key(layer: PinLayer): string {
    return `${layerLookVersion(layer)}|${i18next.language}|${pinArtEpoch()}|${this.#atlas.generation}|${this.#backend.generation}|${this.#pixelRatio}|${this.#loads}`;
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
      if (built !== undefined) this.#free(built.buffer);
      const made = drain(this.#makeList(entry, list));
      built = {
        list,
        key,
        epoch: entry.cluster.listEpoch,
        step: entry.cluster.keptKey(list),
        buffer: this.#upload("static", made.bytes, made.count),
        sprites: this.#probe ? readSprites(made.bytes, false) : undefined,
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
          this.#free(each.buffer);
          entry.built.delete(other);
        }
      for (const [glides, each] of entry.glides)
        if (
          each.key !== key ||
          !entry.cluster.keeps(each.epoch) ||
          (each.from === undefined && each.list !== list)
        ) {
          this.#free(each.buffer);
          entry.glides.delete(glides);
        }
    }
    entry.shown = built;
    const glide = motion === undefined ? undefined : this.#glideFor(entry, motion, list, key);
    entry.gliding = glide;
    const hovered = layerHovered(layer);
    const at = hovered === undefined ? -1 : list.indexOf(hovered);
    const masked = glide !== undefined || at >= 0;
    const known = entry.masked;
    if (
      masked &&
      (known?.list !== list || known.glides !== glide?.glides || known.hovered !== hovered)
    ) {
      let flags = glide?.flags;
      if (at >= 0) {
        flags = flags === undefined ? padded(list.length) : flags.slice();
        flags[at] = MASK_HIDDEN;
      }
      this.#backend.writeMask(entry.mask, flags ?? padded(list.length));
      entry.masked = { list, glides: glide?.glides, hovered };
    }
    const t = motion === undefined ? 1 : glideProgress(motion, frameState.time);
    const opacity = state.opacity;
    const composite = opacity === 1 ? undefined : entry;
    const lines = this.#leaders(entry, key, frameState.viewState.resolution);
    if (lines !== undefined)
      draws.push({ buffer: lines.buffer, t: 1, opacity, composite, snap: false });
    draws.push({
      buffer: built.buffer,
      t: 1,
      opacity,
      composite,
      snap: !moving,
      mask: masked ? entry.mask : undefined,
      glideHides: glide !== undefined && t < 1,
    });
    const hover =
      at >= 0 && hovered !== undefined && !motion?.hidden.has(hovered)
        ? this.#hover(entry, hovered, key)
        : undefined;
    if (hover === undefined && entry.hover !== undefined) {
      this.#free(entry.hover.buffer);
      entry.hover = undefined;
    }
    if (hover !== undefined)
      draws.push({ buffer: hover.buffer, t: 1, opacity, composite, snap: !moving });
    if (glide !== undefined && t < 1) draws.push({ buffer: glide.buffer, t, opacity, snap: false });
    return built.buffer.count;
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
      this.#free(known.buffer);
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
    for (let index = 0; index < motion.glides.length; index++) {
      if (index % SLICE_ITEMS === SLICE_ITEMS - 1) yield;
      const glide = motion.glides[index];
      if (glide === undefined) continue;
      const [fromX = 0, fromY = 0] = glide.from;
      const [toX = 0, toY = 0] = glide.to;
      const styles = stylesOf(baseStyles(entry.layer, glide.feature)).toSorted(
        (one, other) => zOf(one) - zOf(other),
      );
      for (const style of styles) {
        const image = style.getImage();
        const t = image === null ? undefined : this.#template(image);
        if (t !== undefined) writer.push(toX, toY, t, 0, fromX, fromY);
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
      sprites: this.#probe ? readSprites(bytes, true) : undefined,
    };
    entry.glides.set(motion.glides, made);
    return made;
  }

  // OpenLayers' order within a layer: the style z-index buckets, within each the clusters in draw
  // order and each cluster's styles in turn. Each sprite carries its cluster's index for the mask.
  *#makeList(entry: Entry, list: ReadonlyArray<FeatureLike>): Gradual<Made> {
    const { layer } = entry;
    const stamp = `${layerLookVersion(layer)}|${i18next.language}|${pinArtEpoch()}`;
    const buckets = new Map<number, SpriteWriter>();
    for (let owner = 0; owner < list.length; owner++) {
      if (owner % SLICE_ITEMS === SLICE_ITEMS - 1) yield;
      const feature = list[owner];
      if (feature === undefined) continue;
      let styles = this.#styles.get(feature);
      if (styles?.stamp !== stamp) {
        styles = { stamp, styles: stylesOf(baseStyles(layer, feature)) };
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
    const zs = [...buckets.keys()].toSorted((one, other) => one - other);
    const first = buckets.get(zs[0] ?? 0);
    if (zs.length <= 1)
      return { bytes: first?.bytes() ?? new Uint8Array(), count: first?.count ?? 0 };
    const all = new SpriteWriter(false, 1);
    for (const z of zs) {
      const bucket = buckets.get(z);
      if (bucket !== undefined) all.append(bucket);
    }
    return { bytes: all.bytes(), count: all.count };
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
      sprites: this.#probe ? readSprites(bytes, false) : undefined,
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
      sprites: undefined,
    };
    return entry.lines;
  }

  // As OpenLayers' Executor draws an image style (pin-motion.ts extractBlits), in device px.
  #template(image: ImageStyle): Template | undefined {
    const at = this.#templateKey();
    const known = this.#templates.get(image);
    if (known?.at === at) return known.t;
    if (image.getImageState() === ImageState.ERROR) return undefined;
    if (image.getImageState() !== ImageState.LOADED) {
      if (!this.#waiting.has(image)) {
        const loaded = () => {
          if (image.getImageState() === ImageState.LOADING) return;
          image.unlistenImageChange(loaded);
          this.#waiting.delete(image);
          this.#loads += 1;
          this.changed();
        };
        this.#waiting.set(image, loaded);
        image.listenImageChange(loaded);
        image.load();
      }
      return undefined;
    }
    const pr = this.#pixelRatio;
    const source = image.getImage(pr) as ImageSource;
    const ratio = image.getPixelRatio(pr);
    const [scaleX = 1, scaleY = 1] = image.getScaleArray();
    const [sizeX = 0, sizeY = 0] = image.getSize() ?? [];
    const [anchorX = 0, anchorY = 0] = image.getAnchor() ?? [];
    const [originX = 0, originY = 0] = image.getOrigin() ?? [];
    const sx = (scaleX * pr) / ratio;
    const sy = (scaleY * pr) / ratio;
    const w = sizeX * ratio;
    const h = sizeY * ratio;
    const width = Math.round(w * sx);
    const height = Math.round(h * sy);
    const slot = this.#atlas.slot(source, [originX, originY, w, h], width, height, pinArtEpoch());
    if (slot === undefined) return undefined;
    const t: Template = {
      left: -anchorX * ratio * sx,
      top: -anchorY * ratio * sy,
      width,
      height,
      page: slot.page,
      x: slot.x,
      y: slot.y,
      opacity: image.getOpacity(),
    };
    this.#templates.set(image, { t, at });
    return t;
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
      this.#free(old.buffer);
      entry.built.delete(list);
    }
    if (!this.#trim(made.bytes.byteLength, distance(step, current))) return;
    entry.built.set(list, {
      list,
      key,
      epoch,
      step,
      buffer: this.#upload("static", made.bytes, made.count),
      sprites: this.#probe ? readSprites(made.bytes, false) : undefined,
    });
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
      this.#free(known.buffer);
      entry.glides.delete(motion.glides);
    }
    const made = yield* this.#makeGlide(entry, motion, list, key, from);
    if (this.#atlas.full || epoch !== entry.cluster.listEpoch || key !== this.#key(entry.layer)) {
      this.#free(made.buffer);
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
        this.#free(worst.built.buffer);
        worst.entry.built.delete(worst.built.list);
      } else if (worst.glide !== undefined) {
        this.#free(worst.glide.buffer);
        worst.entry.glides.delete(worst.glide.glides);
      }
    }
  }

  // The perf harness's pop-in counter reads drawImage calls; the GL layer reports its sprites.
  #probeFrame(
    view: ViewUniforms,
    draws: ReadonlyArray<Draw>,
    names: ReadonlyMap<GpuBuffer, ReadonlyArray<SpriteAt> | undefined>,
  ): void {
    const frames = popInFrames();
    if (frames === undefined) return;
    const now = document.timeline.currentTime;
    const time = typeof now === "number" ? now : performance.now();
    let frame = frames.at(-1);
    if (frame === undefined || frame.time !== time) {
      frame = { time, sprites: [], tiles: [], width: view.width, height: view.height };
      frames.push(frame);
    }
    const cos = Math.cos(view.rotation);
    const sin = Math.sin(view.rotation);
    const [cx, cy] = view.centre;
    const scale = view.pixelRatio / view.resolution;
    const flagsOf = new Map<GpuMask, Uint8Array | undefined>();
    for (const entry of this.#entries.values()) {
      const glide = entry.gliding;
      const hovered = layerHovered(entry.layer);
      const list = entry.shown?.list;
      const at = hovered === undefined || list === undefined ? -1 : list.indexOf(hovered);
      const flags = glide?.flags.slice() ?? (at >= 0 ? padded(list?.length ?? 0) : undefined);
      if (flags !== undefined && at >= 0) flags[at] = MASK_HIDDEN;
      flagsOf.set(entry.mask, flags);
    }
    const sprites = new Map<GpuBuffer, ReadonlyArray<SpriteAt> | undefined>(names);
    for (const entry of this.#entries.values()) {
      for (const built of entry.built.values()) sprites.set(built.buffer, built.sprites);
      for (const glide of entry.glides.values()) sprites.set(glide.buffer, glide.sprites);
      if (entry.hover !== undefined) sprites.set(entry.hover.buffer, entry.hover.sprites);
    }
    for (const draw of draws) {
      const list = sprites.get(draw.buffer);
      if (list === undefined) continue;
      const flags = draw.mask === undefined ? undefined : flagsOf.get(draw.mask);
      for (const sprite of list) {
        const flag = flags?.[sprite.owner] ?? 0;
        if (flag === MASK_HIDDEN || (flag === MASK_GLIDE && draw.glideHides === true)) continue;
        const x = sprite.fromX + (sprite.x - sprite.fromX) * draw.t;
        const y = sprite.fromY + (sprite.y - sprite.fromY) * draw.t;
        const dx = x - cx;
        const dy = y - cy;
        const px = view.width / 2 + (cos * dx + sin * dy) * scale + sprite.left;
        const py = view.height / 2 - (-sin * dx + cos * dy) * scale + sprite.top;
        const w = sprite.width;
        const h = sprite.height;
        // Only what the canvas path would draw: the view and its render buffer.
        const reach = PIN_RENDER_BUFFER * view.pixelRatio;
        if (
          px + w < -reach ||
          py + h < -reach ||
          px > view.width + reach ||
          py > view.height + reach
        )
          continue;
        if (w > 4 && h > 4 && w <= 96 && h <= 96 && w <= 2.2 * h)
          frame.sprites.push({ x: px + w / 2, y: py + h / 2, w, h });
      }
    }
  }

  #release(): void {
    this.#cancelAhead();
    for (const entry of [...this.#entries.values()]) this.#forget(entry);
    this.#names.dispose();
    if (Reflect.get(window, "__atlasNamesProbe") === this.#nameBoxes)
      Reflect.deleteProperty(window, "__atlasNamesProbe");
    for (const [image, listener] of this.#waiting) image.unlistenImageChange(listener);
    this.#waiting.clear();
    this.#backend.dispose();
  }

  override disposeInternal(): void {
    if (!this.#failed) this.#release();
    super.disposeInternal();
  }
}

function premultiplied(colour: unknown): [number, number, number, number] {
  const [r = 0, g = 0, b = 0, a = 1] =
    typeof colour === "string" || Array.isArray(colour) ? asArray(colour as string) : [0, 0, 0, 1];
  return [(r / 255) * a, (g / 255) * a, (b / 255) * a, a];
}
