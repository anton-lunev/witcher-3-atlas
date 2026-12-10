import { useAtomValue } from "@effect/atom-react";
import { use, useEffect, useState } from "react";
import type { Feature, FeatureId } from "../data/schema.ts";
import { FeatureProgressAliases } from "../state/feature-progress.ts";
import { filtersAtom, groupPinsAtom, type Filters } from "../state/preferences.ts";
import { progressAtom } from "../state/progress-storage.ts";
import {
  createFeatureLayer,
  labelPinBottom,
  placeOf,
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
  setPlaceNames,
  splitResolution,
  type IndoorPins,
} from "./features.ts";
import { useMap } from "./MapContext.ts";
import type { PinArtSet } from "./pin-art.ts";
import { createPlaceLabels } from "./place-labels.ts";
import { refreshWhenMapTokensReady } from "./tokens.ts";

export function FeatureLayer(props: {
  readonly features: ReadonlyArray<Feature>;
  readonly filters: Filters;
  readonly selected: FeatureId | undefined;
  readonly art: PinArtSet | undefined;
  readonly labels: ReadonlyMap<FeatureId, string>;
  readonly forceGrouping?: boolean;
  readonly placeNames?: boolean;
  readonly indoor: IndoorPins;
}): null {
  const map = useMap();
  const grouped = useAtomValue(groupPinsAtom);
  const hideFound = useAtomValue(filtersAtom).hideFound === true;
  const aliases = use(FeatureProgressAliases);
  const progress = useAtomValue(progressAtom);
  const [layers] = useState(() => {
    const layer = createFeatureLayer(
      props.features,
      props.filters,
      props.art,
      props.forceGrouping,
      props.placeNames !== undefined,
    );
    const source = layer.getSource();
    const names =
      props.placeNames === undefined || source === null
        ? undefined
        : createPlaceLabels(
            source,
            (pin) => placeOf(layer, pin),
            (pin) => labelPinBottom(layer, pin),
          );
    return { layer, names };
  });
  const { layer, names } = layers;
  useEffect(() => {
    map.addLayer(layer);
    if (names !== undefined) map.addLayer(names.layer);
    const restyle = () => names?.layer.changed();
    layer.on("change", restyle);
    const cancelRefresh = refreshWhenMapTokensReady(() => {
      refreshLayerTokens(layer);
      names?.refresh();
    });
    return () => {
      cancelRefresh();
      layer.un("change", restyle);
      if (names !== undefined) map.removeLayer(names.layer);
      map.removeLayer(layer);
    };
  }, [map, layer, names]);
  useEffect(() => {
    if (props.placeNames !== undefined) {
      setPlaceNames(layer, props.placeNames);
      names?.layer.setVisible(props.placeNames);
    }
  }, [layer, names, props.placeNames]);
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
