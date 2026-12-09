// The pin layer: filter, then cluster, then draw the game's symbols. OpenLayers does all three; the
// current filters, selection and labels live in one object the layer holds, not in React state.
import { Schema } from "effect";
import i18next from "i18next";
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

/** What the style needs of a cluster, recorded once when OpenLayers makes it. */
interface ClusterFacts {
  readonly members: ReadonlyArray<AtlasFeature>;
  /** The members' pin type when they all share one. */
  readonly shared: string | undefined;
}

const clusterFacts = new WeakMap<FeatureLike, ClusterFacts>();

const NO_FACTS: ClusterFacts = { members: [], shared: undefined };

/** A pin is its symbol, with its label if it has one; a cluster is its one type's symbol or the badge. */
function styleOf(state: PinLayerState, cluster: FeatureLike): Style | Array<Style> {
  const { members, shared } = clusterFacts.get(cluster) ?? NO_FACTS;
  const selected = members.some((member) => member.id === state.selected);
  const [only] = members;
  if (members.length === 1 && only !== undefined) {
    const pin = state.styles.pin(only.pinType, selected);
    const text = state.labels.get(only.id);
    return text === undefined ? pin : [pin, state.styles.label(text, only.pinType, selected)];
  }
  return state.styles.cluster(members.length, shared, selected);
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
    styles: new PinStyles(
      art,
      readMapTokens(document.documentElement),
      window.devicePixelRatio,
      () => i18next.language,
    ),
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
    // The members in source order; every change to membership makes new clusters.
    createCluster: (point, members) => {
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
    },
  });
  const layer = new VectorLayer({
    source: cluster,
    zIndex: PIN_LAYER_Z,
    properties: { overlay: PIN_OVERLAY },
    style: (feature) => styleOf(state, feature),
  });
  states.set(layer, state);
  // A badge, count or label drawn before the atlas font loaded is drawn again once it has.
  void document.fonts.ready.then(() => refreshLayerTokens(layer));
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
