// The pin layer: filter, then cluster, then draw the game's symbols. OpenLayers does all three; the
// current filters, selection and labels live in one object the layer holds, not in React state.
import i18next from "i18next";
import Feature, { type FeatureLike } from "ol/Feature";
import { boundingExtent, type Extent } from "ol/extent";
import Point from "ol/geom/Point";
import type BaseLayer from "ol/layer/Base";
import VectorLayer from "ol/layer/Vector";
import Cluster, { type Options as ClusterOptions } from "ol/source/Cluster";
import VectorSource from "ol/source/Vector";
import type Style from "ol/style/Style";
import type { FeatureId, Feature as AtlasFeature } from "../data/schema.ts";
import type { Filters } from "../state/preferences.ts";
import { isVisible } from "./filters.ts";
import { PIN_LAYER_Z } from "./layer-order.ts";
import type { PinArtSet } from "./pin-art.ts";
import { PinStyles } from "./symbols.ts";
import { readMapTokens, refreshWhenMapTokensReady } from "./tokens.ts";

/** The value of the pin layer's `overlay` property: other code finds the layer by it. */
export const PIN_OVERLAY = "pins";
/** CSS px within which pins fall into one cluster. */
export const CLUSTER_DISTANCE = 40;

type PinFeature = Feature<Point>;

interface PinLayerState {
  filters: Filters;
  selected: FeatureId | undefined;
  labels: ReadonlyMap<FeatureId, string>;
  readonly styles: PinStyles;
  /** Each pin's atlas feature and its place in the source. */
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

/** What the layer needs of a cluster, recorded once when OpenLayers makes it. */
interface ClusterFacts {
  /** The members' atlas features in source order. */
  readonly members: ReadonlyArray<AtlasFeature>;
  /** The members' pin type when they all share one. */
  readonly shared: string | undefined;
}

const clusterFacts = new WeakMap<FeatureLike, ClusterFacts>();

const NO_FACTS: ClusterFacts = { members: [], shared: undefined };

/** A cluster's recorded facts; no members for anything that is not a cluster of this layer. */
const factsOf = (cluster: FeatureLike): ClusterFacts => clusterFacts.get(cluster) ?? NO_FACTS;

/**
 * A pin is its symbol, with its label if it has one; a cluster is its one type's symbol or the
 * badge. `resting` asks for the styles as they are when the cluster is not selected.
 */
function styleOf(
  state: PinLayerState,
  cluster: FeatureLike,
  resting = false,
): Style | Array<Style> {
  const { members, shared } = factsOf(cluster);
  const selected = !resting && members.some((member) => member.id === state.selected);
  const [only] = members;
  if (members.length === 1 && only !== undefined) {
    const pin = state.styles.pin(only.pinType, selected);
    const text = state.labels.get(only.id);
    if (text === undefined) return pin;
    return [...(Array.isArray(pin) ? pin : [pin]), state.styles.label(text, selected)];
  }
  return state.styles.cluster(members.length, shared, selected);
}

/**
 * OpenLayers' clustering, with the selected pin left out of it and added back as a cluster of its
 * own, so that it is drawn by itself over the game's glow (section 7.2) and the pins it would have
 * joined cluster without it.
 */
class PinCluster extends Cluster<PinFeature> {
  private readonly selectedPin: () => PinFeature | undefined;
  private readonly makeCluster: (point: Point, members: Array<PinFeature>) => Feature;

  constructor(
    options: ClusterOptions<PinFeature>,
    selectedPin: () => PinFeature | undefined,
    makeCluster: (point: Point, members: Array<PinFeature>) => Feature,
  ) {
    super(options);
    this.selectedPin = selectedPin;
    this.makeCluster = makeCluster;
  }

  protected override cluster(): void {
    super.cluster();
    if (this.resolution === undefined) return;
    const pin = this.selectedPin();
    const geometry = pin?.getGeometry();
    if (pin === undefined || geometry === undefined) return;
    this.features.push(this.makeCluster(new Point(geometry.getCoordinates()), [pin]));
  }
}

/**
 * One point feature per atlas feature, clustered by OpenLayers after the filter: a feature reaches
 * a cluster only when it is visible under the current filters. The selected feature is never
 * clustered: it is a cluster of its own, whatever the filters.
 */
export function createFeatureLayer(
  features: ReadonlyArray<AtlasFeature>,
  filters: Filters,
  art: PinArtSet | undefined,
): VectorLayer<Cluster> {
  const state: PinLayerState = {
    filters,
    selected: undefined,
    labels: new Map(),
    // The map's pixel ratio is fixed when it is made (section 7.3).
    styles: new PinStyles(
      art,
      readMapTokens(document.documentElement),
      window.devicePixelRatio,
      () => i18next.language,
    ),
    features: new WeakMap(),
  };
  const pins = features.map((feature, order) => {
    const pin: PinFeature = new Feature(new Point([feature.position.x, feature.position.y]));
    pin.setId(feature.id);
    state.features.set(pin, { feature, order });
    return pin;
  });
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
  );
  const layer = new VectorLayer({
    source: cluster,
    zIndex: PIN_LAYER_Z,
    properties: { overlay: PIN_OVERLAY },
    style: (feature) => styleOf(state, feature),
  });
  states.set(layer, state);
  // A badge, count or label drawn before the atlas font loaded is drawn again once it has.
  refreshWhenMapTokensReady(() => refreshLayerTokens(layer));
  return layer;
}

const recluster = (layer: VectorLayer<Cluster>): void => layer.getSource()?.refresh();

export function setLayerFilters(layer: VectorLayer<Cluster>, filters: Filters): void {
  stateOf(layer).filters = filters;
  recluster(layer);
}

export function setLayerSelection(
  layer: VectorLayer<Cluster>,
  selected: FeatureId | undefined,
): void {
  stateOf(layer).selected = selected;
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
  recluster(layer);
}

/** Reads the tokens again after a theme change and redraws (section 7.3). */
export function refreshLayerTokens(layer: VectorLayer<Cluster>): void {
  stateOf(layer).styles.setTokens(readMapTokens(document.documentElement));
  layer.changed();
}

/** The IDs of a cluster's members in source order; none for anything that is not a cluster. */
export function clusterMembers(cluster: FeatureLike): ReadonlyArray<FeatureId> {
  return factsOf(cluster).members.map((member) => member.id);
}

/** The extent of a cluster's members' positions. */
export function clusterExtent(cluster: FeatureLike): Extent {
  return boundingExtent(factsOf(cluster).members.map(({ position }) => [position.x, position.y]));
}

/**
 * Whether a point `dx`, `dy` CSS px from a cluster's position (right and down) lies within
 * `tolerance` CSS px of the box of a style the cluster has when it is not selected: its symbol with
 * the glow's room round it, or its badge, count box or label. The selected pin is also drawn over
 * the selection glow (section 7.1), which is decoration: this tells a hit on the glow from a hit on
 * the pin.
 */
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
