import i18next from "i18next";
import Feature, { type FeatureLike } from "ol/Feature";
import type { Coordinate } from "ol/coordinate";
import { boundingExtent, type Extent } from "ol/extent";
import Circle from "ol/geom/Circle";
import LineString from "ol/geom/LineString";
import Point from "ol/geom/Point";
import type BaseLayer from "ol/layer/Base";
import VectorLayer from "ol/layer/Vector";
import type Projection from "ol/proj/Projection";
import Cluster, { type Options as ClusterOptions } from "ol/source/Cluster";
import VectorSource from "ol/source/Vector";
import type RBush from "ol/structs/RBush";
import Fill from "ol/style/Fill";
import Stroke from "ol/style/Stroke";
import Style from "ol/style/Style";
import { getUid } from "ol/util";
import { plainGameText } from "../data/names.ts";
import { markMilestone } from "../lib/milestones.ts";
import type { FeatureId, Feature as AtlasFeature } from "../data/schema.ts";
import { type IndoorAt, type LevelBadge, levelShown } from "../interiors/plans.ts";
import type { Filters } from "../state/preferences.ts";
import { EMPTY_ALIASES, progressKeyOf, type ProgressAliases } from "../state/feature-progress.ts";
import { EMPTY_PROGRESS, found, type Progress } from "../state/progress-model.ts";
import { isVisible } from "./filters.ts";
import { PIN_LAYER_Z, PIN_OVERLAY } from "./layer-order.ts";
import { prefersReducedMotion } from "./motion.ts";
import type { MapArt } from "./pin-art.ts";
import { drain, type Gradual, SLICE_ITEMS } from "./gradual.ts";
import {
  drawGlides,
  drawnPins,
  drawnPinsGradually,
  GLIDE_MS,
  glidesAt,
  moveGlides,
  planGlides,
  planGlidesGradually,
  restarted,
  startedAt,
  type Drawn,
  type PinMotion,
} from "./pin-motion.ts";
import { type LabelSide, PinStyles, type RestingBox } from "./symbols.ts";
import { readMapTokens } from "./tokens.ts";
import { ZoomFrozenLayer } from "./zoom-frozen-layer.ts";

export { PIN_OVERLAY };

// The pin layers' sources change when the pins load, change or regroup.
export const pinRevision = (layers: ReadonlyArray<BaseLayer>): string =>
  layers
    .flatMap((layer) =>
      layer.get("overlay") === PIN_OVERLAY && layer instanceof VectorLayer
        ? [layer.getSource()?.getRevision() ?? 0]
        : [],
    )
    .join();

// Ungrouped pins can recluster without moving. Two different sources can share a revision.
export const pinGroupRevision = (layers: ReadonlyArray<BaseLayer>): string =>
  layers
    .flatMap((layer) => {
      if (layer.get("overlay") !== PIN_OVERLAY || !(layer instanceof VectorLayer)) return [];
      const source: unknown = layer.getSource();
      if (!layer.getVisible() || !(source instanceof PinCluster)) return [];
      return [getUid(source), source.groupRevision, layerDataVersion(layer)];
    })
    .join();
// docs/ui.md section 12: about the drawn pin's size, so pins group once they almost touch.
export const CLUSTER_DISTANCE = 28;
// docs/ui.md section 7.2: the dense layers' grid cell, wider, since a grid cannot tell touching.
export const DENSE_CELL = 40;
// docs/ui.md section 7.2: the zoom levels, counted from the deepest, where clusters split.
export const SPLIT_LEVELS = 1;

export const splitResolution = (minResolution: number): number => minResolution * 2 ** SPLIT_LEVELS;
// docs/ui.md section 7.2: pins this close at the split zoom stack, since no zoom tells them apart.
export const STACK_DISTANCE = 8;

// docs/ui.md section 7.2: half the game's 478 px label field, so a pin past the edge draws its name.
export const PIN_RENDER_BUFFER = 250;

// Fast travel: signposts and harbours, never grouped and named at every zoom (docs/ui.md 7.2, 7.6).
export const isFastTravel = (pinType: string): boolean =>
  pinType === "RoadSign" || pinType === "Harbor";

// docs/ui.md section 7.6, Hubs: the pins a top-ranked name may cover when no side is clear, the
// catalogue finds and the kinds the game's map menu lists last; and the reach that ranks a hub.
const LOW_VALUE: ReadonlySet<string> = new Set([
  "Container",
  "HollowTree",
  "Beehive",
  "Corpse",
  "Herb",
  "Bed",
  "MagicLamp",
]);
const HUB_METRES = 250;
const HUB_SHARE = 4;

// The URL keeps a resolution to three digits, up to 0.5% off the split it was at; zoom steps are √2.
const SPLIT_TOLERANCE = 1.005;

type PinFeature = Feature<Point>;

// What the pins know of indoor maps (docs/ui.md section 6.17).
export interface IndoorPins {
  // The plan, level and level number of an indoor pin; undefined for a pin outdoors. A floor
  // without a picture has no level the map draws.
  readonly levelOf: (feature: AtlasFeature) => IndoorAt | undefined;
  // The level drawn of each plan; a plan missing from it is not drawn.
  readonly shown: ReadonlyMap<string, number>;
  readonly allLevels?: boolean;
}

export const NO_INDOOR: IndoorPins = { levelOf: () => undefined, shown: new Map() };

const indoorShown = (indoor: IndoorPins, feature: AtlasFeature) =>
  levelShown(indoor.levelOf(feature), indoor.shown);

// Filters, selection and labels live on the layer, not in React state, so a change restyles without a re-render.
interface PinLayerState {
  inventory: ReadonlyArray<AtlasFeature>;
  regionPins: ReadonlyArray<AtlasFeature> | undefined;
  filters: Filters;
  selected: FeatureId | undefined;
  labels: ReadonlyMap<FeatureId, string>;
  separateLabels: boolean;
  placeNames: boolean;
  grouped: boolean;
  split: number;
  hovered: FeatureLike | undefined;
  indoor: IndoorPins;
  indoorPins: ReadonlyArray<AtlasFeature> | undefined;
  indoorLevelOf: IndoorPins["levelOf"] | undefined;
  progress: Progress;
  hasProgress: boolean;
  aliases: ProgressAliases;
  hideFound: boolean;
  dataVersion: number;
  // Bumped by what changes how a pin or group looks; a regroup alone leaves it.
  lookVersion: number;
  // Bumped when level badges change; the GL layer draws them apart from its kept lists.
  badgeVersion: number;
  // The pins a level change showed last, and when, which the GL layer fades in.
  entering: Entering | undefined;
  // Bumped by what changes which pins group: filters, found pins hidden, levels, the pins themselves.
  groupVersion: number;
  readonly styles: PinStyles;
  readonly features: WeakMap<
    FeatureLike,
    { readonly feature: AtlasFeature; readonly order: number }
  >;
}

// docs/ui.md, 6.17.
export const ENTER_FADE_MS = 150;
export interface Entering {
  readonly pins: ReadonlyMap<AtlasFeature, number>;
  drawnAt?: number;
  // Date.now(), the clock of OpenLayers' frames.
  readonly at: number;
}

const isFound = (state: PinLayerState, id: FeatureId): boolean =>
  state.hasProgress && found(state.progress, progressKeyOf(state.aliases, id));

const states = new WeakMap<BaseLayer, PinLayerState>();

const stateOf = (layer: BaseLayer): PinLayerState => {
  const state = states.get(layer);
  if (state === undefined) throw new Error("not a layer of createFeatureLayer");
  return state;
};

function mapPin(state: PinLayerState, feature: AtlasFeature, order: number): PinFeature {
  const pin: PinFeature = new Feature(new Point([feature.position.x, feature.position.y]));
  pin.setId(feature.id);
  state.features.set(pin, { feature, order });
  return pin;
}

interface ClusterFacts {
  readonly members: ReadonlyArray<AtlasFeature>;
  readonly pins: ReadonlyArray<PinFeature>;
  readonly shared: string | undefined;
}

const clusterFacts = new WeakMap<FeatureLike, ClusterFacts>();

const NO_FACTS: ClusterFacts = { members: [], pins: [], shared: undefined };

const factsOf = (cluster: FeatureLike): ClusterFacts => clusterFacts.get(cluster) ?? NO_FACTS;

// OpenLayers 10.11.0 draws by creation uid. Stamp reused singletons from its counter so they
// sort as if just created among the other features.
const births = new WeakMap<FeatureLike, number>();
const stamped = <F extends FeatureLike>(cluster: F): F => {
  births.set(cluster, Number(getUid({})));
  return cluster;
};

export const drawOrder = (feature: FeatureLike): number =>
  births.get(feature) ?? Number(getUid(feature));

const byDrawOrder = (one: FeatureLike, other: FeatureLike): number =>
  drawOrder(one) - drawOrder(other);

function styleOf(
  state: PinLayerState,
  cluster: FeatureLike,
  resting = false,
  unhovered = false,
  withBadge = true,
): Style | Array<Style> {
  const { members, shared } = factsOf(cluster);
  const selected =
    !resting &&
    state.selected !== undefined &&
    members.some((member) => member.id === state.selected);
  const hovered = !resting && !unhovered && cluster === state.hovered;
  const [only] = members;
  if (members.length === 1 && only !== undefined) {
    const badge = withBadge ? indoorShown(state.indoor, only).badge : undefined;
    const pin = state.styles.pin(only.pinType, selected, hovered, badge, isFound(state, only.id));
    const text = state.separateLabels ? undefined : state.labels.get(only.id);
    if (text === undefined) return pin;
    return [...(Array.isArray(pin) ? pin : [pin]), state.styles.label(text, selected || hovered)];
  }
  return state.styles.cluster(
    members.length,
    shared,
    selected,
    hovered,
    state.hasProgress && members.length > 0 && members.every(({ id }) => isFound(state, id)),
  );
}

interface ClusterMode {
  readonly grouped: boolean;
  readonly split: number;
  readonly groupVersion: number;
}

interface SelectionParts {
  readonly original: Feature | undefined;
  readonly rest: Feature | undefined;
  readonly selected: Feature;
}

// Flat cell key for cluster grids; exact IEEE 754 integers for coordinates within +/-2^20 cells.
const GRID_OFFSET = 1_048_576;
const GRID_STRIDE = 2_097_152;
const gridKey = (cx: number, cy: number): number | string =>
  cx >= -GRID_OFFSET && cx < GRID_OFFSET && cy >= -GRID_OFFSET && cy < GRID_OFFSET
    ? (cx + GRID_OFFSET) * GRID_STRIDE + (cy + GRID_OFFSET)
    : `${cx},${cy}`;

// Cluster geometries never mutate after creation; silent set skips notify and point listeners.
const silentCluster = (point: Point): Feature => {
  const feature = new Feature();
  feature.set("geometry", point, true);
  return feature;
};

interface VisiblePins {
  readonly version: number;
  readonly sourceRevision: number | undefined;
  readonly pins: ReadonlyArray<PinFeature>;
  readonly xs: Float64Array;
  readonly ys: Float64Array;
  readonly alone: Uint8Array;
}

// One set of visible pins and what each zoom step makes of it.
interface PinSet {
  readonly mode: string;
  readonly pins: ReadonlyArray<PinFeature>;
  readonly groupedAt: Map<number, ReadonlyArray<Feature>>;
  readonly listAt: Map<number, ReadonlyArray<Feature>>;
  readonly partsAt: Map<number, SelectionParts | undefined>;
  readonly plannedAt: Map<string, PinMotion | null>;
  selected: PinFeature | undefined | null;
  epoch: number;
}

// docs/performance.md, GL renderer: an indoor plan's limit and the way back are two sets.
const KEPT_PIN_SETS = 3;
let epochs = 0;
const nextEpoch = (): number => (epochs += 1);

const newPinSet = (mode: string, pins: ReadonlyArray<PinFeature>): PinSet => ({
  mode,
  pins,
  groupedAt: new Map(),
  listAt: new Map(),
  partsAt: new Map(),
  plannedAt: new Map(),
  selected: null,
  epoch: nextEpoch(),
});

const samePins = (one: ReadonlyArray<PinFeature>, other: ReadonlyArray<PinFeature>): boolean =>
  one.length === other.length && one.every((pin, at) => pin === other[at]);

// The selected pin is its own cluster, drawn over its glow; its former cluster mates stay
// together as one cluster rather than reclustering (docs/ui.md section 7.2).
class PinCluster extends Cluster<PinFeature> {
  private readonly selectedPin: () => PinFeature | undefined;
  private readonly makeCluster: (point: Point, members: Array<PinFeature>) => Feature;
  private readonly makeSingleton: (pin: PinFeature, x: number, y: number) => Feature;
  private readonly mode: () => ClusterMode;
  readonly dense: boolean;
  private readonly alone: (pin: FeatureLike) => boolean;
  private readonly orderOf: (pin: FeatureLike) => number | undefined;
  private readonly normal = new Map<string | number, Feature>();
  private normalBuilt = false;
  private visibleCache: VisiblePins | undefined;
  private suppressChange = false;
  groupRevision = 0;
  private sameDraw = false;
  private regroupPending = false;
  private before: ReadonlyMap<PinFeature, Drawn> | undefined;
  motion: PinMotion | undefined;
  // An indoor plan can hide and show the same pins across a zoom limit (docs/performance.md).
  private sets: Array<PinSet> = [];
  private groupedAt = new Map<number, ReadonlyArray<Feature>>();
  private listAt = new Map<number, ReadonlyArray<Feature>>();
  private partsAt = new Map<number, SelectionParts | undefined>();
  private plannedAt = new Map<string, PinMotion | null>();
  private groupedKey = "";
  private selectedKey: PinFeature | undefined | null = null;
  private grouping:
    | {
        readonly step: number;
        readonly out: Array<Feature>;
        readonly job: Gradual<void>;
        // The pin set's map the groups belong in, whichever set is current when they are done.
        readonly into: Map<number, ReadonlyArray<Feature>>;
      }
    | undefined;
  // The current pin set's lists; a new number whenever they are made again.
  listEpoch = 0;
  // The clusters in the order they draw; one of the kept lists unless a selection or spread changed it.
  private drawn: ReadonlyArray<Feature> = [];
  private drawnStale = false;
  // A spread or a live selection can start away from the cached positions.
  private restFrom: number | undefined;
  private atList = false;
  // Overlapping pins spread out under the pointer (docs/ui.md section 7.2): the clusters taken out
  // and their stand-ins at the spread spots, each with its leader line.
  spread:
    | {
        readonly rest: ReadonlyArray<Feature>;
        readonly moved: ReadonlyArray<Feature>;
        readonly leaders: ReadonlyMap<FeatureLike, ReadonlyArray<Style>>;
      }
    | undefined;
  private selection:
    | {
        readonly original: Feature | undefined;
        readonly rest: Feature | undefined;
        readonly selected: Feature;
      }
    | undefined;

  constructor(
    options: ClusterOptions<PinFeature>,
    selectedPin: () => PinFeature | undefined,
    makeCluster: (point: Point, members: Array<PinFeature>) => Feature,
    makeSingleton: (pin: PinFeature, x: number, y: number) => Feature,
    mode: () => ClusterMode,
    dense: boolean,
    alone: (pin: FeatureLike) => boolean,
    orderOf: (pin: FeatureLike) => number | undefined,
  ) {
    super(options);
    // Cluster features are immutable; skip per-feature listeners. Not @api: recheck past ol 10.11.0.
    Object.defineProperty(this, "setupChangeEvents_", { value: () => {} });
    this.selectedPin = selectedPin;
    this.makeCluster = makeCluster;
    this.makeSingleton = makeSingleton;
    this.mode = mode;
    this.dense = dense;
    this.alone = alone;
    this.orderOf = orderOf;
  }

  override changed(): void {
    if (this.suppressChange) return;
    if (!this.sameDraw) this.groupRevision++;
    super.changed();
  }

  override setSource(source: VectorSource<PinFeature> | null): void {
    this.visibleCache = undefined;
    super.setSource(source);
  }

  // Clusters are reused across the frames of a zoom, in steps of a half or a quarter octave
  // (docs/ui.md section 7.2).
  stepAt(resolution: number): number {
    const { grouped, split } = this.mode();
    if (this.dense) {
      return resolution <= split * SPLIT_TOLERANCE
        ? split
        : Math.max(split * Math.SQRT2, 2 ** (Math.round(2 * Math.log2(resolution)) / 2));
    }
    if (!grouped || split <= 0) return resolution;
    // From the split, so every zoom level but the farthest clusters at its own resolution; above
    // the split never at the split itself, whose stacks only the split zoom shows.
    const near = split * 2 ** (Math.round(4 * Math.log2(resolution / split)) / 4);
    return resolution <= split * SPLIT_TOLERANCE ? near : Math.max(split * 2 ** 0.25, near);
  }

  // Ungrouped pins stand at their own spots at every resolution, so any two draw the same.
  sameDrawKey(resolution: number): number {
    const { grouped } = this.mode();
    return this.dense || grouped ? this.stepAt(resolution) : 0;
  }

  regroupNextFrame(): void {
    this.regroupPending = true;
  }

  override loadFeatures(extent: Extent, resolution: number, projection: Projection): void {
    const regroup = this.regroupPending;
    this.syncKept();
    const { grouped, split } = this.mode();
    const step = this.stepAt(resolution);
    // Only a zoom step glides; ungrouped pins recluster on every frame and never change members.
    const glides =
      step !== this.resolution &&
      this.resolution !== undefined &&
      (this.dense || (grouped && split > 0)) &&
      !prefersReducedMotion();
    const resting = this.motion === undefined && this.spread === undefined && this.atList;
    // A glide planned ahead holds the pins of the levels drawn before, so a regroup plans it live.
    this.restFrom =
      glides && resting && !regroup && this.resolution !== undefined
        ? this.sameDrawKey(this.resolution)
        : undefined;
    // A glide planned ahead from rest needs no picture of where the pins are drawn now.
    const ahead =
      this.restFrom !== undefined &&
      this.plannedAt.has(`${this.restFrom}>${this.sameDrawKey(step)}`);
    this.before =
      glides && !ahead
        ? drawnPins(this.features, this.motion, (cluster) => factsOf(cluster).pins, Date.now())
        : undefined;
    this.sameDraw =
      !regroup &&
      this.resolution !== undefined &&
      this.sameDrawKey(step) === this.sameDrawKey(this.resolution);
    try {
      super.loadFeatures(extent, step, projection);
      // The step did not change, so OpenLayers kept the groups.
      if (this.regroupPending) this.refresh();
    } finally {
      this.before = undefined;
      this.restFrom = undefined;
      this.sameDraw = false;
    }
  }

  clusterOf(pins: ReadonlyArray<PinFeature>, at: Coordinate): Feature {
    const [only] = pins;
    return pins.length === 1 && only !== undefined
      ? this.makeSingleton(only, at[0] ?? 0, at[1] ?? 0)
      : this.makeCluster(new Point(at), [...pins]);
  }

  // The key of the step drawn now.
  currentKey(): number | undefined {
    return this.resolution === undefined ? undefined : this.sameDrawKey(this.resolution);
  }

  // The step key whose kept list `list` is, if it is one.
  keptKey(list: ReadonlyArray<FeatureLike>): number | undefined {
    for (const [key, kept] of this.listAt) if (kept === list) return key;
    return undefined;
  }

  // The clusters as they draw now, bottom first.
  drawList(): ReadonlyArray<Feature> {
    if (this.drawnStale) {
      this.drawn = this.getFeatures().toSorted(byDrawOrder);
      this.drawnStale = false;
    }
    return this.drawn;
  }

  // Whether lists made with `epoch` belong to a pin set still kept.
  keeps(epoch: number): boolean {
    return this.sets.some((set) => set.epoch === epoch);
  }

  private syncKept(): void {
    const { grouped, split, groupVersion } = this.mode();
    const source = this.source;
    const mode = `${source === null ? "" : getUid(source)}|${source?.getRevision()}|${grouped}|${split}`;
    const key = `${groupVersion}|${mode}`;
    const selected = this.selectedPin();
    if (key === this.groupedKey && selected === this.selectedKey) return;
    if (key !== this.groupedKey) {
      this.groupedKey = key;
      this.grouping = undefined;
      const { pins } = this.visiblePins();
      const at = this.sets.findIndex((set) => set.mode === mode && samePins(set.pins, pins));
      const set = at >= 0 ? this.sets.splice(at, 1)[0]! : newPinSet(mode, pins);
      this.sets.unshift(set);
      for (const dropped of this.sets.splice(KEPT_PIN_SETS)) dropped.listAt.clear();
      this.groupedAt = set.groupedAt;
      this.listAt = set.listAt;
      this.partsAt = set.partsAt;
      this.plannedAt = set.plannedAt;
    }
    const set = this.sets[0]!;
    if (set.selected !== selected) {
      set.selected = selected;
      set.listAt.clear();
      set.partsAt.clear();
      set.plannedAt.clear();
      set.epoch = nextEpoch();
    }
    this.selectedKey = selected;
    this.listEpoch = set.epoch;
  }

  // The groups at a step's key; `resolution` groups it when it is not kept yet.
  private *groupedGradually(key: number, resolution: number): Gradual<ReadonlyArray<Feature>> {
    const kept = this.groupedAt.get(key);
    if (kept !== undefined) return kept;
    let current = this.grouping;
    if (current?.step !== key) {
      const out: Array<Feature> = [];
      current = { step: key, out, job: this.group(resolution, out), into: this.groupedAt };
      this.grouping = current;
    }
    for (;;) {
      if (current.job.next().done === true) break;
      yield;
    }
    if (this.grouping === current) this.grouping = undefined;
    current.into.set(key, current.out);
    return current.out;
  }

  private listOf(key: number, grouped: ReadonlyArray<Feature>): ReadonlyArray<Feature> {
    const known = this.listAt.get(key);
    if (known !== undefined) return known;
    let parts = this.partsAt.get(key);
    if (!this.partsAt.has(key)) {
      parts = this.partsIn(grouped);
      this.partsAt.set(key, parts);
    }
    let list: ReadonlyArray<Feature> = grouped;
    if (parts !== undefined) {
      const { original, rest, selected } = parts;
      // Keep the remainder under fast travel, in the original group's position.
      const kept = grouped.slice();
      if (original !== undefined) kept.splice(kept.indexOf(original), 1, ...(rest ? [rest] : []));
      kept.push(selected);
      list = kept;
    }
    this.listAt.set(key, list);
    return list;
  }

  // The list a step draws, grouped in slices; `resolution` is any resolution of that step.
  *stepGradually(resolution: number): Gradual<ReadonlyArray<Feature>> {
    this.syncKept();
    const key = this.sameDrawKey(resolution);
    const known = this.listAt.get(key);
    if (known !== undefined) return known;
    const epoch = this.listEpoch;
    const grouped = yield* this.groupedGradually(
      key,
      this.dense || this.mode().grouped ? key : resolution,
    );
    this.syncKept();
    if (epoch !== this.listEpoch) return yield* this.stepGradually(resolution);
    return this.listOf(key, grouped);
  }

  // The glide from one step's rest to another's, planned in slices; undefined when nothing glides.
  *glideGradually(from: number, to: number): Gradual<PinMotion | undefined> {
    this.syncKept();
    const key = `${this.sameDrawKey(from)}>${this.sameDrawKey(to)}`;
    const known = this.plannedAt.get(key);
    if (known !== undefined) return known ?? undefined;
    const epoch = this.listEpoch;
    const before = yield* this.stepGradually(from);
    const after = yield* this.stepGradually(to);
    const pinsOf = (cluster: FeatureLike) => factsOf(cluster).pins;
    const drawn = yield* drawnPinsGradually(before, undefined, pinsOf, 0);
    const motion = yield* planGlidesGradually(
      drawn,
      after,
      pinsOf,
      (at, pins) => this.makeCluster(new Point(at), pins),
      0,
    );
    if (epoch === this.listEpoch) this.plannedAt.set(key, motion ?? null);
    return motion;
  }

  // The glides kept for a step pair, or undefined when none is planned yet.
  plannedGlide(from: number, to: number): PinMotion | null | undefined {
    this.syncKept();
    return this.plannedAt.get(`${this.sameDrawKey(from)}>${this.sameDrawKey(to)}`);
  }

  // Every step key a resolution between the two reaches, finest first.
  ladder(finest: number, coarsest: number): ReadonlyArray<number> {
    const { grouped, split } = this.mode();
    if (!this.dense && grouped && split <= 0) return [];
    const steps = new Set<number>();
    for (let resolution = finest; resolution <= coarsest * 1.0001; resolution *= 2 ** (1 / 32))
      steps.add(this.sameDrawKey(resolution));
    steps.add(this.sameDrawKey(coarsest));
    return [...steps].toSorted((one, other) => one - other);
  }

  // The selected pin split out of its group in a step's list, as `selectedParts` does for the live one.
  private partsIn(grouped: ReadonlyArray<Feature>): SelectionParts | undefined {
    const pin = this.selectedPin();
    const geometry = pin?.getGeometry();
    if (pin === undefined || geometry === undefined) return undefined;
    let original: Feature | undefined;
    for (const cluster of grouped) if (factsOf(cluster).pins.includes(pin)) original = cluster;
    if (original !== undefined && factsOf(original).pins.length === 1) return undefined;
    const members =
      original === undefined ? [] : factsOf(original).pins.filter((member) => member !== pin);
    const rest =
      members.length === 0
        ? undefined
        : this.createCluster(
            members,
            boundingExtent(
              members.flatMap((member) => {
                const point = member.getGeometry();
                return point === undefined ? [] : [point.getCoordinates()];
              }),
            ),
          );
    return { original, rest, selected: this.makeCluster(geometry.clone(), [pin]) };
  }

  private ensureNormal(): void {
    if (this.normalBuilt) return;
    this.normal.clear();
    // A kept list can already have a selection split out. Always index the unsplit groups.
    const grouped = this.groupedAt.get(this.currentKey() ?? 0) ?? [];
    for (const cluster of grouped) {
      const members = factsOf(cluster).members;
      for (let j = 0; j < members.length; j++) {
        const member = members[j];
        if (member !== undefined) this.normal.set(member.id, cluster);
      }
    }
    this.normalBuilt = true;
  }

  private selectedParts() {
    const pin = this.selectedPin();
    const geometry = pin?.getGeometry();
    if (pin === undefined || geometry === undefined) return undefined;
    this.ensureNormal();
    const id = pin.getId();
    const original = id === undefined ? undefined : this.normal.get(id);
    if (original !== undefined && factsOf(original).pins.length === 1) return undefined;
    const members =
      original === undefined ? [] : factsOf(original).pins.filter((member) => member !== pin);
    const rest =
      members.length === 0
        ? undefined
        : this.createCluster(
            members,
            boundingExtent(
              members.flatMap((member) => {
                const point = member.getGeometry();
                return point === undefined ? [] : [point.getCoordinates()];
              }),
            ),
          );
    return { original, rest, selected: this.makeCluster(geometry.clone(), [pin]) };
  }

  select(): void {
    this.motion = undefined;
    if (this.resolution === undefined) return;
    const old = this.selection;
    const next = this.selectedParts();
    if (old === undefined && next === undefined) return;
    // Notify the name layers once, with the complete selection and its remaining cluster.
    if (old !== undefined) {
      this.removeFeatureInternal(old.selected);
      if (old.rest !== undefined) this.removeFeatureInternal(old.rest);
      if (old.original !== undefined) this.addFeatureInternal(old.original);
    }
    this.selection = next;
    if (next !== undefined) {
      if (next.original !== undefined) this.removeFeatureInternal(next.original);
      if (next.rest !== undefined) {
        if (next.original !== undefined) births.set(next.rest, drawOrder(next.original));
        this.addFeatureInternal(next.rest);
      }
      this.addFeatureInternal(next.selected);
    }
    this.atList = false;
    this.drawnStale = true;
    this.changed();
  }

  // Swaps clusters for stand-ins without clustering again, as `select` does; `glide` eases them
  // out from their own spots.
  spreadOut(
    rest: ReadonlyArray<Feature>,
    spots: ReadonlyArray<Coordinate>,
    leader: (from: Coordinate, to: Coordinate) => ReadonlyArray<Style>,
    glide: boolean,
  ): ReadonlyArray<Feature> {
    this.collapse(false);
    const moves = rest.flatMap((cluster, index) => {
      const own = cluster.getGeometry();
      const spot = spots[index];
      if (!(own instanceof Point) || spot === undefined) return [];
      const from = own.getCoordinates();
      return [
        {
          cluster,
          from,
          to: spot,
          moved: this.makeCluster(new Point(spot), [...factsOf(cluster).pins]),
        },
      ];
    });
    for (const { cluster, moved } of moves) {
      this.removeFeatureInternal(cluster);
      this.addFeatureInternal(moved);
    }
    const moved = moves.map((move) => move.moved);
    this.spread = {
      rest: moves.map(({ cluster }) => cluster),
      moved,
      leaders: new Map(moves.map(({ moved: stand, from, to }) => [stand, leader(to, from)])),
    };
    this.motion = glide
      ? moveGlides(
          moves.map(({ moved: feature, from, to }) => ({ feature, from, to })),
          Date.now(),
        )
      : undefined;
    this.atList = false;
    this.drawnStale = true;
    this.changed();
    return moved;
  }

  collapse(glide: boolean): void {
    const open = this.spread;
    if (open === undefined) return;
    this.spread = undefined;
    const glides = open.rest.flatMap((cluster, index) => {
      const stand = open.moved[index];
      const from = stand?.getGeometry();
      const to = cluster.getGeometry();
      if (stand !== undefined) this.removeFeatureInternal(stand);
      this.addFeatureInternal(cluster);
      return from instanceof Point && to instanceof Point
        ? [{ feature: cluster, from: from.getCoordinates(), to: to.getCoordinates() }]
        : [];
    });
    this.motion = glide ? moveGlides(glides, Date.now()) : undefined;
    this.atList = false;
    this.drawnStale = true;
    this.changed();
  }

  // Fast-clear drops old cluster features in O(1) instead of removing them one by one from the R-tree,
  // and emits one change event after the new clusters are indexed.
  override refresh(): void {
    this.regroupPending = false;
    // A recluster during a glide, as the indoor levels change at `moveend`, carries the pins on from
    // where they are drawn instead of dropping them at their ends.
    const carried = this.before === undefined && this.motion !== undefined;
    if (carried) {
      this.before = drawnPins(
        this.features,
        this.motion,
        (cluster) => factsOf(cluster).pins,
        Date.now(),
      );
    }
    this.suppressChange = true;
    try {
      this.clear(true);
      this.cluster();
      this.addFeaturesInternal(this.features);
    } finally {
      this.suppressChange = false;
      if (carried) this.before = undefined;
    }
    this.changed();
  }

  visiblePins(): VisiblePins {
    const version = this.mode().groupVersion;
    const sourceRevision = this.source?.getRevision();
    const cached = this.visibleCache;
    if (cached?.version === version && cached.sourceRevision === sourceRevision) return cached;
    // The source hands pins back in its spatial index's order, which follows what was added and
    // removed before; data order keeps the groups and their stacking the same on every load.
    const sourcePins: Array<PinFeature> = [];
    for (const pin of this.source?.getFeatures() ?? []) {
      const order = this.orderOf(pin);
      if (order !== undefined) sourcePins[order] = pin;
    }
    const pins: Array<PinFeature> = [];
    const rawX: Array<number> = [];
    const rawY: Array<number> = [];
    const rawAlone: Array<number> = [];
    for (let i = 0; i < sourcePins.length; i++) {
      const pin = sourcePins[i];
      if (pin === undefined) continue;
      const geometry = this.geometryFunction(pin);
      if (geometry === null) continue;
      const flat = geometry.getFlatCoordinates();
      pins.push(pin);
      rawX.push(flat[0] ?? 0);
      rawY.push(flat[1] ?? 0);
      rawAlone.push(!this.dense && this.alone(pin) ? 1 : 0);
    }
    const next: VisiblePins = {
      version,
      sourceRevision,
      pins,
      xs: Float64Array.from(rawX),
      ys: Float64Array.from(rawY),
      alone: Uint8Array.from(rawAlone),
    };
    this.visibleCache = next;
    return next;
  }

  // Exact-parity L∞ clustering using a 3×3 spatial hash grid instead of O(N) R-tree queries per pin.
  private *clusterBox(resolution: number, distance: number, out: Array<Feature>): Gradual<void> {
    const mapDistance = resolution * distance;
    const { pins, xs: allX, ys: allY, alone } = this.visiblePins();
    const eligible: Array<PinFeature> = [];
    const xs: Array<number> = [];
    const ys: Array<number> = [];
    const grid = new Map<number | string, Array<number>>();
    const aloneAt: Array<number> = [];

    for (let i = 0; i < pins.length; i++) {
      if (i % SLICE_ITEMS === SLICE_ITEMS - 1) yield;
      const pin = pins[i];
      if (pin === undefined) continue;
      const x = allX[i] ?? 0;
      const y = allY[i] ?? 0;
      if (alone[i] === 1) {
        aloneAt.push(i);
        continue;
      }
      if (mapDistance <= 0) {
        out.push(this.makeSingleton(pin, x, y));
        continue;
      }
      const index = eligible.length;
      eligible.push(pin);
      xs.push(x);
      ys.push(y);
      const key = gridKey(Math.floor(x / mapDistance), Math.floor(y / mapDistance));
      const bucket = grid.get(key);
      if (bucket === undefined) grid.set(key, [index]);
      else bucket.push(index);
    }

    if (eligible.length > 0) {
      const visited = new Uint8Array(eligible.length);
      for (let i = 0; i < eligible.length; i++) {
        if (i % SLICE_ITEMS === SLICE_ITEMS - 1) yield;
        if (visited[i] === 1) continue;
        const px = xs[i] ?? 0;
        const py = ys[i] ?? 0;
        // OpenLayers' buffered extent, rounding included, so the clusters are its own (docs/ui.md
        // section 7.2).
        const left = px - mapDistance;
        const right = px + mapDistance;
        const bottom = py - mapDistance;
        const top = py + mapDistance;
        let sumX = 0;
        let sumY = 0;
        const members: Array<PinFeature> = [];
        // Division rounds monotonically, so the extent's cells hold every pin inside it.
        const minCx = Math.floor(left / mapDistance);
        const maxCx = Math.floor(right / mapDistance);
        const minCy = Math.floor(bottom / mapDistance);
        const maxCy = Math.floor(top / mapDistance);
        for (let cx = minCx; cx <= maxCx; cx++) {
          for (let cy = minCy; cy <= maxCy; cy++) {
            const bucket = grid.get(gridKey(cx, cy));
            if (bucket === undefined) continue;
            for (let k = 0; k < bucket.length; k++) {
              const j = bucket[k];
              if (j === undefined || visited[j] === 1) continue;
              const qx = xs[j] ?? 0;
              const qy = ys[j] ?? 0;
              if (qx >= left && qx <= right && qy >= bottom && qy <= top) {
                visited[j] = 1;
                const member = eligible[j];
                if (member !== undefined) members.push(member);
                sumX += qx;
                sumY += qy;
              }
            }
          }
        }
        if (members.length === 1 && members[0] !== undefined) {
          out.push(this.makeSingleton(members[0], sumX, sumY));
        } else {
          const point = new Point([sumX / members.length, sumY / members.length]);
          out.push(this.makeCluster(point, members));
        }
      }
    }
    // Fast travel is made last, so it draws over the groups (docs/ui.md section 7.2).
    let travel = 0;
    for (const i of aloneAt) {
      if (++travel % SLICE_ITEMS === 0) yield;
      const pin = pins[i];
      if (pin !== undefined) out.push(this.makeSingleton(pin, allX[i] ?? 0, allY[i] ?? 0));
    }
  }

  private *clusterGrid(resolution: number, distance: number, out: Array<Feature>): Gradual<void> {
    const width = resolution * distance;
    const { pins, xs, ys } = this.visiblePins();
    // Column by column, as the clusters were always made: their order is the order they draw in.
    type Cell = { x: number; y: number; members: Array<PinFeature> };
    const grid = new Map<number, Map<number, Cell>>();
    for (let i = 0; i < pins.length; i++) {
      if (i % SLICE_ITEMS === SLICE_ITEMS - 1) yield;
      const pin = pins[i];
      if (pin === undefined) continue;
      const x = xs[i] ?? 0;
      const y = ys[i] ?? 0;
      const cx = Math.floor(x / width);
      const cy = Math.floor(y / width);
      let column = grid.get(cx);
      if (column === undefined) {
        column = new Map<number, Cell>();
        grid.set(cx, column);
      }
      const cell = column.get(cy);
      if (cell === undefined) column.set(cy, { x, y, members: [pin] });
      else {
        cell.x += x;
        cell.y += y;
        cell.members.push(pin);
      }
    }
    let index = 0;
    for (const column of grid.values()) {
      for (const { x, y, members } of column.values()) {
        if (index++ % SLICE_ITEMS === SLICE_ITEMS - 1) yield;
        if (members.length === 1 && members[0] !== undefined) {
          out.push(this.makeSingleton(members[0], x, y));
        } else {
          const point = new Point([x / members.length, y / members.length]);
          out.push(this.makeCluster(point, members));
        }
      }
    }
  }

  private *group(resolution: number, out: Array<Feature>): Gradual<void> {
    const { grouped, split } = this.mode();
    if (this.dense) {
      const distance = resolution <= split * SPLIT_TOLERANCE ? STACK_DISTANCE : this.distance;
      yield* this.clusterGrid(resolution, distance, out);
    } else if (!grouped) {
      const { pins, xs, ys } = this.visiblePins();
      for (let i = 0; i < pins.length; i++) {
        if (i % SLICE_ITEMS === SLICE_ITEMS - 1) yield;
        const pin = pins[i];
        if (pin !== undefined) out.push(this.makeSingleton(pin, xs[i] ?? 0, ys[i] ?? 0));
      }
    } else {
      // At the split zoom only pins at about one spot stay together (docs/ui.md section 7.2).
      const distance = resolution <= split * SPLIT_TOLERANCE ? STACK_DISTANCE : this.distance;
      yield* this.clusterBox(resolution, distance, out);
    }
  }

  protected override cluster(): void {
    // The pins come back to their own spots; selection.ts sees the spread gone.
    this.spread = undefined;
    if (this.resolution === undefined) return;
    this.normalBuilt = false;
    if (this.normal.size > 0) this.normal.clear();
    // A kept step comes back as it was made, stamped again in order so it draws as made.
    const list = drain(this.stepGradually(this.resolution));
    for (const cluster of list) this.features.push(stamped(cluster));
    this.selection = this.partsAt.get(this.sameDrawKey(this.resolution));
    this.drawn = list;
    this.drawnStale = false;
    this.atList = true;
    const from = this.restFrom;
    const ahead =
      from === undefined
        ? undefined
        : this.plannedAt.get(`${from}>${this.sameDrawKey(this.resolution)}`);
    if (ahead !== undefined)
      this.motion = ahead === null ? undefined : restarted(ahead, Date.now());
    else if (this.before === undefined) this.motion = undefined;
    else {
      this.motion = planGlides(
        this.before,
        this.features,
        (cluster) => factsOf(cluster).pins,
        (at, pins) => this.makeCluster(new Point(at), pins),
        Date.now(),
      );
      // From rest the plan is the one a step pair keeps, so the way back reuses it.
      if (from !== undefined)
        this.plannedAt.set(`${from}>${this.sameDrawKey(this.resolution)}`, this.motion ?? null);
    }
  }
}

export function createFeatureLayer(
  features: ReadonlyArray<AtlasFeature>,
  filters: Filters,
  art: MapArt | undefined,
  dense = false,
  separateLabels = false,
): VectorLayer<Cluster> {
  const state: PinLayerState = {
    inventory: features,
    regionPins: undefined,
    filters,
    selected: undefined,
    labels: new Map(),
    separateLabels,
    placeNames: true,
    grouped: true,
    split: 0,
    hovered: undefined,
    indoor: NO_INDOOR,
    indoorPins: undefined,
    indoorLevelOf: undefined,
    progress: EMPTY_PROGRESS,
    hasProgress: false,
    aliases: EMPTY_ALIASES,
    hideFound: false,
    dataVersion: 0,
    lookVersion: 0,
    badgeVersion: 0,
    entering: undefined,
    groupVersion: 0,
    // The map's pixel ratio is fixed when it is made (section 7.3).
    styles: new PinStyles(
      art,
      readMapTokens(document.documentElement),
      window.devicePixelRatio,
      () => i18next.language,
    ),
    features: new WeakMap(),
  };
  const pins = features.map((feature, order) => mapPin(state, feature, order));
  const orderOf = (member: FeatureLike) => state.features.get(member)?.order;
  // Reusable singleton clusters: avoids allocating thousands of Features and Points across zoom steps.
  const singletons = new WeakMap<
    PinFeature,
    {
      readonly x: number;
      readonly y: number;
      readonly feature: AtlasFeature;
      readonly cluster: Feature;
    }
  >();
  // The members in source order; every change to membership makes new clusters.
  const makeCluster = (point: Point, members: Array<PinFeature>): Feature => {
    if (members.length === 1) {
      const only = members[0];
      const feature = stamped(silentCluster(point));
      const entry = only === undefined ? undefined : state.features.get(only);
      clusterFacts.set(
        feature,
        entry === undefined
          ? { members: [], pins: members, shared: undefined }
          : { members: [entry.feature], pins: members, shared: entry.feature.pinType },
      );
      return feature;
    }
    const ordered = members.toSorted((one, other) => (orderOf(one) ?? 0) - (orderOf(other) ?? 0));
    const feature = stamped(silentCluster(point));
    const atlas: Array<AtlasFeature> = [];
    let shared: string | undefined;
    let mixed = false;
    for (let i = 0; i < ordered.length; i++) {
      const member = ordered[i];
      const entry = member === undefined ? undefined : state.features.get(member);
      if (entry === undefined) continue;
      const pin = entry.feature;
      atlas.push(pin);
      if (shared === undefined && !mixed) shared = pin.pinType;
      else if (pin.pinType !== shared) {
        shared = undefined;
        mixed = true;
      }
    }
    clusterFacts.set(feature, { members: atlas, pins: ordered, shared });
    return feature;
  };
  const makeSingleton = (pin: PinFeature, x: number, y: number): Feature => {
    const entry = state.features.get(pin);
    const cached = singletons.get(pin);
    if (
      cached !== undefined &&
      cached.x === x &&
      cached.y === y &&
      entry !== undefined &&
      cached.feature === entry.feature
    ) {
      return cached.cluster;
    }
    const feature = stamped(silentCluster(new Point([x, y])));
    clusterFacts.set(
      feature,
      entry === undefined
        ? { members: [], pins: [pin], shared: undefined }
        : { members: [entry.feature], pins: [pin], shared: entry.feature.pinType },
    );
    if (entry !== undefined) {
      singletons.set(pin, { x, y, feature: entry.feature, cluster: feature });
    }
    return feature;
  };
  const source = new VectorSource<PinFeature>({ features: pins });
  const cluster = new PinCluster(
    {
      distance: dense ? DENSE_CELL : CLUSTER_DISTANCE,
      source,
      geometryFunction: (pin) => {
        const entry = state.features.get(pin);
        if (entry === undefined) return null;
        // Before clustering, so a pin on a level not drawn neither counts nor answers a click.
        if (!isVisible(entry.feature, state.filters)) return null;
        if (state.hideFound && isFound(state, entry.feature.id)) return null;
        if (!state.indoor.allLevels && indoorShown(state.indoor, entry.feature).hidden) return null;
        return pin.getGeometry() ?? null;
      },
      createCluster: makeCluster,
    },
    () =>
      state.selected === undefined
        ? undefined
        : (source.getFeatureById(state.selected) ?? undefined),
    makeCluster,
    makeSingleton,
    () => state,
    dense,
    (pin) => {
      const entry = state.features.get(pin);
      return entry !== undefined && isFastTravel(entry.feature.pinType);
    },
    orderOf,
  );
  const layer = new ZoomFrozenLayer(
    {
      source: cluster,
      zIndex: PIN_LAYER_Z,
      properties: { overlay: PIN_OVERLAY },
      // Drawn on every frame of a drag or a pan; an animated zoom keeps its start's clusters, drawn
      // for the frame's extent, and the pins recluster once it lands (docs/ui.md section 7.2).
      updateWhileInteracting: true,
      renderBuffer: PIN_RENDER_BUFFER,
      renderOrder: byDrawOrder,
      style: (feature) => {
        if (cluster.motion?.hidden.has(feature) === true) return undefined;
        const leader = cluster.spread?.leaders.get(feature);
        const styles = styleOf(state, feature);
        return leader === undefined
          ? styles
          : [...leader, ...(Array.isArray(styles) ? styles : [styles])];
      },
    },
    Number.POSITIVE_INFINITY,
    (resolution) => cluster.sameDrawKey(resolution),
  );
  const pinsDrawn = () => {
    if ((cluster.getSource()?.getFeatures().length ?? 0) === 0) return;
    layer.un("postrender", pinsDrawn);
    markMilestone("atlas:pins-drawn");
  };
  layer.on("postrender", pinsDrawn);
  layer.on("postrender", (event) => {
    const { frameState } = event;
    if (cluster.motion === undefined || frameState === undefined) return;
    const motion = startedAt(cluster.motion, frameState.time);
    cluster.motion = motion;
    // OpenLayers hands postrender the full-opacity target, not the layer's dimmed canvas
    // (docs/ui.md 6.22), so a glide on a dimmed layer takes the layer's opacity itself.
    const context = event.context as CanvasRenderingContext2D | undefined;
    const alpha = context?.globalAlpha ?? 1;
    if (context !== undefined) context.globalAlpha = alpha * layer.getOpacity();
    const done = drawGlides(event, motion, (feature) => styleOf(state, feature), PIN_RENDER_BUFFER);
    if (context !== undefined) context.globalAlpha = alpha;
    if (!done) {
      frameState.animate = true;
      return;
    }
    // One restyle when the glide ends draws the clusters it hid and their names; mid-zoom it is
    // built at the clusters' own resolution, so nothing reclusters.
    cluster.motion = undefined;
    layer.changed();
  });
  states.set(layer, state);
  return layer;
}

const recluster = (layer: VectorLayer<Cluster>): void => {
  const state = stateOf(layer);
  state.hovered = undefined;
  state.dataVersion += 1;
  state.groupVersion += 1;
  layer.getSource()?.refresh();
};

export function setLayerFeatures(
  layer: VectorLayer<Cluster>,
  features: ReadonlyArray<AtlasFeature>,
): void {
  const state = stateOf(layer);
  const cluster = layer.getSource();
  const source = cluster?.getSource();
  if (state.inventory === features || !cluster || !source) return;
  state.inventory = features;
  state.indoorPins = undefined;
  state.indoorLevelOf = undefined;
  state.hovered = undefined;
  state.dataVersion += 1;
  state.lookVersion += 1;
  state.groupVersion += 1;
  // Detached first, so a kept pin that moves does not recluster the layer.
  cluster.setSource(null);
  // Pins whose ids stay are kept, so toggling one herb kind does not rebuild every herb pin.
  const gone = new Map(source.getFeatures().map((pin) => [pin.getId(), pin]));
  const added: Array<PinFeature> = [];
  const pins = features.map((feature, order) => {
    const kept = gone.get(feature.id);
    if (kept === undefined) {
      const pin = mapPin(state, feature, order);
      added.push(pin);
      return pin;
    }
    gone.delete(feature.id);
    state.features.set(kept, { feature, order });
    const { x, y } = feature.position;
    const geometry = kept.getGeometry();
    const [oldX, oldY] = geometry instanceof Point ? geometry.getCoordinates() : [];
    if (oldX !== x || oldY !== y) kept.setGeometry(new Point([x, y]));
    return kept;
  });
  // The spatial index removes one pin at a time, slower than loading the rest anew.
  if (gone.size > pins.length - added.length) {
    source.clear(true);
    source.addFeatures(pins);
  } else {
    source.removeFeatures([...gone.values()]);
    source.addFeatures(added);
  }
  cluster.setSource(source);
}

export function setLayerFilters(layer: VectorLayer<Cluster>, filters: Filters): void {
  const state = stateOf(layer);
  const old = state.filters;
  state.filters = filters;
  if (
    old.hiddenCategories === filters.hiddenCategories &&
    old.hiddenExpansions === filters.hiddenExpansions &&
    old.pinTypeOverrides === filters.pinTypeOverrides
  )
    return;
  recluster(layer);
}

export function setLayerProgress(
  layer: VectorLayer<Cluster>,
  progress: Progress,
  aliases: ProgressAliases,
  hideFound: boolean,
): void {
  const state = stateOf(layer);
  if (state.progress === progress && state.aliases === aliases && state.hideFound === hideFound)
    return;
  const wasHidden = state.hideFound;
  state.lookVersion += 1;
  state.progress = progress;
  state.hasProgress = Object.keys(progress.entries).length > 0;
  state.aliases = aliases;
  state.hideFound = hideFound;
  if (wasHidden || hideFound) recluster(layer);
  else {
    state.dataVersion += 1;
    layer.changed();
  }
}

export function setLayerSelection(
  layer: VectorLayer<Cluster>,
  selected: FeatureId | undefined,
): void {
  const state = stateOf(layer);
  const source = layer.getSource()?.getSource();
  const own =
    selected !== undefined && source?.getFeatureById(selected) != null ? selected : undefined;
  if (state.selected === own) return;
  state.selected = own;
  state.hovered = undefined;
  state.dataVersion += 1;
  state.lookVersion += 1;
  const cluster = layer.getSource();
  if (cluster instanceof PinCluster) cluster.select();
  layer.changed();
}

export function setLayerArt(layer: VectorLayer<Cluster>, art: MapArt | undefined): void {
  const state = stateOf(layer);
  state.styles.setArt(art);
  state.dataVersion += 1;
  state.lookVersion += 1;
  layer.changed();
}

export function setLayerLabels(
  layer: VectorLayer<Cluster>,
  labels: ReadonlyMap<FeatureId, string>,
): void {
  const state = stateOf(layer);
  state.labels = labels;
  state.dataVersion += 1;
  state.lookVersion += 1;
  layer.changed();
}

export function setPlaceNames(layer: BaseLayer, shown: boolean): void {
  const state = stateOf(layer);
  state.placeNames = shown;
  state.dataVersion += 1;
  state.lookVersion += 1;
  layer.changed();
}

export const layerDataVersion = (layer: BaseLayer): number => stateOf(layer).dataVersion;
export const layerLookVersion = (layer: BaseLayer): number => stateOf(layer).lookVersion;
export const layerBadgeVersion = (layer: BaseLayer): number => stateOf(layer).badgeVersion;
export function enteringPins(layer: BaseLayer, time: number): Entering | undefined {
  const state = stateOf(layer);
  if (state.entering && (time - state.entering.at >= ENTER_FADE_MS || prefersReducedMotion()))
    state.entering = undefined;
  if (state.entering) state.entering.drawnAt = time;
  return state.entering;
}

export const layerHovered = (layer: BaseLayer): FeatureLike | undefined => stateOf(layer).hovered;

export function placeOf(layer: BaseLayer, pin: FeatureLike) {
  const state = stateOf(layer);
  if (!state.placeNames) return undefined;
  const { members } = factsOf(pin);
  const [feature] = members;
  if (members.length !== 1 || feature === undefined) return undefined;
  const text = state.labels.get(feature.id);
  if (text === undefined || !isVisible(feature, state.filters)) return undefined;
  return { feature, text, active: feature.id === state.selected || pin === state.hovered };
}

const restingStyles = (state: PinLayerState, pin: FeatureLike): Array<Style> => {
  const styles = styleOf(state, pin, true);
  return Array.isArray(styles) ? styles : [styles];
};

const inkBoxOf = (state: PinLayerState, styles: ReadonlyArray<Style>): RestingBox =>
  styles.reduce<RestingBox>(
    (box, style) => {
      const ink = state.styles.inkBox(style);
      if (ink === undefined) return box;
      return [
        Math.min(box[0], ink[0]),
        Math.min(box[1], ink[1]),
        Math.max(box[2], ink[2]),
        Math.max(box[3], ink[3]),
      ];
    },
    [0, 0, 0, 0],
  );

// The pin's ink at rest, in CSS px round its anchor: what covers a name drawn under it.
export function pinInkBox(layer: BaseLayer, pin: FeatureLike): RestingBox {
  const state = stateOf(layer);
  return inkBoxOf(state, restingStyles(state, pin));
}

export function placeLabelStyle(
  layer: BaseLayer,
  pin: FeatureLike,
  name: string,
  side: LabelSide = "below",
  placed = false,
): Style {
  const state = stateOf(layer);
  const resting = restingStyles(state, pin);
  const glowBottom = resting.reduce(
    (bottom, style) => Math.max(bottom, state.styles.restingBox(style)?.[3] ?? 0),
    0,
  );
  return state.styles.placeLabel(
    plainGameText(name).replaceAll(/\s+/gu, " ").trim(),
    inkBoxOf(state, resting),
    Math.ceil(glowBottom),
    side,
    placed,
  );
}

export function setLayerGrouping(layer: VectorLayer<Cluster>, grouped: boolean): void {
  stateOf(layer).grouped = grouped;
  recluster(layer);
}

const sameBadge = (a: LevelBadge | undefined, b: LevelBadge | undefined): boolean =>
  a === b ||
  (a !== undefined && b !== undefined && a.number === b.number && a.direction === b.direction);

const indoorPinsOf = (
  state: PinLayerState,
  levelOf: IndoorPins["levelOf"],
): ReadonlyArray<AtlasFeature> => {
  if (levelOf === NO_INDOOR.levelOf) return [];
  if (state.indoorPins !== undefined && state.indoorLevelOf === levelOf) return state.indoorPins;
  const list = state.inventory.filter((feature) => levelOf(feature) !== undefined);
  state.indoorPins = list;
  state.indoorLevelOf = levelOf;
  return list;
};

export function setLayerIndoor(
  layer: VectorLayer<Cluster>,
  indoor: IndoorPins,
  inFrame = false,
): void {
  const state = stateOf(layer);
  const prev = state.indoor;
  const oldLevels = prev.shown;
  if (
    prev.levelOf === indoor.levelOf &&
    prev.allLevels === indoor.allLevels &&
    (oldLevels === indoor.shown ||
      (oldLevels.size === indoor.shown.size &&
        Array.from(oldLevels).every(([plan, level]) => indoor.shown.get(plan) === level)))
  )
    return;
  const prevPins = indoorPinsOf(state, prev.levelOf);
  const nextPins = prev.levelOf === indoor.levelOf ? prevPins : indoorPinsOf(state, indoor.levelOf);
  state.indoor = indoor;
  const affected =
    prev.levelOf === indoor.levelOf ? nextPins : Array.from(new Set([...prevPins, ...nextPins]));
  let hiddenChanged = false;
  let badgeChanged = false;
  const now = Date.now();
  const shownNow = new Map<AtlasFeature, number>();
  let latest = 0;
  for (let i = 0; i < affected.length; i++) {
    const feature = affected[i];
    if (feature === undefined) continue;
    const before = levelShown(prev.levelOf(feature), prev.shown);
    const after = levelShown(indoor.levelOf(feature), indoor.shown);
    const beforeHidden = !prev.allLevels && before.hidden;
    const afterHidden = !indoor.allLevels && after.hidden;
    if (beforeHidden !== afterHidden) hiddenChanged = true;
    const since = beforeHidden ? now : state.entering?.pins.get(feature);
    if (!afterHidden && since !== undefined && now - since < ENTER_FADE_MS) {
      shownNow.set(feature, since);
      latest = Math.max(latest, since);
    }
    if (!sameBadge(before.badge, after.badge)) badgeChanged = true;
  }
  // Badges are drawn apart from the GL layer's kept lists, so a level change keeps those lists.
  if (badgeChanged) state.badgeVersion += 1;
  if (hiddenChanged) {
    state.entering =
      shownNow.size === 0 || prefersReducedMotion() ? undefined : { pins: shownNow, at: latest };
    const cluster = layer.getSource();
    if (inFrame && cluster instanceof PinCluster) {
      state.hovered = undefined;
      state.dataVersion += 1;
      state.groupVersion += 1;
      cluster.regroupNextFrame();
      layer.changed();
    } else recluster(layer);
  } else if (badgeChanged) {
    state.dataVersion += 1;
    layer.changed();
  }
}

export function setLayerShownLevels(layer: BaseLayer, shown: ReadonlyMap<string, number>): void {
  if (isClusterLayer(layer)) setLayerIndoor(layer, { ...stateOf(layer).indoor, shown }, true);
}

const isClusterLayer = (layer: BaseLayer): layer is VectorLayer<Cluster> =>
  layer instanceof VectorLayer && layer.getSource() instanceof Cluster;

export function setLayerSplitResolution(layer: VectorLayer<Cluster>, resolution: number): void {
  stateOf(layer).split = resolution;
  recluster(layer);
}

// The map already shows this pin's name, as its label or as the selection's card.
export function nameShown(layer: BaseLayer, cluster: FeatureLike): boolean {
  const state = stateOf(layer);
  const [only] = factsOf(cluster).members;
  return (
    only !== undefined &&
    (only.id === state.selected ||
      (state.separateLabels ? placeOf(layer, cluster) !== undefined : state.labels.has(only.id)))
  );
}

// Where each gliding cluster is drawn at `time`, by its members; empty when nothing glides.
export function pinGlides(
  layer: BaseLayer,
  time = Date.now(),
): Array<{ readonly members: ReadonlyArray<FeatureId>; readonly at: Coordinate }> {
  const source = layer instanceof VectorLayer ? layer.getSource() : null;
  const motion = source instanceof PinCluster ? source.motion : undefined;
  if (motion === undefined) return [];
  return glidesAt(motion, time).map(({ feature, at }) => ({
    members: clusterMembers(feature),
    at,
  }));
}

export function pinsGliding(layer: BaseLayer): boolean {
  const source = layer instanceof VectorLayer ? layer.getSource() : null;
  return source instanceof PinCluster && source.motion !== undefined;
}

// A cluster drawn gliding is left out of the layer's frame, its name too.
export function gliding(layer: BaseLayer, cluster: FeatureLike): boolean {
  const source = layer instanceof VectorLayer ? layer.getSource() : null;
  return source instanceof PinCluster && source.motion?.hidden.has(cluster) === true;
}

// Restyles without clustering again, which would replace the hovered cluster.
export function setLayerHover(layer: BaseLayer, cluster: FeatureLike | undefined): void {
  const state = stateOf(layer);
  if (state.hovered === cluster) return;
  state.hovered = cluster;
  layer.changed();
}

export function refreshLayerTokens(layer: VectorLayer<Cluster>): void {
  const state = stateOf(layer);
  state.styles.setTokens(readMapTokens(document.documentElement));
  state.dataVersion += 1;
  state.lookVersion += 1;
  layer.changed();
}

// A group's badge, or a pin worth less than a top-ranked place's name.
export function yieldsToName(cluster: FeatureLike): boolean {
  const { members } = factsOf(cluster);
  const [only] = members;
  return members.length > 1 || (only !== undefined && LOW_VALUE.has(only.pinType));
}

export interface PlaceRanks {
  // How many of the region's pins lie within HUB_METRES of each signpost and harbour.
  readonly scores: ReadonlyMap<FeatureId, number>;
  // The top quarter of them by that count, those with any.
  readonly top: ReadonlySet<FeatureId>;
}

const ranks = new WeakMap<ReadonlyArray<AtlasFeature>, PlaceRanks>();

// The region's pin file ranks the places, not the pins the map holds, so neither a filter nor
// the merchant list changes a rank; a merchant's Gwent player is its one pin there.
export function setLayerRegionPins(
  layer: VectorLayer<Cluster>,
  pins: ReadonlyArray<AtlasFeature>,
): void {
  const state = stateOf(layer);
  if (state.regionPins === pins) return;
  state.regionPins = pins;
  state.dataVersion += 1;
  state.lookVersion += 1;
  layer.changed();
}

export function placeRanks(layer: BaseLayer): PlaceRanks {
  const { inventory, regionPins = inventory } = stateOf(layer);
  const known = ranks.get(regionPins);
  if (known !== undefined) return known;
  const grid = new Map<number | string, AtlasFeature[]>();
  for (const pin of regionPins) {
    if (LOW_VALUE.has(pin.pinType)) continue;
    const key = gridKey(
      Math.floor(pin.position.x / HUB_METRES),
      Math.floor(pin.position.y / HUB_METRES),
    );
    const cell = grid.get(key);
    if (cell) cell.push(pin);
    else grid.set(key, [pin]);
  }
  const scores = new Map<FeatureId, number>();
  for (const place of regionPins) {
    if (!isFastTravel(place.pinType)) continue;
    const { x, y } = place.position;
    const cx = Math.floor(x / HUB_METRES);
    const cy = Math.floor(y / HUB_METRES);
    let score = 0;
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        const cell = grid.get(gridKey(cx + dx, cy + dy));
        if (!cell) continue;
        for (const other of cell)
          if (
            other !== place &&
            (other.position.x - x) ** 2 + (other.position.y - y) ** 2 <= HUB_METRES ** 2
          )
            score++;
      }
    scores.set(place.id, score);
  }
  const ranked = [...scores].filter(([, score]) => score > 0).sort(([, a], [, b]) => b - a);
  const top = new Set(ranked.slice(0, Math.ceil(scores.size / HUB_SHARE)).map(([id]) => id));
  const result = { scores, top };
  ranks.set(regionPins, result);
  return result;
}

export function clusterMembers(cluster: FeatureLike): ReadonlyArray<FeatureId> {
  return factsOf(cluster).members.map((member) => member.id);
}

export function clusterFeatures(cluster: FeatureLike): ReadonlyArray<AtlasFeature> {
  return factsOf(cluster).members;
}

// The box of the unselected sprite, plus `tolerance`. The selected sprite's glow is
// decoration, so a hit on the glow is not a hit on the pin (docs/ui.md section 12).
export function withinRestingSprite(
  layer: BaseLayer,
  cluster: FeatureLike,
  dx: number,
  dy: number,
  tolerance: number,
): boolean {
  const state = stateOf(layer);
  const styles = styleOf(state, cluster, true);
  return (Array.isArray(styles) ? styles : [styles]).some((style) => {
    const box = state.styles.restingBox(style);
    if (box === undefined) return false;
    const [left, top, right, bottom] = box;
    return (
      dx >= left - tolerance &&
      dx <= right + tolerance &&
      dy >= top - tolerance &&
      dy <= bottom + tolerance
    );
  });
}

export function pinsNearExtent(
  layer: BaseLayer,
  coordinate: Coordinate,
  resolution: number,
  rotation: number,
  tolerance: number,
): Extent | undefined {
  const source = layer instanceof VectorLayer ? layer.getSource() : null;
  if (!(source instanceof Cluster)) return undefined;
  const [left, top, right, bottom] = stateOf(layer).styles.reach();
  const [x = 0, y = 0] = coordinate;
  if (rotation !== 0) {
    // Sprites stay upright on a turned map, so their box reaches its farthest corner any way.
    const radius =
      (Math.hypot(Math.max(-left, right), Math.max(-top, bottom)) + tolerance) * resolution;
    return [x - radius, y - radius, x + radius, y + radius];
  }
  return [
    x - (right + tolerance) * resolution,
    y + (top - tolerance) * resolution,
    x + (tolerance - left) * resolution,
    y + (bottom + tolerance) * resolution,
  ];
}

// Candidates from the spatial index, not OpenLayers' canvas read per pin in the render buffer.
export function pinsNear(
  layer: BaseLayer,
  coordinate: Coordinate,
  resolution: number,
  rotation: number,
  tolerance: number,
  snapshot?: RBush<Feature>,
): Array<FeatureLike> {
  const source = layer instanceof VectorLayer ? layer.getSource() : null;
  const extent = pinsNearExtent(layer, coordinate, resolution, rotation, tolerance);
  if (!(source instanceof Cluster) || extent === undefined) return [];
  return snapshot?.getInExtent(extent) ?? source.getFeaturesInExtent(extent);
}

const pinClusterOf = (layer: BaseLayer): PinCluster | undefined => {
  const source = layer instanceof VectorLayer ? layer.getSource() : null;
  return source instanceof PinCluster ? source : undefined;
};

// docs/ui.md section 7.2: only ungrouped pins spread; grouping stacks them in a card instead.
export function spreadable(layer: BaseLayer): boolean {
  const source = pinClusterOf(layer);
  return source !== undefined && !source.dense && !stateOf(layer).grouped;
}

// docs/ui.md section 7.2: the leader's line widths and its dot's radius, in CSS px.
const LEADER_WIDTH = 1;
const LEADER_CASING = 3;
const LEADER_DOT = 2.5;

// Spreads `clusters` to `spots` and returns the clusters drawn there now. Leaders run from each
// spot back to the pin's own, under every pin of the layer, and are not hit-tested.
export function spreadPins(
  layer: BaseLayer,
  clusters: ReadonlyArray<FeatureLike>,
  spots: ReadonlyArray<Coordinate>,
  resolution: number,
): ReadonlyArray<FeatureLike> {
  const source = pinClusterOf(layer);
  if (source === undefined) return [];
  const { outline, label } = stateOf(layer).styles.leaderColours();
  const casing = new Stroke({ color: outline, width: LEADER_CASING });
  const line = new Stroke({ color: label, width: LEADER_WIDTH });
  const fill = new Fill({ color: label });
  const leader = (from: Coordinate, to: Coordinate): ReadonlyArray<Style> => {
    const path = new LineString([from, to]);
    // A circle, not a point image: the hit test reads only point images (selection.ts, drawnNear).
    const dot = new Circle(to, LEADER_DOT * resolution);
    return [
      new Style({ geometry: path, stroke: casing, zIndex: -1 }),
      new Style({ geometry: path, stroke: line, zIndex: -1 }),
      new Style({
        geometry: dot,
        fill,
        stroke: new Stroke({ color: outline, width: LEADER_WIDTH }),
        zIndex: -1,
      }),
    ];
  };
  return source.spreadOut(
    clusters.filter((cluster) => cluster instanceof Feature),
    spots,
    leader,
    !prefersReducedMotion(),
  );
}

export function collapsePins(layer: BaseLayer): void {
  pinClusterOf(layer)?.collapse(!prefersReducedMotion());
}

// What a hit test reads of a pin: a spread pin answers at its spot while it still eases there.
export function hitStyles(layer: BaseLayer, pin: FeatureLike, resolution: number): Array<Style> {
  const entering = stateOf(layer).entering;
  if (
    entering &&
    layer instanceof ZoomFrozenLayer &&
    layer.drawnByGl() &&
    entering.drawnAt === entering.at &&
    clusterFeatures(pin).every((member) => entering.pins.get(member) === entering.at)
  )
    return [];
  if (pinClusterOf(layer)?.spread?.leaders.has(pin) === true) {
    const styles = styleOf(stateOf(layer), pin);
    return Array.isArray(styles) ? styles : [styles];
  }
  const style = layer instanceof VectorLayer ? layer.getStyleFunction() : undefined;
  return [style?.(pin, resolution) ?? []].flat();
}

// The clusters drawn spread out now, or empty.
export function spreadClusters(layer: BaseLayer): ReadonlyArray<FeatureLike> {
  return pinClusterOf(layer)?.spread?.moved ?? [];
}

// What the GL pin layer (gl/scene.ts) reads of a pin layer.
export const pinClusterSource = (layer: BaseLayer): PinCluster | undefined => pinClusterOf(layer);

export type PinClusterSource = PinCluster;

// Whether the layer's place names are drawn apart from its pins, as `placeOf` gives them.
export const layerDrawsNames = (layer: BaseLayer): boolean => stateOf(layer).separateLabels;

// What the 3D view groups on the screen instead of on the ground.
export interface ScenePins {
  // Changes with the pins shown and the grouping, not with how a pin looks.
  readonly key: string;
  readonly pins: ReadonlyArray<Feature<Point>>;
  readonly xs: Float64Array;
  readonly ys: Float64Array;
  // Fast travel, which never joins a group.
  readonly alone: Uint8Array;
  readonly selected: FeatureId | undefined;
  // The CSS px within which pins join.
  readonly distance: number;
}

export function scenePins(layer: BaseLayer, resolution: number): ScenePins | undefined {
  const source = pinClusterOf(layer);
  if (source === undefined) return undefined;
  const state = stateOf(layer);
  const visible = source.visiblePins();
  const apart = (!source.dense && !state.grouped) || resolution <= state.split * SPLIT_TOLERANCE;
  const distance = apart ? STACK_DISTANCE : source.dense ? DENSE_CELL : CLUSTER_DISTANCE;
  return {
    ...visible,
    key: `${getUid(source)}|${visible.version}|${visible.sourceRevision}|${state.selected ?? ""}|${distance}`,
    selected: state.selected,
    distance,
  };
}

// A group the 3D view made, with the looks, hover and members of a 2D one.
export const sceneCluster = (
  layer: BaseLayer,
  pins: ReadonlyArray<Feature<Point>>,
  at: Coordinate,
): Feature | undefined => pinClusterOf(layer)?.clusterOf(pins, at);

// The clusters as they draw now, bottom first, and the epoch of the kept step lists they come from.
export const drawnClusters = (layer: BaseLayer): ReadonlyArray<FeatureLike> =>
  pinClusterOf(layer)?.drawList() ?? [];

// A cluster's own look, the selection's glow included; the hovered look is drawn over it.
export const baseStyles = (layer: BaseLayer, cluster: FeatureLike): Style | Array<Style> =>
  styleOf(stateOf(layer), cluster, false, true);

export const hoverStyles = (layer: BaseLayer, cluster: FeatureLike): Style | Array<Style> =>
  styleOf(stateOf(layer), cluster);

// The GL layer's kept lists draw each cluster without its level badge, which follows the drawn
// levels and is drawn apart (gl/scene.ts).
export const unbadgedStyles = (layer: BaseLayer, cluster: FeatureLike): Style | Array<Style> =>
  styleOf(stateOf(layer), cluster, false, true, false);

// A lone pin that has a floor, so it may carry a level badge.
export function mayHaveBadge(layer: BaseLayer, cluster: FeatureLike): boolean {
  const { members } = factsOf(cluster);
  const [only] = members;
  return (
    members.length === 1 && only !== undefined && stateOf(layer).indoor.levelOf(only) !== undefined
  );
}

// The level badge a lone indoor pin draws now, or undefined.
export function levelBadgeStyle(layer: BaseLayer, cluster: FeatureLike): Style | undefined {
  const state = stateOf(layer);
  const { members } = factsOf(cluster);
  const [only] = members;
  if (members.length !== 1 || only === undefined) return undefined;
  const { badge } = indoorShown(state.indoor, only);
  if (badge === undefined) return undefined;
  const selected = state.selected === only.id;
  const styles = state.styles.pin(only.pinType, selected, false, badge, isFound(state, only.id));
  return Array.isArray(styles) ? styles.at(-1) : undefined;
}

export function sceneFloor(layer: BaseLayer, pin: PinFeature): IndoorAt | undefined {
  const state = stateOf(layer);
  const place = state.features.get(pin);
  return place && state.indoor.levelOf(place.feature);
}

export function sceneHeight(
  layer: BaseLayer,
  pin: PinFeature,
  inside: boolean,
): number | undefined {
  const feature = stateOf(layer).features.get(pin)?.feature;
  if (!feature || (feature.pinType !== "Entrance" && !(inside && feature.floorId)))
    return undefined;
  return feature.position.z;
}

export const layerLevelOf = (layer: BaseLayer): IndoorPins["levelOf"] =>
  stateOf(layer).indoor.levelOf;

// The leader lines of an open spread, by the stand-in they lead from.
export const spreadLeaders = (layer: BaseLayer): ReadonlyMap<FeatureLike, ReadonlyArray<Style>> =>
  pinClusterOf(layer)?.spread?.leaders ?? new Map();

// The GL pin layer's hold on a layer's glides: the clock starts with the frame, and a glide that
// has ended is cleared and its layer restyled, as the canvas path's postrender does.
export function frameGlides(layer: BaseLayer, time: number): PinMotion | undefined {
  const source = pinClusterOf(layer);
  const motion = source?.motion;
  if (source === undefined || motion === undefined) return undefined;
  const started = startedAt(motion, time);
  if (prefersReducedMotion() || time - started.start >= GLIDE_MS) {
    source.motion = undefined;
    layer.changed();
    return undefined;
  }
  source.motion = started;
  return started;
}
