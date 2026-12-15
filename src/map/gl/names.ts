import { buffer as bufferExtent, type Extent } from "ol/extent";
import type { FeatureLike } from "ol/Feature";
import Point from "ol/geom/Point";
import { inView, type State } from "ol/layer/Layer";
import type OlMap from "ol/Map";
import type { FrameState } from "ol/Map";
import { unByKey } from "ol/Observable";
import type { EventsKey } from "ol/events";
import RBush from "ol/structs/RBush";
import type ImageStyle from "ol/style/Image";
import type Style from "ol/style/Style";
import type { FeatureId } from "../../data/schema.ts";
import { clusterFeatures, pinsGliding, placeOf } from "../features.ts";
import { drain, type Gradual } from "../gradual.ts";
import { NAME_DECLUTTER } from "../layer-order.ts";
import { prefersReducedMotion } from "../motion.ts";
import { NAME_SCENE, type NameScene, PLACE_LABEL_OVERLAY } from "../place-labels.ts";
import { NAME_KIND } from "../zoom-frozen-layer.ts";
import { type Draw, type GpuBuffer, type GpuMask, MASK_HIDDEN, MASK_WIDTH } from "./backend.ts";
import { whenIdle } from "./idle.ts";
import { readSprites, type SpriteAt, SpriteWriter, type Template } from "./instances.ts";

// docs/ui.md section 7.6: names that come or go when a move comes to rest fade over this long.
export const NAME_FADE_MS = 150;
// Names styled between two yields when the placement runs in idle slices.
const NAME_SLICE = 32;

type Kind = "under" | "over";

interface View {
  readonly resolution: number;
  readonly rotation: number;
  readonly centre: readonly [number, number];
  // Device px.
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
}

// A name as its layer's style draws it: at its pin, its sprite round the pin's spot in device px.
interface Name {
  readonly id: FeatureId;
  readonly pin: FeatureLike;
  readonly kind: Kind;
  readonly x: number;
  readonly y: number;
  readonly image: ImageStyle;
  readonly t: Template;
  // OpenLayers' declutter mode: an ordinary name gives way, a placed one only claims room.
  readonly gives: boolean;
  readonly key: string;
}

interface Styled {
  readonly key: string;
  readonly view: View;
  // Fast-travel names first, then ordinary names in their layer's render order.
  readonly names: ReadonlyArray<Name>;
}

type Fade = "none" | "in" | "out";

interface Group {
  readonly kind: Kind;
  readonly fade: Fade;
  // The frame time the fade began at; set by the first frame that draws it.
  start: number | undefined;
  readonly names: ReadonlyArray<Name>;
  readonly first: number;
  readonly buffer: GpuBuffer;
  readonly sprites: ReadonlyArray<SpriteAt> | undefined;
}

interface Obstacles {
  readonly view: string;
  readonly key: string;
  readonly boxes: ReadonlyArray<Extent>;
}

interface Job {
  readonly key: string;
  readonly work: Gradual<Styled>;
  readonly done: (styled: Styled) => void;
  cancel: () => void;
}

interface Entry {
  readonly scene: NameScene;
  styled: Styled | undefined;
  // The placement drawn now, and the view and obstacles it was decluttered against.
  placed: { readonly key: string; readonly view: View; readonly obstacles: string } | undefined;
  groups: Array<Group>;
  mask: GpuMask;
  masked: string | undefined;
  job: Job | undefined;
  // The resolution whose landing has dropped the names of pins that joined a group.
  landed: number | undefined;
}

export interface NameHost {
  readonly template: (image: ImageStyle) => Template | undefined;
  readonly upload: (bytes: Uint8Array, count: number) => GpuBuffer;
  readonly free: (buffer: GpuBuffer) => void;
  readonly createMask: () => GpuMask;
  readonly writeMask: (mask: GpuMask, flags: Uint8Array) => void;
  readonly deleteMask: (mask: GpuMask) => void;
  // What a template depends on besides its image: the atlas, the context and the pixel ratio.
  readonly templateKey: () => string;
  readonly probe: boolean;
}

const viewKey = (view: View): string =>
  `${view.resolution}|${view.rotation}|${view.centre[0]}|${view.centre[1]}|${view.width}|${view.height}|${view.pixelRatio}`;

const sameSpot = (one: View, other: View): boolean => viewKey(one) === viewKey(other);

// The device px of a world spot, as OpenLayers' render transform and the sprite shader put it.
function toDevice(view: View, x: number, y: number): readonly [number, number] {
  const dx = x - view.centre[0];
  const dy = y - view.centre[1];
  const cos = Math.cos(view.rotation);
  const sin = Math.sin(view.rotation);
  const scale = view.pixelRatio / view.resolution;
  return [
    view.width / 2 + (cos * dx + sin * dy) * scale,
    view.height / 2 - (-sin * dx + cos * dy) * scale,
  ];
}

// OpenLayers' declutter box (Executor calculateImageOrLabelDimensions_): unsnapped, in device px.
function boxOf(view: View, name: Name): Extent {
  const [px, py] = toDevice(view, name.x, name.y);
  const left = px + name.t.left;
  const top = py + name.t.top;
  return [left, top, left + name.t.width, top + name.t.height];
}

const serials = new WeakMap<ImageStyle, number>();
let nextSerial = 0;
const serialOf = (image: ImageStyle): number => {
  let serial = serials.get(image);
  if (serial === undefined) {
    serial = nextSerial++;
    serials.set(image, serial);
  }
  return serial;
};

const alphas = new WeakMap<object, ImageData | null>();
// Whether OpenLayers' hit test finds a drawn label at `x`, `y` CSS px from its box's corner. It
// draws the image snapped to its 1 px hit canvas, whose pixel centre lies half a px into the
// image, so the pixel it reads is ceil(x - 1); at a ratio above 1 that pixel holds k texels.
function inkAt(image: ImageStyle, pixelRatio: number, x: number, y: number, k: number): boolean {
  const source = image.getImage(pixelRatio) as unknown;
  if (!(source instanceof HTMLCanvasElement)) return true;
  let data = alphas.get(source);
  if (data === undefined) {
    data = source.getContext("2d")?.getImageData(0, 0, source.width, source.height) ?? null;
    alphas.set(source, data);
  }
  if (data === null) return true;
  const [originX = 0, originY = 0] = image.getOrigin() ?? [];
  const u = Math.ceil(x - 1);
  const v = Math.ceil(y - 1);
  for (let ty = Math.floor(v * k); ty < Math.max(Math.floor(v * k) + 1, (v + 1) * k); ty++)
    for (let tx = Math.floor(u * k); tx < Math.max(Math.floor(u * k) + 1, (u + 1) * k); tx++) {
      const sx = originX + tx;
      const sy = originY + ty;
      if (sx < 0 || sy < 0 || sx >= data.width || sy >= data.height) continue;
      if ((data.data[(sy * data.width + sx) * 4 + 3] ?? 0) > 0) return true;
    }
  return false;
}

const isNameLayer = (state: State): boolean => state.layer.get("overlay") === PLACE_LABEL_OVERLAY;

// The ordinary and fast-travel place names on the GL layer. Their placement runs once per resting
// view in idle slices, with the name layers' own plan and styles and OpenLayers' declutter rule;
// a moving frame only draws the placement it has. Names a new resting view adds or drops fade.
export class GlNames {
  readonly #host: NameHost;
  readonly #entries = new Map<NameScene, Entry>();
  #map: OlMap | undefined;
  #listener: EventsKey | undefined;
  // OpenLayers' own boxes in the names' overlap group at the last resting frame: the player
  // marker and the hovered or selected name, which stay on its canvas.
  #obstacles: Obstacles | undefined;

  constructor(host: NameHost) {
    this.#host = host;
  }

  // Draws nothing more and forgets every buffer, as when the atlas or the context starts over.
  reset(): void {
    for (const entry of this.#entries.values()) this.#forget(entry);
    this.#entries.clear();
  }

  dispose(): void {
    this.reset();
    if (this.#listener !== undefined) unByKey(this.#listener);
    this.#listener = undefined;
    this.#map = undefined;
  }

  #forget(entry: Entry): void {
    entry.job?.cancel();
    entry.job = undefined;
    for (const group of entry.groups) this.#host.free(group.buffer);
    entry.groups = [];
    entry.placed = undefined;
    entry.styled = undefined;
    entry.masked = undefined;
    this.#host.deleteMask(entry.mask);
  }

  #watch(map: OlMap): void {
    if (this.#map === map) return;
    if (this.#listener !== undefined) unByKey(this.#listener);
    this.#map = map;
    this.#listener = map.on("postrender", ({ frameState }) => this.#readObstacles(frameState));
  }

  #readObstacles(frameState: FrameState | null | undefined): void {
    if (frameState === null || frameState === undefined) return;
    const { viewHints } = frameState;
    if ((viewHints[0] ?? 0) > 0 || (viewHints[1] ?? 0) > 0) return;
    const boxes: Array<Extent> = (frameState.declutter?.[NAME_DECLUTTER]?.all() ?? []).map(
      ({ minX, minY, maxX, maxY }) => [minX, minY, maxX, maxY],
    );
    const key = boxes.map((box) => box.map((edge) => edge.toFixed(2)).join(",")).join(";");
    const view = viewKey(viewOf(frameState));
    if (this.#obstacles?.view === view && this.#obstacles.key === key) return;
    this.#obstacles = { view, key, boxes };
    // A hovered name or the player marker that moved changes which ordinary names give way.
    for (const entry of this.#entries.values()) {
      const styled = entry.styled;
      if (styled === undefined || viewKey(styled.view) !== view) continue;
      if (entry.placed?.key === styled.key && entry.placed.obstacles === key) continue;
      this.#apply(entry, styled, frameState.time);
      this.#map?.render();
    }
  }

  // The draws of every name layer in this frame, after the pins; `moving` while a gesture or an
  // animation runs, when nothing is placed.
  frame(
    map: OlMap,
    frameState: FrameState,
    moving: boolean,
    draws: Array<Draw>,
    sprites: Map<GpuBuffer, ReadonlyArray<SpriteAt> | undefined>,
  ): void {
    this.#watch(map);
    const scenes = new Map<NameScene, { under?: State; over?: State }>();
    for (const state of frameState.layerStatesArray) {
      if (!isNameLayer(state)) continue;
      const scene: unknown = state.layer.get(NAME_SCENE);
      const kind: unknown = state.layer.get(NAME_KIND);
      if (typeof scene !== "object" || scene === null || (kind !== "under" && kind !== "over"))
        continue;
      const found = scenes.get(scene as NameScene) ?? {};
      found[kind] = state;
      scenes.set(scene as NameScene, found);
    }
    for (const [scene, entry] of this.#entries)
      if (!scenes.has(scene)) {
        this.#forget(entry);
        this.#entries.delete(scene);
      }
    const view = viewOf(frameState);
    let fading = false;
    for (const [scene, states] of scenes) {
      const visible = states.over?.visible === true;
      if (visible) scene.frame(frameState);
      let entry = this.#entries.get(scene);
      if (!visible) {
        if (entry !== undefined) {
          this.#forget(entry);
          this.#entries.delete(scene);
        }
        continue;
      }
      if (entry === undefined) {
        entry = {
          scene,
          styled: undefined,
          placed: undefined,
          groups: [],
          mask: this.#host.createMask(),
          masked: undefined,
          job: undefined,
          landed: undefined,
        };
        this.#entries.set(scene, entry);
      }
      if (!moving) this.#atRest(entry, frameState, view, states.under);
      fading = this.#draws(entry, frameState, moving, states, draws, sprites) || fading;
    }
    if (fading) frameState.animate = true;
  }

  #atRest(entry: Entry, frameState: FrameState, view: View, under: State | undefined): void {
    const { scene } = entry;
    // A landing starts fading the names of pins that joined a group, as their glide hides them.
    const placed = entry.placed;
    if (
      placed !== undefined &&
      placed.view.resolution !== view.resolution &&
      entry.landed !== view.resolution
    ) {
      entry.landed = view.resolution;
      this.#dropJoined(entry);
    }
    if (pinsGliding(scene.pins)) return;
    const key = `${viewKey(view)}|${scene.revision()}|${this.#host.templateKey()}`;
    if (entry.styled?.key === key || entry.job?.key === key) return;
    entry.job?.cancel();
    entry.job = undefined;
    const underInView = under !== undefined && inView(under, frameState.viewState);
    const extent = frameState.extent ?? [0, 0, 0, 0];
    const [width = 0, height = 0] = frameState.size;
    const area = bufferExtent(extent, Math.max(width, height) * view.resolution);
    const work = this.#style(scene, view, key, underInView ? area : undefined);
    const done = (styled: Styled) => {
      entry.job = undefined;
      entry.styled = styled;
      this.#apply(entry, styled, undefined);
      this.#map?.render();
    };
    // Planned already for this view (a hover, a source refilled): styled within this frame.
    if (scene.ready(view.resolution)) {
      done(drain(work));
      return;
    }
    const job: Job = { key, work, done, cancel: () => {} };
    const mapView = this.#map?.getView();
    const revision = scene.revision();
    // A gesture's frames come first; a change while the work waits starts it over at rest.
    const slice = (left: () => number) => {
      while (left() > 0) {
        if (mapView?.getAnimating() === true || mapView?.getInteracting() === true) return;
        if (scene.revision() !== revision) return;
        const step = work.next();
        if (step.done === true) {
          done(step.value);
          return;
        }
      }
      job.cancel = whenIdle(slice);
    };
    job.cancel = whenIdle(slice);
    entry.job = job;
  }

  // Each name's style from its layer's style function, as OpenLayers' prepareFrame asks for it.
  *#style(scene: NameScene, view: View, key: string, area: Extent | undefined): Gradual<Styled> {
    yield* scene.prepare(view.resolution);
    const names: Array<Name> = [];
    let count = 0;
    const add = (kind: Kind, pin: FeatureLike, style: Style | void | Array<Style>) => {
      const one = Array.isArray(style) ? style[0] : style;
      const image = one?.getImage();
      const geometry = pin.getGeometry();
      if (image === null || image === undefined || !(geometry instanceof Point)) return;
      const t = this.#host.template(image);
      const place = placeOf(scene.pins, pin);
      if (t === undefined || place === undefined) return;
      const [x = 0, y = 0] = geometry.getFlatCoordinates();
      names.push({
        id: place.feature.id,
        pin,
        kind,
        x,
        y,
        image,
        t,
        gives: (image.getDeclutterMode() ?? "declutter") === "declutter",
        key: `${place.feature.id}|${serialOf(image)}|${x}|${y}`,
      });
    };
    const overStyle = scene.over.getStyleFunction();
    for (const pin of scene.over.getSource()?.getFeatures() ?? []) {
      if (++count % NAME_SLICE === 0) yield;
      add("over", pin, overStyle?.(pin, view.resolution));
    }
    if (area !== undefined) {
      const underStyle = scene.under.getStyleFunction();
      const pins = scene.under.getSource()?.getFeaturesInExtent(area) ?? [];
      const order = scene.under.getRenderOrder();
      if (order !== null && order !== undefined) pins.sort(order);
      for (const pin of pins) {
        if (++count % NAME_SLICE === 0) yield;
        add("under", pin, underStyle?.(pin, view.resolution));
      }
    }
    return { key, view, names };
  }

  // OpenLayers' declutter over the styled names: a placed name claims its box, an ordinary one
  // is drawn only where its box meets no box claimed before (rbush's touching boxes meet).
  #declutter(styled: Styled, obstacles: ReadonlyArray<Extent>): Array<Name> {
    // OpenLayers' RBush keys its values by object.
    const tree = new RBush<object>();
    for (const box of obstacles) tree.insert(box, {});
    const kept: Array<Name> = [];
    for (const name of styled.names) {
      const box = boxOf(styled.view, name);
      if (name.gives && tree.getInExtent(box).length > 0) continue;
      tree.insert(box, name);
      kept.push(name);
    }
    return kept;
  }

  #apply(entry: Entry, styled: Styled, time: number | undefined): void {
    const viewNow = viewKey(styled.view);
    const obstacles = this.#obstacles?.view === viewNow ? this.#obstacles : undefined;
    const names = this.#declutter(styled, obstacles?.boxes ?? []);
    const before = entry.placed;
    const fade =
      before !== undefined && !sameSpot(before.view, styled.view) && !prefersReducedMotion();
    entry.placed = { key: styled.key, view: styled.view, obstacles: obstacles?.key ?? "" };
    const now = new Map(names.map((name) => [name.key, name]));
    const next: Array<{ kind: Kind; fade: Fade; start: number | undefined; names: Array<Name> }> =
      [];
    const into = (kind: Kind, fadeOf: Fade, start: number | undefined, name: Name) => {
      let group = next.find((g) => g.kind === kind && g.fade === fadeOf && g.start === start);
      if (group === undefined) {
        group = { kind, fade: fadeOf, start, names: [] };
        next.push(group);
      }
      group.names.push(name);
    };
    if (!fade) {
      for (const name of names) into(name.kind, "none", undefined, name);
    } else {
      const shown = new Map<string, { group: Group; name: Name }>();
      for (const group of entry.groups)
        for (const name of group.names) shown.set(name.key, { group, name });
      for (const name of names) {
        const was = shown.get(name.key);
        if (was === undefined || was.group.fade === "out") into(name.kind, "in", undefined, name);
        else into(name.kind, was.group.fade, was.group.start, name);
      }
      for (const [key, { group, name }] of shown)
        if (!now.has(key)) into(name.kind, "out", group.fade === "out" ? group.start : time, name);
    }
    this.#regroup(entry, next);
  }

  // Names of pins that are no longer drawn alone fade from the landing on.
  #dropJoined(entry: Entry): void {
    const singles = new Set<FeatureId>();
    for (const cluster of entry.scene.pins.getSource()?.getFeatures() ?? []) {
      const members = clusterFeatures(cluster);
      const [only] = members;
      if (members.length === 1 && only !== undefined) singles.add(only.id);
    }
    const next: Array<{ kind: Kind; fade: Fade; start: number | undefined; names: Array<Name> }> =
      [];
    let dropped = false;
    for (const group of entry.groups) {
      const stay = group.names.filter((name) => group.fade === "out" || singles.has(name.id));
      const go = group.names.filter((name) => group.fade !== "out" && !singles.has(name.id));
      if (stay.length > 0)
        next.push({ kind: group.kind, fade: group.fade, start: group.start, names: stay });
      if (go.length > 0) {
        dropped = true;
        next.push({
          kind: group.kind,
          fade: prefersReducedMotion() ? "none" : "out",
          start: undefined,
          names: prefersReducedMotion() ? [] : go,
        });
      }
    }
    if (dropped) this.#regroup(entry, next);
  }

  #regroup(
    entry: Entry,
    next: ReadonlyArray<{ kind: Kind; fade: Fade; start: number | undefined; names: Array<Name> }>,
  ): void {
    for (const group of entry.groups) this.#host.free(group.buffer);
    // Ordinary names under the fast-travel names, as their layers' z order draws them.
    const ordered = next
      .filter((group) => group.names.length > 0)
      .toSorted((one, other) => Number(one.kind === "over") - Number(other.kind === "over"));
    let first = 0;
    entry.groups = ordered.map((group) => {
      const writer = new SpriteWriter(false, Math.max(1, group.names.length));
      group.names.forEach((name, at) => writer.push(name.x, name.y, name.t, first + at));
      const bytes = writer.bytes();
      const made: Group = {
        kind: group.kind,
        fade: group.fade,
        start: group.start,
        names: group.names,
        first,
        buffer: this.#host.upload(bytes, writer.count),
        sprites: this.#host.probe ? readSprites(bytes, false) : undefined,
      };
      first += group.names.length;
      return made;
    });
    entry.masked = undefined;
  }

  #draws(
    entry: Entry,
    frameState: FrameState,
    moving: boolean,
    states: { under?: State; over?: State },
    draws: Array<Draw>,
    sprites: Map<GpuBuffer, ReadonlyArray<SpriteAt> | undefined>,
  ): boolean {
    // The hovered or selected name is drawn by its own layer over the quest marks.
    const lit = entry.scene.lit.getSource()?.getFeatures() ?? [];
    const signature = lit.map((pin) => placeOf(entry.scene.pins, pin)?.feature.id).join("|");
    const owners = entry.groups.reduce((sum, group) => sum + group.names.length, 0);
    if (entry.masked !== signature) {
      const flags = new Uint8Array(Math.max(1, Math.ceil(owners / MASK_WIDTH)) * MASK_WIDTH);
      const hidden = new Set(lit.map((pin) => placeOf(entry.scene.pins, pin)?.feature.id));
      for (const group of entry.groups)
        group.names.forEach((name, at) => {
          if (hidden.has(name.id)) flags[group.first + at] = MASK_HIDDEN;
        });
      this.#host.writeMask(entry.mask, flags);
      entry.masked = signature;
    }
    let fading = false;
    const time = frameState.time;
    const kept: Array<Group> = [];
    for (const group of entry.groups) {
      const state = group.kind === "over" ? states.over : states.under;
      let alpha = 1;
      if (group.fade !== "none") {
        group.start ??= time;
        const t = Math.min(1, Math.max(0, (time - group.start) / NAME_FADE_MS));
        if (t < 1) fading = true;
        alpha = group.fade === "in" ? t : 1 - t;
        if (group.fade === "out" && t >= 1) {
          this.#host.free(group.buffer);
          continue;
        }
      }
      kept.push(group);
      if (state === undefined || !state.visible) continue;
      draws.push({
        buffer: group.buffer,
        t: 1,
        opacity: state.opacity * alpha,
        snap: !moving,
        mask: entry.mask,
      });
      sprites.set(group.buffer, group.sprites);
    }
    if (kept.length !== entry.groups.length) entry.groups = kept;
    return fading;
  }

  // The topmost name drawn under a CSS px of the map, as OpenLayers' hit test finds a drawn image.
  at(map: OlMap, pixel: ReadonlyArray<number>): FeatureLike | undefined {
    const [px = 0, py = 0] = pixel;
    const ratio = map.getPixelRatio();
    for (const entry of this.#entries.values()) {
      const lit = new Set(
        (entry.scene.lit.getSource()?.getFeatures() ?? []).map(
          (pin) => placeOf(entry.scene.pins, pin)?.feature.id,
        ),
      );
      const shown = entry.groups.filter((group) => group.fade !== "out");
      for (const kind of ["over", "under"] as const)
        for (const group of shown.toReversed()) {
          if (group.kind !== kind) continue;
          for (const name of group.names.toReversed()) {
            if (lit.has(name.id)) continue;
            const spot = map.getPixelFromCoordinate([name.x, name.y]);
            const [x = 0, y = 0] = spot ?? [];
            const left = x + name.t.left / ratio;
            const top = y + name.t.top / ratio;
            const width = name.t.width / ratio;
            const height = name.t.height / ratio;
            if (px < left || py < top || px >= left + width || py >= top + height) continue;
            // Texels of the raster per CSS px of the box.
            const [crop = 0] = name.image.getSize() ?? [];
            const k = (crop * name.image.getPixelRatio(ratio)) / width;
            if (inkAt(name.image, ratio, px - left, py - top, k)) return name.pin;
          }
        }
    }
    return undefined;
  }

  // The names drawn now and not fading out, with their kind; for tests and the perf harness.
  shown(): ReadonlyArray<{
    readonly id: FeatureId;
    readonly kind: Kind;
    readonly pin: FeatureLike;
  }> {
    return [...this.#entries.values()].flatMap((entry) =>
      entry.groups
        .filter((group) => group.fade !== "out")
        .flatMap((group) => group.names.map(({ id, kind, pin }) => ({ id, kind, pin }))),
    );
  }

  // The shown names' boxes and pins in CSS px of the placed view; for the perf harness's crops.
  boxes(): Array<{ kind: Kind; box: Extent; pin: readonly [number, number] }> {
    return [...this.#entries.values()].flatMap((entry) => {
      const view = entry.placed?.view;
      if (view === undefined) return [];
      const css = (value: number) => value / view.pixelRatio;
      return entry.groups
        .filter((group) => group.fade !== "out")
        .flatMap((group) =>
          group.names.map((name) => {
            const [x, y] = toDevice(view, name.x, name.y);
            return {
              kind: name.kind,
              box: boxOf(view, name).map(css),
              pin: [css(x), css(y)] as const,
            };
          }),
        );
    });
  }

  // Whether a placement is still to be made or a fade still runs.
  busy(): boolean {
    return [...this.#entries.values()].some(
      (entry) =>
        entry.job !== undefined ||
        entry.groups.some(
          (group) =>
            group.fade !== "none" &&
            (group.start === undefined || Date.now() < group.start + NAME_FADE_MS),
        ),
    );
  }

  // Runs the placement waiting in idle time to its end now; for tests.
  flush(): void {
    for (const entry of this.#entries.values()) {
      const job = entry.job;
      if (job === undefined) continue;
      job.cancel();
      job.done(drain(job.work));
    }
  }
}

export function viewOf(frameState: FrameState): View {
  const { viewState, size, pixelRatio } = frameState;
  return {
    resolution: viewState.resolution,
    rotation: viewState.rotation,
    centre: [viewState.center[0] ?? 0, viewState.center[1] ?? 0],
    width: Math.round((size[0] ?? 0) * pixelRatio),
    height: Math.round((size[1] ?? 0) * pixelRatio),
    pixelRatio,
  };
}
