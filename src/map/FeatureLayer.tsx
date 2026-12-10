import { useAtomValue } from "@effect/atom-react";
import { use, useEffect, useState } from "react";
import type { Feature, FeatureId } from "../data/schema.ts";
import { FeatureProgressAliases } from "../state/feature-progress.ts";
import { filtersAtom, groupPinsAtom, type Filters } from "../state/preferences.ts";
import { progressAtom } from "../state/progress-storage.ts";
import {
  createFeatureLayer,
  refreshLayerTokens,
  setLayerArt,
  setLayerFilters,
  setLayerFeatures,
  setLayerGrouping,
  setLayerIndoor,
  setLayerLabels,
  setLayerProgress,
  setLayerSelection,
  setLayerSplitResolution,
  splitResolution,
  type IndoorPins,
} from "./features.ts";
import { useMap } from "./MapContext.ts";
import type { PinArtSet } from "./pin-art.ts";
import { refreshWhenMapTokensReady } from "./tokens.ts";

export function FeatureLayer(props: {
  readonly features: ReadonlyArray<Feature>;
  readonly filters: Filters;
  readonly selected: FeatureId | undefined;
  readonly art: PinArtSet | undefined;
  readonly labels: ReadonlyMap<FeatureId, string>;
  readonly forceGrouping?: boolean;
  readonly indoor: IndoorPins;
}): null {
  const map = useMap();
  const grouped = useAtomValue(groupPinsAtom);
  const hideFound = useAtomValue(filtersAtom).hideFound === true;
  const aliases = use(FeatureProgressAliases);
  const progress = useAtomValue(progressAtom);
  const [layer] = useState(() =>
    createFeatureLayer(props.features, props.filters, props.art, props.forceGrouping),
  );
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
    setLayerGrouping(layer, props.forceGrouping === true || grouped);
  }, [layer, grouped, props.forceGrouping]);
  useEffect(() => {
    setLayerFeatures(layer, props.features);
  }, [layer, props.features]);
  useEffect(() => {
    setLayerFilters(layer, props.filters);
  }, [layer, props.filters]);
  useEffect(() => {
    setLayerSelection(layer, props.selected);
  }, [layer, props.selected, props.features]);
  useEffect(() => {
    setLayerArt(layer, props.art);
  }, [layer, props.art]);
  useEffect(() => {
    setLayerLabels(layer, props.labels);
  }, [layer, props.labels]);
  useEffect(() => {
    setLayerProgress(layer, progress, aliases, hideFound);
  }, [layer, progress, aliases, hideFound]);
  useEffect(() => {
    setLayerIndoor(layer, props.indoor);
  }, [layer, props.indoor]);
  return null;
}
