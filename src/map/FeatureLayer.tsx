import { useEffect, useState } from "react";
import type { Feature, FeatureId } from "../data/schema.ts";
import type { Filters } from "../state/preferences.ts";
import {
  createFeatureLayer,
  setLayerArt,
  setLayerFilters,
  setLayerLabels,
  setLayerSelection,
} from "./features.ts";
import { useMap } from "./MapContext.ts";
import type { PinArtSet } from "./pin-art.ts";

/**
 * The pin layer of the enclosing map. The layer keeps the features it was made with, so the
 * caller gives this component a `key` that changes with them: the region's ID. Every other prop
 * is passed on to the layer as it changes.
 */
export function FeatureLayer(props: {
  readonly features: ReadonlyArray<Feature>;
  readonly filters: Filters;
  readonly selected: FeatureId | undefined;
  readonly art: PinArtSet | undefined;
  readonly labels: ReadonlyMap<FeatureId, string>;
}): null {
  const map = useMap();
  const [layer] = useState(() => createFeatureLayer(props.features, props.filters, props.art));
  useEffect(() => {
    map.addLayer(layer);
    return () => {
      map.removeLayer(layer);
    };
  }, [map, layer]);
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
  return null;
}
