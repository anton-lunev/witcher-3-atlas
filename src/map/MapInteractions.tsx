import { useEffect, useEffectEvent } from "react";
import type { FeatureId, FloorId } from "../data/schema.ts";
import { useMap } from "./MapContext.ts";
import { attachMapInteractions, type MapHandlers, type PreviewTarget } from "./selection.ts";

/**
 * Clicks, taps, hover and Enter on the enclosing map, reported through the handlers. The listeners
 * are attached once for each map and always call the latest props.
 */
export function MapInteractions(props: MapHandlers): null {
  const map = useMap();
  const floorOf = useEffectEvent((feature: FeatureId) => props.floorOf(feature));
  const onSelect = useEffectEvent((feature: FeatureId | undefined) => props.onSelect(feature));
  const onOpen = useEffectEvent((floor: FloorId, feature: FeatureId | undefined) =>
    props.onOpen(floor, feature),
  );
  const onPreview = useEffectEvent((preview: PreviewTarget | undefined) =>
    props.onPreview(preview),
  );
  const onEnter = useEffectEvent(() => props.onEnter());
  // An effect event may be called from here but not handed out, so OpenLayers gets new arrows.
  useEffect(
    () =>
      attachMapInteractions(map, {
        floorOf: (feature) => floorOf(feature),
        onSelect: (feature) => onSelect(feature),
        onOpen: (floor, feature) => onOpen(floor, feature),
        onPreview: (preview) => onPreview(preview),
        onEnter: () => onEnter(),
      }),
    [map],
  );
  return null;
}
