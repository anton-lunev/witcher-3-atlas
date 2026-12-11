import { useEffect, useState } from "react";
import { useMap } from "../map/MapContext.ts";
import { refreshWhenMapTokensReady } from "../map/tokens.ts";
import {
  createCardSourceLayer,
  refreshCardSourceTokens,
  setCardSourcePoints,
} from "./card-source-layer.ts";

// Rings under the pins of the places that give the chosen Gwent card (docs/ui.md §6.21).
export function CardSourceLayer(props: {
  readonly points: ReadonlyArray<readonly [number, number]>;
}): null {
  const map = useMap();
  const [layer] = useState(createCardSourceLayer);

  useEffect(() => {
    map.addLayer(layer);
    const cancelRefresh = refreshWhenMapTokensReady(() => refreshCardSourceTokens(layer));
    return () => {
      cancelRefresh();
      map.removeLayer(layer);
    };
  }, [map, layer]);

  useEffect(() => {
    setCardSourcePoints(layer, props.points);
  }, [layer, props.points]);

  return null;
}
