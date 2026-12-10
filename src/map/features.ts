import i18next from "i18next";
import Feature, { type FeatureLike } from "ol/Feature";
import { boundingExtent, type Extent } from "ol/extent";
import Point from "ol/geom/Point";
import type BaseLayer from "ol/layer/Base";
import VectorLayer from "ol/layer/Vector";
import type Projection from "ol/proj/Projection";
import Cluster, { type Options as ClusterOptions } from "ol/source/Cluster";
import VectorSource from "ol/source/Vector";
import type Style from "ol/style/Style";
import type { FeatureId, Feature as AtlasFeature } from "../data/schema.ts";
import type { Filters } from "../state/preferences.ts";
import { isVisible } from "./filters.ts";
import { PIN_LAYER_Z } from "./layer-order.ts";
import type { PinArtSet } from "./pin-art.ts";
import { PinStyles } from "./symbols.ts";
import { readMapTokens } from "./tokens.ts";

export const PIN_OVERLAY = "pins";
// docs/ui.md section 12.
export const CLUSTER_DISTANCE = 40;
// docs/ui.md section 7.2: the zoom levels, counted from the deepest, where clusters split.
export const SPLIT_LEVELS = 1;

export const splitResolution = (minResolution: number): number => minResolution * 2 ** SPLIT_LEVELS;
// docs/ui.md section 7.2: pins this close at the split zoom stack, since no zoom tells them apart.
export const STACK_DISTANCE = 8;

// docs/ui.md section 7.2: half the game's 478 px label field, so a pin past the edge draws its name.
export const PIN_RENDER_BUFFER = 250;

// Zoom steps leave a resolution a rounding error away from the limit it was meant to reach.
const SPLIT_TOLERANCE = 1 + 1e-9;

type PinFeature = Feature<Point>;

// Filters, selection and labels live on the layer, not in React state, so a change restyles without a re-render.
interface PinLayerState {
  inventory: ReadonlyArray<AtlasFeature>;
  filters: Filters;
  selected: FeatureId | undefined;
  labels: ReadonlyMap<FeatureId, string>;
  grouped: boolean;
  split: number;
  hovered: FeatureLike | undefined;
  readonly styles: PinStyles;
  readonly features: WeakMap<
    FeatureLike,
    { readonly feature: AtlasFeature; readonly order: number }
  >;
}

const states = new WeakMap<BaseLayer, PinLayerState>();

const stateOf = (layer: BaseLayer): PinLayerState => {
  const state = states.get(layer);
  if (state === undefined) throw new Error("not a layer of createFeatureLayer");
  return state;
};

function mapPins(state: PinLayerState, features: ReadonlyArray<AtlasFeature>): Array<PinFeature> {
  return features.map((feature, order) => {
    const pin: PinFeature = new Feature(new Point([feature.position.x, feature.position.y]));
    pin.setId(feature.id);
    state.features.set(pin, { feature, order });
    return pin;
  });
}

interface ClusterFacts {
  readonly members: ReadonlyArray<AtlasFeature>;
  readonly shared: string | undefined;
}

const clusterFacts = new WeakMap<FeatureLike, ClusterFacts>();

const NO_FACTS: ClusterFacts = { members: [], shared: undefined };

const factsOf = (cluster: FeatureLike): ClusterFacts => clusterFacts.get(cluster) ?? NO_FACTS;

function styleOf(
  state: PinLayerState,
  cluster: FeatureLike,
  resting = false,
): Style | Array<Style> {
  const { members, shared } = factsOf(cluster);
  const selected = !resting && members.some((member) => member.id === state.selected);
  const hovered = !resting && cluster === state.hovered;
  const [only] = members;
  if (members.length === 1 && only !== undefined) {
    const pin = state.styles.pin(only.pinType, selected, hovered);
    const text = state.labels.get(only.id);
    if (text === undefined) return pin;
    return [...(Array.isArray(pin) ? pin : [pin]), state.styles.label(text, selected || hovered)];
  }
  return state.styles.cluster(members.length, shared, selected, hovered);
}

interface ClusterMode {
  readonly grouped: boolean;
  readonly split: number;
}

// The selected pin is its own cluster, drawn over its glow, and the pins it would have
// joined cluster without it (docs/ui.md section 7.2).
class PinCluster extends Cluster<PinFeature> {
  private readonly selectedPin: () => PinFeature | undefined;
  private readonly makeCluster: (point: Point, members: Array<PinFeature>) => Feature;
  private readonly mode: () => ClusterMode;
  private readonly dense: boolean;

  constructor(
    options: ClusterOptions<PinFeature>,
    selectedPin: () => PinFeature | undefined,
    makeCluster: (point: Point, members: Array<PinFeature>) => Feature,
    mode: () => ClusterMode,
    dense: boolean,
  ) {
    super(options);
    this.selectedPin = selectedPin;
    this.makeCluster = makeCluster;
    this.mode = mode;
    this.dense = dense;
  }

  override loadFeatures(extent: Extent, resolution: number, projection: Projection): void {
    if (!this.dense) {
      super.loadFeatures(extent, resolution, projection);
      return;
    }
    // Dense plant layers reuse clusters across the frames of a zoom (docs/ui.md section 7.2).
    const { split } = this.mode();
    const step =
      resolution <= split * SPLIT_TOLERANCE
        ? split
        : Math.max(split * Math.SQRT2, 2 ** (Math.round(2 * Math.log2(resolution)) / 2));
    super.loadFeatures(extent, step, projection);
  }

  private clusterGrid(resolution: number, distance: number): void {
    const width = resolution * distance;
    const cells = new Map<string, { x: number; y: number; members: Array<PinFeature> }>();
    for (const pin of this.source?.getFeatures() ?? []) {
      const point = this.geometryFunction(pin);
      if (point === null) continue;
      const [x = 0, y = 0] = point.getCoordinates();
      const key = `${Math.floor(x / width)},${Math.floor(y / width)}`;
      const cell = cells.get(key);
      if (cell === undefined) cells.set(key, { x, y, members: [pin] });
      else {
        cell.x += x;
        cell.y += y;
        cell.members.push(pin);
      }
    }
    for (const { x, y, members } of cells.values()) {
      const point = new Point([x / members.length, y / members.length]);
      this.features.push(this.makeCluster(point, members));
    }
  }
  protected override cluster(): void {
    if (this.resolution === undefined) return;
    const { grouped, split } = this.mode();
    if (this.dense) {
      const distance = this.resolution <= split * SPLIT_TOLERANCE ? STACK_DISTANCE : this.distance;
      this.clusterGrid(this.resolution, distance);
    } else if (!grouped) {
      for (const pin of this.source?.getFeatures() ?? []) {
        const geometry = this.geometryFunction(pin);
        if (geometry !== null) this.features.push(this.makeCluster(geometry.clone(), [pin]));
      }
    } else {
      // At the split zoom only pins at about one spot stay together (docs/ui.md section 7.2).
      const distance = this.distance;
      if (this.resolution <= split * SPLIT_TOLERANCE) this.distance = STACK_DISTANCE;
      super.cluster();
      this.distance = distance;
    }
    const pin = this.selectedPin();
    const geometry = pin?.getGeometry();
    if (pin === undefined || geometry === undefined) return;
    this.features.push(this.makeCluster(new Point(geometry.getCoordinates()), [pin]));
  }
}

export function createFeatureLayer(
  features: ReadonlyArray<AtlasFeature>,
  filters: Filters,
  art: PinArtSet | undefined,
  dense = false,
): VectorLayer<Cluster> {
  const state: PinLayerState = {
    inventory: features,
    filters,
    selected: undefined,
    labels: new Map(),
    grouped: true,
    split: 0,
    hovered: undefined,
    // The map's pixel ratio is fixed when it is made (section 7.3).
    styles: new PinStyles(
      art,
      readMapTokens(document.documentElement),
      window.devicePixelRatio,
      () => i18next.language,
    ),
    features: new WeakMap(),
  };
  const pins = mapPins(state, features);
  const orderOf = (member: FeatureLike): number => state.features.get(member)?.order ?? 0;
  // The members in source order; every change to membership makes new clusters.
  const makeCluster = (point: Point, members: Array<FeatureLike>): Feature => {
    const ordered = members.toSorted((one, other) => orderOf(one) - orderOf(other));
    const feature = new Feature({ geometry: point, features: ordered });
    const atlas = ordered.flatMap((member) => {
      const entry = state.features.get(member);
      return entry === undefined ? [] : [entry.feature];
    });
    const [first] = atlas;
    const shared =
      first !== undefined && atlas.every((member) => member.pinType === first.pinType)
        ? first.pinType
        : undefined;
    clusterFacts.set(feature, { members: atlas, shared });
    return feature;
  };
  const source = new VectorSource<PinFeature>({ features: pins });
  const cluster = new PinCluster(
    {
      distance: CLUSTER_DISTANCE,
      source,
      geometryFunction: (pin) => {
        const entry = state.features.get(pin);
        if (entry === undefined || entry.feature.id === state.selected) return null;
        return isVisible(entry.feature, state.filters) ? (pin.getGeometry() ?? null) : null;
      },
      createCluster: makeCluster,
    },
    () =>
      state.selected === undefined
        ? undefined
        : (source.getFeatureById(state.selected) ?? undefined),
    makeCluster,
    () => state,
    dense,
  );
  const layer = new VectorLayer({
    source: cluster,
    zIndex: PIN_LAYER_Z,
    properties: { overlay: PIN_OVERLAY },
    // Drawn on every frame of a drag or zoom, not after it (docs/ui.md section 7.2).
    updateWhileInteracting: true,
    updateWhileAnimating: true,
    renderBuffer: PIN_RENDER_BUFFER,
    style: (feature) => styleOf(state, feature),
  });
  states.set(layer, state);
  return layer;
}

const recluster = (layer: VectorLayer<Cluster>): void => layer.getSource()?.refresh();

export function setLayerFeatures(
  layer: VectorLayer<Cluster>,
  features: ReadonlyArray<AtlasFeature>,
): void {
  const state = stateOf(layer);
  const cluster = layer.getSource();
  const source = cluster?.getSource();
  if (state.inventory === features || !cluster || !source) return;
  state.inventory = features;
  cluster.setSource(null);
  source.clear(true);
  source.addFeatures(mapPins(state, features));
  cluster.setSource(source);
}

export function setLayerFilters(layer: VectorLayer<Cluster>, filters: Filters): void {
  stateOf(layer).filters = filters;
  recluster(layer);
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
  recluster(layer);
}

export function setLayerArt(layer: VectorLayer<Cluster>, art: PinArtSet | undefined): void {
  stateOf(layer).styles.setArt(art);
  layer.changed();
}

export function setLayerLabels(
  layer: VectorLayer<Cluster>,
  labels: ReadonlyMap<FeatureId, string>,
): void {
  stateOf(layer).labels = labels;
  layer.changed();
}

export function setLayerGrouping(layer: VectorLayer<Cluster>, grouped: boolean): void {
  stateOf(layer).grouped = grouped;
  recluster(layer);
}

export function setLayerSplitResolution(layer: VectorLayer<Cluster>, resolution: number): void {
  stateOf(layer).split = resolution;
  recluster(layer);
}

// At and past the split zoom a cluster is a stack: no zoom separates it, so its card lists it.
export function isStackResolution(layer: BaseLayer, resolution: number): boolean {
  return resolution <= stateOf(layer).split * SPLIT_TOLERANCE;
}

// The map already shows this pin's name, as its label or as the selection's card.
export function nameShown(layer: BaseLayer, cluster: FeatureLike): boolean {
  const state = stateOf(layer);
  const [only] = factsOf(cluster).members;
  return only !== undefined && (only.id === state.selected || state.labels.has(only.id));
}

// Restyles without clustering again, which would replace the hovered cluster.
export function setLayerHover(layer: BaseLayer, cluster: FeatureLike | undefined): void {
  const state = stateOf(layer);
  if (state.hovered === cluster) return;
  state.hovered = cluster;
  layer.changed();
}

export function refreshLayerTokens(layer: VectorLayer<Cluster>): void {
  stateOf(layer).styles.setTokens(readMapTokens(document.documentElement));
  layer.changed();
}

export function clusterMembers(cluster: FeatureLike): ReadonlyArray<FeatureId> {
  return factsOf(cluster).members.map((member) => member.id);
}

export function clusterFeatures(cluster: FeatureLike): ReadonlyArray<AtlasFeature> {
  return factsOf(cluster).members;
}

export function clusterExtent(cluster: FeatureLike): Extent {
  return boundingExtent(factsOf(cluster).members.map(({ position }) => [position.x, position.y]));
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
    if (box !== undefined) {
      const [left, top, right, bottom] = box;
      return (
        dx >= left - tolerance &&
        dx <= right + tolerance &&
        dy >= top - tolerance &&
        dy <= bottom + tolerance
      );
    }
    const image = style.getImage();
    if (image === null) return false;
    const anchor = image.getAnchor();
    const size = image.getSize();
    if (anchor === null || size === null) return false;
    const [scaleX = 1, scaleY = 1] = image.getScaleArray();
    const [anchorX = 0, anchorY = 0] = anchor;
    const [width = 0, height = 0] = size;
    return (
      dx >= -anchorX * scaleX - tolerance &&
      dx <= (width - anchorX) * scaleX + tolerance &&
      dy >= -anchorY * scaleY - tolerance &&
      dy <= (height - anchorY) * scaleY + tolerance
    );
  });
}
