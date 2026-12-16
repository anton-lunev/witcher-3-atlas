import { buffer as bufferExtent, type Extent } from "ol/extent";
import type OlFeature from "ol/Feature";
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
import { clusterFeatures, layerDataVersion, pinsGliding, placeOf } from "../features.ts";
import { drain, type Gradual } from "../gradual.ts";
import { NAME_DECLUTTER } from "../layer-order.ts";
import { prefersReducedMotion } from "../motion.ts";
import { NAME_SCENE, type NameScene, PLACE_LABEL_OVERLAY } from "../place-labels.ts";
import { NAME_KIND } from "../zoom-frozen-layer.ts";
import {
  GL_DIAGNOSTICS,
  type Draw,
  type GpuBuffer,
  type GpuMask,
  MASK_HIDDEN,
  MASK_WIDTH,
} from "./backend.ts";
import { SLICE_MS, whenIdle } from "./idle.ts";
import { SpriteWriter, type Template } from "./instances.ts";

// docs/ui.md section 7.6: names that come or go when a move comes to rest fade over this long.
export const NAME_FADE_MS = 150;
// Names styled between two yields when the placement runs in idle slices.
const NAME_SLICE = 32;
// After three busy frames at 60 Hz, make progress even without an idle period.
const NAME_IDLE = { timeout: 50 };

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
  readonly pin: OlFeature;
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
  readonly obstacles: string;
  // Fast-travel names first, then ordinary names in their layer's render order.
  readonly names: ReadonlyArray<Name>;
}

type Fade = "none" | "in" | "out";

interface Group {
  readonly kind: Kind;
  readonly fade: Fade;
  alpha: number;
  last: number | undefined;
  visible: boolean;
  readonly names: ReadonlyArray<Name>;
  readonly first: number;
  readonly buffer: GpuBuffer;
}

interface Batch {
  readonly kind: Kind;
  readonly fade: Fade;
  readonly alpha: number;
  readonly names: Array<Name>;
}

interface Obstacles {
  readonly view: string;
  readonly key: string;
  readonly boxes: ReadonlyArray<Extent>;
}

interface Job {
  readonly key: string;
  readonly inFrame: boolean;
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
  dataVersion: number;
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

const alphas = new WeakMap<ImageStyle, ImageData | null>();

// OpenLayers snaps the label on a 1 px hit canvas. Downsample first so transparent gaps survive.
function inkAt(image: ImageStyle, x: number, y: number): boolean {
  let data = alphas.get(image);
  if (data === undefined) {
    const source = image.getHitDetectionImage();
    const [scaleX = 1, scaleY = 1] = image.getScaleArray();
    const width = source.width * scaleX;
    const height = source.height * scaleY;
    const context = new OffscreenCanvas(Math.ceil(width), Math.ceil(height)).getContext("2d");
    context?.drawImage(source, 0, 0, width, height);
    data = context?.getImageData(0, 0, Math.ceil(width), Math.ceil(height)) ?? null;
    alphas.set(image, data);
  }
  if (data === null) return true;
  const u = Math.ceil(x - 1);
  const v = Math.ceil(y - 1);
  return (
    u >= 0 &&
    v >= 0 &&
    u < data.width &&
    v < data.height &&
    (data.data[(v * data.width + u) * 4 + 3] ?? 0) > 0
  );
}

const isNameLayer = (state: State): boolean => state.layer.get("overlay") === PLACE_LABEL_OVERLAY;

// OpenLayers supplies the styles and obstacles. Moving frames reuse the last resting placement.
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
    this.#obstacles = undefined;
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
    if (frameState === null || frameState === undefined || this.#entries.size === 0) return;
    const { viewHints } = frameState;
    if ((viewHints[0] ?? 0) > 0 || (viewHints[1] ?? 0) > 0) return;
    const boxes: Array<Extent> = (frameState.declutter?.[NAME_DECLUTTER]?.all() ?? []).map(
      ({ minX, minY, maxX, maxY }) => [minX, minY, maxX, maxY],
    );
    const key = boxes.map((box) => box.map((edge) => edge.toFixed(2)).join(",")).join(";");
    const view = viewKey(viewOf(frameState));
    if (this.#obstacles?.view === view && this.#obstacles.key === key) return;
    this.#obstacles = { view, key, boxes };
    for (const entry of this.#entries.values()) {
      if (entry.placed !== undefined && entry.placed.obstacles !== key) this.#map?.render();
    }
  }

  // A moving frame only draws the last resting placement.
  frame(map: OlMap, frameState: FrameState, moving: boolean, draws: Array<Draw>): void {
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
          dataVersion: layerDataVersion(scene.pins),
        };
        this.#entries.set(scene, entry);
      }
      if (moving) {
        entry.job?.cancel();
        entry.job = undefined;
      } else this.#atRest(entry, frameState, view, states.under);
      fading = this.#draws(entry, frameState, moving, states, draws) || fading;
    }
    if (fading && !moving) frameState.animate = true;
  }

  #atRest(entry: Entry, frameState: FrameState, view: View, under: State | undefined): void {
    const { scene } = entry;
    const version = layerDataVersion(scene.pins);
    const changed = entry.dataVersion !== version;
    entry.dataVersion = version;
    const landing = entry.placed !== undefined && entry.landed !== view.resolution;
    entry.landed = view.resolution;
    if (changed || landing) this.#dropJoined(entry, landing && !changed);
    const key = `${viewKey(view)}|${scene.revision()}|${scene.pins.getOpacity()}|${this.#host.templateKey()}`;
    if (entry.job !== undefined && (entry.job.key !== key || pinsGliding(scene.pins))) {
      entry.job.cancel();
      entry.job = undefined;
    }
    if (pinsGliding(scene.pins)) return;
    if (entry.job !== undefined) {
      if (entry.job.inFrame) this.#advance(entry, entry.job, frameState);
      return;
    }
    const obstacles = this.#obstacles?.view === viewKey(view) ? this.#obstacles.key : "";
    if (entry.styled?.key === key && entry.styled.obstacles === obstacles) {
      if (entry.placed?.key !== key || entry.placed.obstacles !== obstacles)
        this.#apply(entry, entry.styled);
      return;
    }
    const underInView = under !== undefined && inView(under, frameState.viewState);
    const extent = frameState.extent ?? [0, 0, 0, 0];
    const [width = 0, height = 0] = frameState.size;
    const area = bufferExtent(extent, Math.max(width, height) * view.resolution);
    const work = this.#style(scene, view, key, underInView ? area : undefined);
    const done = (styled: Styled) => {
      entry.job = undefined;
      entry.styled = styled;
      // A gesture may start between an idle callback and the next frame. Publish only at rest.
      this.#map?.render();
    };
    // A font can load after an empty placement. Until there are names to keep drawing,
    // start in this frame and carry any overflow into the next resting frame.
    const inFrame = entry.groups.length === 0 || scene.ready(view.resolution);
    const job: Job = { key, inFrame, work, done, cancel: () => {} };
    entry.job = job;
    if (inFrame) {
      this.#advance(entry, job, frameState);
      return;
    }
    const mapView = this.#map?.getView();
    const revision = scene.revision();
    // A gesture's frames come first; a change while the work waits starts it over at rest.
    const slice = (left: () => number) => {
      do {
        if (entry.job !== job) return;
        if (
          mapView?.getAnimating() === true ||
          mapView?.getInteracting() === true ||
          scene.revision() !== revision
        ) {
          entry.job = undefined;
          this.#map?.render();
          return;
        }
        const step = work.next();
        if (step.done === true) {
          done(step.value);
          return;
        }
      } while (left() > 0);
      job.cancel = whenIdle(slice, NAME_IDLE);
    };
    job.cancel = whenIdle(slice, NAME_IDLE);
  }

  #advance(entry: Entry, job: Job, frameState: FrameState): void {
    const until = performance.now() + SLICE_MS;
    do {
      const step = job.work.next();
      if (step.done === true) {
        entry.job = undefined;
        entry.styled = step.value;
        this.#apply(entry, step.value);
        return;
      }
    } while (performance.now() < until);
    frameState.animate = true;
  }

  // Each name's style from its layer's style function, as OpenLayers' prepareFrame asks for it.
  *#style(scene: NameScene, view: View, key: string, area: Extent | undefined): Gradual<Styled> {
    yield* scene.prepare(view.resolution);
    const names: Array<Name> = [];
    let count = 0;
    const add = (kind: Kind, pin: OlFeature, style: Style | void | Array<Style>) => {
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
    // OpenLayers resolves the top layer first. Touching sprite boxes count as a collision.
    const obstacles = this.#obstacles?.view === viewKey(view) ? this.#obstacles : undefined;
    const tree = new RBush<object>();
    for (const box of obstacles?.boxes ?? []) tree.insert(box, {});
    const kept: Array<Name> = [];
    for (const name of names) {
      if (++count % NAME_SLICE === 0) yield;
      const box = boxOf(view, name);
      if (name.gives && tree.getInExtent(box).length > 0) continue;
      tree.insert(box, name);
      kept.push(name);
    }
    return { key, view, names: kept, obstacles: obstacles?.key ?? "" };
  }

  #apply(entry: Entry, styled: Styled): void {
    const { names, obstacles } = styled;
    const before = entry.placed;
    const reduced = prefersReducedMotion();
    const fade = before !== undefined && !sameSpot(before.view, styled.view) && !reduced;
    entry.placed = { key: styled.key, view: styled.view, obstacles };
    const next: Array<Batch> = [];
    const into = (name: Name, direction: Fade, alpha: number) => {
      let group = next.find(
        (g) => g.kind === name.kind && g.fade === direction && g.alpha === alpha,
      );
      if (group === undefined) {
        group = { kind: name.kind, fade: direction, alpha, names: [] };
        next.push(group);
      }
      group.names.push(name);
    };
    const shown = new Map<string, { group: Group; name: Name }>();
    for (const group of entry.groups)
      for (const name of group.names) shown.set(name.key, { group, name });
    for (const name of names) {
      const was = shown.get(name.key);
      shown.delete(name.key);
      const alpha = reduced ? 1 : (was?.group.alpha ?? (fade ? 0 : 1));
      into(name, alpha === 1 ? "none" : "in", alpha);
    }
    for (const { group, name } of shown.values())
      if (!reduced && group.alpha > 0 && (fade || group.fade === "out"))
        into(name, "out", group.alpha);
    this.#regroup(entry, next);
  }

  // Hide removed pins immediately. At a zoom landing, fade joined pins during their glide.
  #dropJoined(entry: Entry, fade: boolean): void {
    if (entry.groups.length === 0) return;
    const singles = new Set<FeatureId>();
    for (const cluster of entry.scene.pins.getSource()?.getFeatures() ?? []) {
      const members = clusterFeatures(cluster);
      const [only] = members;
      if (
        members.length === 1 &&
        only !== undefined &&
        (fade || placeOf(entry.scene.pins, cluster) !== undefined)
      )
        singles.add(only.id);
    }
    const next: Array<Batch> = [];
    let dropped = false;
    for (const group of entry.groups) {
      const stay = group.names.filter(
        (name) => singles.has(name.id) || (fade && group.fade === "out"),
      );
      next.push({ kind: group.kind, fade: group.fade, alpha: group.alpha, names: stay });
      if (stay.length === group.names.length) continue;
      dropped = true;
      if (fade && group.alpha > 0 && !prefersReducedMotion())
        next.push({
          kind: group.kind,
          fade: "out",
          alpha: group.alpha,
          names: group.names.filter((name) => !singles.has(name.id)),
        });
    }
    if (dropped) this.#regroup(entry, next);
  }

  #regroup(entry: Entry, next: ReadonlyArray<Batch>): void {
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
        alpha: group.alpha,
        last: undefined,
        visible: false,
        names: group.names,
        first,
        buffer: this.#host.upload(bytes, writer.count),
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
  ): boolean {
    // The hovered or selected name is drawn by its own layer over the quest marks.
    const lit = entry.scene.lit.getSource()?.getFeatures() ?? [];
    const signature = lit.map((pin) => placeOf(entry.scene.pins, pin)?.feature.id).join("|");
    const owners = entry.groups.reduce(
      (max, group) => Math.max(max, group.first + group.names.length),
      0,
    );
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
    const reduced =
      !moving &&
      entry.groups.some((group) => group.fade === "out" || group.alpha < 1) &&
      prefersReducedMotion();
    const kept: Array<Group> = [];
    for (const group of entry.groups) {
      const state = group.kind === "over" ? states.over : states.under;
      if (group.fade === "out" || group.alpha < 1) {
        const target = group.fade === "in" ? 1 : 0;
        const step = moving ? 0 : Math.max(0, time - (group.last ?? time)) / NAME_FADE_MS;
        group.last = moving ? undefined : time;
        group.alpha = reduced
          ? target
          : target === 1
            ? Math.min(1, group.alpha + step)
            : Math.max(0, group.alpha - step);
        if (group.alpha !== target) fading = true;
        else if (target === 0) {
          this.#host.free(group.buffer);
          continue;
        }
      }
      kept.push(group);
      group.visible = state?.visible === true && state.opacity * group.alpha > 0;
      if (state === undefined || !group.visible) continue;
      draws.push({
        buffer: group.buffer,
        t: 1,
        opacity: state.opacity * group.alpha,
        snap: !moving,
        mask: entry.mask,
      });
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
      const shown = entry.groups.filter((group) => group.visible);
      for (const kind of ["over", "under"] as const)
        for (const group of shown.toReversed()) {
          if (group.kind !== kind) continue;
          for (const name of group.names.toReversed()) {
            if (
              lit.has(name.id) ||
              (group.fade === "out" && !entry.scene.pins.getSource()?.hasFeature(name.pin))
            )
              continue;
            const spot = map.getPixelFromCoordinate([name.x, name.y]);
            const [x = 0, y = 0] = spot ?? [];
            const left = x + name.t.left / ratio;
            const top = y + name.t.top / ratio;
            const width = name.t.width / ratio;
            const height = name.t.height / ratio;
            if (px < left || py < top || px >= left + width || py >= top + height) continue;
            if (inkAt(name.image, px - left, py - top)) return name.pin;
          }
        }
    }
    return undefined;
  }

  // Whether a placement is still to be made or a fade still runs.
  busy(): boolean {
    return [...this.#entries.values()].some(
      (entry) =>
        entry.job !== undefined ||
        entry.styled?.key !== entry.placed?.key ||
        entry.groups.some((group) => group.fade === "out" || group.alpha < 1),
    );
  }

  readonly debug = GL_DIAGNOSTICS
    ? {
        busy: () => this.busy(),
        shown: (): ReadonlyArray<{
          readonly id: FeatureId;
          readonly kind: Kind;
          readonly pin: FeatureLike;
        }> => {
          if (import.meta.env.PROD) return [];
          return [...this.#entries.values()].flatMap((entry) =>
            entry.groups
              .filter((group) => group.fade !== "out")
              .flatMap((group) => group.names.map(({ id, kind, pin }) => ({ id, kind, pin }))),
          );
        },
        boxes: (): Array<{ kind: Kind; box: Extent; pin: readonly [number, number] }> => {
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
        },
        flush: (): void => {
          if (import.meta.env.PROD) return;
          for (const entry of this.#entries.values()) {
            const job = entry.job;
            if (job === undefined) continue;
            job.cancel();
            job.done(drain(job.work));
          }
        },
      }
    : undefined;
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
