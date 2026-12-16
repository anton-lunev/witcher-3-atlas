import { useAtomValue } from "@effect/atom-react";
import { use, useEffect, useState } from "react";
import type { Feature, FeatureId } from "../data/schema.ts";
import { loadTextFont } from "../fonts.ts";
import { FeatureProgressAliases } from "../state/feature-progress.ts";
import { filtersAtom, groupPinsAtom, type Filters } from "../state/preferences.ts";
import { progressAtom } from "../state/progress-storage.ts";
import {
  createFeatureLayer,
  pinArtLoaded,
  refreshLayerTokens,
  setLayerArt,
  setLayerFilters,
  setLayerFeatures,
  setLayerGrouping,
  setLayerIndoor,
  setLayerLabels,
  setLayerProgress,
  setLayerRegionPins,
  setLayerSelection,
  setLayerSplitResolution,
  setPlaceNames,
  splitResolution,
  type IndoorPins,
} from "./features.ts";
import { dimOtherPins } from "./highlight.ts";
import { pinStackZ, type PinStack } from "./layer-order.ts";
import { useMap } from "./MapContext.ts";
import type { MapArt } from "./pin-art.ts";
import { createPlaceLabels } from "./place-labels.ts";
import { shownLevelsOf } from "./shown-levels.ts";
import { refreshWhenMapTokensReady } from "./tokens.ts";

export function FeatureLayer(props: {
  readonly features: ReadonlyArray<Feature>;
  readonly filters: Filters;
  readonly selected: FeatureId | undefined;
  readonly art: MapArt | undefined;
  readonly labels: ReadonlyMap<FeatureId, string>;
  readonly forceGrouping?: boolean;
  readonly placeNames?: boolean;
  // The levels drawn come from the map as each frame at rest starts (shown-levels.ts).
  readonly indoor: Pick<IndoorPins, "levelOf">;
  readonly regionPins?: ReadonlyArray<Feature>;
  // Where the layer stacks among the pin layers. "highlight": pins a view asks for, drawn over the
  // other pins, which dim while this layer is on the map.
  readonly stack: PinStack;
}): null {
  const map = useMap();
  const grouped = useAtomValue(groupPinsAtom);
  const hideFound = useAtomValue(filtersAtom, (filters) => filters.hideFound === true);
  const aliases = use(FeatureProgressAliases);
  const progress = useAtomValue(progressAtom);
  const [{ layer, names }] = useState(() => {
    const layer = createFeatureLayer(
      props.features,
      props.filters,
      props.art,
      props.forceGrouping,
      props.placeNames !== undefined,
    );
    const names = props.placeNames === undefined ? undefined : createPlaceLabels(layer);
    return { layer, names };
  });
  const { stack } = props;
  const highlight = stack === "highlight";
  useEffect(() => {
    layer.setZIndex(pinStackZ(stack));
    map.addLayer(layer);
    const undim = highlight ? dimOtherPins(map, layer) : undefined;
    if (names !== undefined) map.addLayer(names.group);
    const restyle = () => names?.restyle();
    layer.on("change", restyle);
    const rescale = () => refreshLayerTokens(layer);
    const cancelRefresh = refreshWhenMapTokensReady(rescale);
    // The label and group scales change at 64 rem (docs/ui.md section 7.6).
    const narrow = matchMedia("(width < 64rem)");
    narrow.addEventListener("change", rescale);
    return () => {
      narrow.removeEventListener("change", rescale);
      cancelRefresh();
      layer.un("change", restyle);
      if (names !== undefined) {
        map.removeLayer(names.group);
        names.dispose();
      }
      map.removeLayer(layer);
      undim?.();
    };
  }, [map, layer, names, stack, highlight]);
  useEffect(() => {
    if (props.placeNames !== undefined) {
      setPlaceNames(layer, props.placeNames);
      names?.group.setVisible(props.placeNames);
    }
  }, [layer, names, props.placeNames]);
  useEffect(() => {
    setLayerSplitResolution(layer, splitResolution(map.getView().getMinResolution()));
  }, [map, layer]);
  useEffect(() => {
    setLayerGrouping(layer, props.forceGrouping === true || grouped);
  }, [layer, grouped, props.forceGrouping]);
  useEffect(() => {
    if (props.regionPins !== undefined) setLayerRegionPins(layer, props.regionPins);
  }, [layer, props.regionPins]);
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
    return props.art?.onImageLoad?.((image) => pinArtLoaded(layer, image));
  }, [layer, props.art]);
  const { labels } = props;
  useEffect(() => {
    if (labels.size === 0) return setLayerLabels(layer, labels);
    // A name can be the only use of Latin Extended. Canvas caches the first drawing.
    let current = true;
    void loadTextFont([...labels.values()].join("")).then(() => {
      if (current) setLayerLabels(layer, labels);
    });
    return () => {
      current = false;
    };
  }, [layer, labels]);
  useEffect(() => {
    setLayerProgress(layer, progress, aliases, hideFound && !highlight);
  }, [layer, progress, aliases, hideFound, highlight]);
  const { levelOf } = props.indoor;
  useEffect(() => {
    const shown = shownLevelsOf(map);
    setLayerIndoor(layer, highlight ? { levelOf, shown, allLevels: true } : { levelOf, shown });
  }, [map, layer, levelOf, highlight]);
  return null;
}
