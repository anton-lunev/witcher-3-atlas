import { useEffect, useEffectEvent } from "react";
import { useMap } from "./MapContext.ts";
import { attachMapInteractions, type MapHandlers } from "./selection.ts";

/**
 * Clicks, taps, hover and Enter on the enclosing map, reported through the handlers. The listeners
 * are attached once for each map and always call the latest props.
 */
export function MapInteractions(props: MapHandlers): null {
  const map = useMap();
  const floorOf = useEffectEvent(props.floorOf);
  const onSelect = useEffectEvent(props.onSelect);
  const onOpen = useEffectEvent(props.onOpen);
  const onPreview = useEffectEvent(props.onPreview);
  const onEnter = useEffectEvent(props.onEnter);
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
