import { useAtomValue } from "@effect/atom-react";
import { useEffect, useState } from "react";
import type { Feature, FeatureId } from "../data/schema.ts";
import { groupPinsAtom, type Filters } from "../state/preferences.ts";
import {
  createFeatureLayer,
  refreshLayerTokens,
  setLayerArt,
  setLayerFilters,
  setLayerGrouping,
  setLayerIndoor,
  setLayerLabels,
  setLayerSelection,
  setLayerSplitResolution,
  splitResolution,
  type IndoorPins,
} from "./features.ts";
import { useMap } from "./MapContext.ts";
import type { PinArtSet } from "./pin-art.ts";
import { refreshWhenMapTokensReady } from "./tokens.ts";

// The layer keeps the features it was made with, so key this by the region id.
// Every other prop is applied to the layer as it changes.
export function FeatureLayer(props: {
  readonly features: ReadonlyArray<Feature>;
  readonly filters: Filters;
  readonly selected: FeatureId | undefined;
  readonly art: PinArtSet | undefined;
  readonly labels: ReadonlyMap<FeatureId, string>;
  readonly indoor: IndoorPins;
}): null {
  const map = useMap();
  const grouped = useAtomValue(groupPinsAtom);
  const [layer] = useState(() => createFeatureLayer(props.features, props.filters, props.art));
  useEffect(() => {
    map.addLayer(layer);
    // A badge, count or label drawn before the atlas font loaded is drawn again once it has.
    const cancelRefresh = refreshWhenMapTokensReady(() => refreshLayerTokens(layer));
    return () => {
      cancelRefresh();
      map.removeLayer(layer);
    };
  }, [map, layer]);
  useEffect(() => {
    setLayerSplitResolution(layer, splitResolution(map.getView().getMinResolution()));
  }, [map, layer]);
  useEffect(() => {
    setLayerGrouping(layer, grouped);
  }, [layer, grouped]);
  useEffect(() => {
    setLayerFilters(layer, props.filters);
  }, [layer, props.filters]);
  useEffect(() => {
    setLayerSelection(layer, props.selected);
  }, [layer, props.selected]);
  useEffect(() => {
    setLayerArt(layer, props.art);
  }, [layer, props.art]);
  useEffect(() => {
    setLayerLabels(layer, props.labels);
  }, [layer, props.labels]);
  useEffect(() => {
    setLayerIndoor(layer, props.indoor);
  }, [layer, props.indoor]);
  return null;
}
