// The pin layer: filter, then cluster, then draw the game's symbols. OpenLayers does all three; the
// current filters, selection and labels live in one object the layer holds, not in React state.
import { Schema } from "effect";
import Feature, { type FeatureLike } from "ol/Feature";
import { boundingExtent, type Extent } from "ol/extent";
import Point from "ol/geom/Point";
import VectorLayer from "ol/layer/Vector";
import Cluster from "ol/source/Cluster";
import VectorSource from "ol/source/Vector";
import type Style from "ol/style/Style";
import { FeatureId, type Feature as AtlasFeature } from "../data/schema.ts";
import type { Filters } from "../state/preferences.ts";
import { isVisible } from "./filters.ts";
import type { PinArt } from "./pin-symbols.ts";
import { PinStyles } from "./symbols.ts";
import { readMapTokens } from "./tokens.ts";

/** The value of the pin layer's `overlay` property: other code finds the layer by it. */
export const PIN_OVERLAY = "pins";
/** CSS px within which pins fall into one cluster. */
export const CLUSTER_DISTANCE = 40;

const PIN_LAYER_Z = 20;
const PIN_TYPE = "pinType";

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

const states = new WeakMap<VectorLayer<Cluster>, PinLayerState>();

const stateOf = (layer: VectorLayer<Cluster>): PinLayerState => {
  const state = states.get(layer);
  if (state === undefined) throw new Error("not a layer of createFeatureLayer");
  return state;
};

/** The pins of a cluster feature; none for anything else. */
const membersOf = (cluster: FeatureLike): ReadonlyArray<Feature> => {
  const members: unknown = cluster.get("features");
  return Array.isArray(members) ? members.filter((member) => member instanceof Feature) : [];
};

const pinTypeOf = (member: Feature): string => {
  const pinType: unknown = member.get(PIN_TYPE);
  return typeof pinType === "string" ? pinType : "";
};

/** The members' one pin type, or undefined when they differ. */
const sharedPinType = (members: ReadonlyArray<Feature>): string | undefined => {
  const types = new Set(members.map(pinTypeOf));
  return types.size === 1 ? [...types][0] : undefined;
};

function styleOf(state: PinLayerState, cluster: FeatureLike): Style | Array<Style> {
  const members = membersOf(cluster);
  const ids = clusterMembers(cluster);
  const selected = state.selected !== undefined && ids.includes(state.selected);
  const [first] = members;
  const [id] = ids;
  if (members.length === 1 && first !== undefined && id !== undefined) {
    const pinType = pinTypeOf(first);
    const pin = state.styles.pin(pinType, selected);
    const text = state.labels.get(id);
    return text === undefined ? pin : [pin, state.styles.label(text, pinType, selected)];
  }
  return state.styles.cluster(members.length, sharedPinType(members), selected);
}

/**
 * One point feature per atlas feature, clustered by OpenLayers after the filter: a feature reaches
 * a cluster only when it is visible under the current filters or is the selected feature.
 */
export function createFeatureLayer(
  features: ReadonlyArray<AtlasFeature>,
  filters: Filters,
  art: PinArt | undefined,
): VectorLayer<Cluster> {
  const state: PinLayerState = {
    filters,
    selected: undefined,
    labels: new Map(),
    // The map's pixel ratio is fixed when it is made (section 7.3).
    styles: new PinStyles(art, readMapTokens(document.documentElement), window.devicePixelRatio),
    features: new WeakMap(),
  };
  const pins = features.map((feature, order) => {
    const pin: PinFeature = new Feature({
      geometry: new Point([feature.position.x, feature.position.y]),
      [PIN_TYPE]: feature.pinType,
    });
    pin.setId(feature.id);
    state.features.set(pin, { feature, order });
    return pin;
  });
  const orderOf = (member: FeatureLike): number => state.features.get(member)?.order ?? 0;
  const cluster = new Cluster<PinFeature>({
    distance: CLUSTER_DISTANCE,
    source: new VectorSource<PinFeature>({ features: pins }),
    geometryFunction: (pin) => {
      const entry = state.features.get(pin);
      if (entry === undefined) return null;
      const shown = isVisible(entry.feature, state.filters) || entry.feature.id === state.selected;
      return shown ? (pin.getGeometry() ?? null) : null;
    },
    // The members in source order.
    createCluster: (point, members) =>
      new Feature({
        geometry: point,
        features: members.toSorted((one, other) => orderOf(one) - orderOf(other)),
      }),
  });
  const layer = new VectorLayer({
    source: cluster,
    zIndex: PIN_LAYER_Z,
    properties: { overlay: PIN_OVERLAY },
    style: (feature) => styleOf(state, feature),
  });
  states.set(layer, state);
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

export function setLayerArt(layer: VectorLayer<Cluster>, art: PinArt | undefined): void {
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

const decodeFeatureId = Schema.decodeUnknownSync(FeatureId);

/** The IDs of a cluster's members in source order; none for anything that is not a cluster. */
export function clusterMembers(cluster: FeatureLike): ReadonlyArray<FeatureId> {
  return membersOf(cluster).map((member) => decodeFeatureId(member.getId()));
}

/** The extent of a cluster's members' positions. */
export function clusterExtent(cluster: FeatureLike): Extent {
  return boundingExtent(
    membersOf(cluster).flatMap((member) => {
      const geometry = member.getGeometry();
      return geometry instanceof Point ? [geometry.getCoordinates()] : [];
    }),
  );
}
