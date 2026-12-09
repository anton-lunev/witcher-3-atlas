import { useEffect, useState } from "react";
import { useMap } from "../map/MapContext.ts";
import { refreshWhenMapTokensReady } from "../map/tokens.ts";
import type { Marker } from "./model.ts";
import {
  createObjectiveLayer,
  refreshObjectiveTokens,
  setObjectiveMarkers,
} from "./objective-layer.ts";

export function ObjectiveLayer(props: { readonly markers: ReadonlyArray<Marker> }): null {
  const map = useMap();
  const [layer] = useState(() => createObjectiveLayer([]));

  useEffect(() => {
    map.addLayer(layer);
    const cancelRefresh = refreshWhenMapTokensReady(() => refreshObjectiveTokens(layer));
    return () => {
      cancelRefresh();
      map.removeLayer(layer);
    };
  }, [map, layer]);

  useEffect(() => {
    setObjectiveMarkers(layer, props.markers);
  }, [layer, props.markers]);

  return null;
}
