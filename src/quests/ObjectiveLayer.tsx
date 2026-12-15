import { useEffect, useState } from "react";
import { unByKey } from "ol/Observable";
import { pinGroupRevision } from "../map/features.ts";
import { useMap } from "../map/MapContext.ts";
import { usePinArt } from "../map/pin-art.ts";
import { refreshWhenMapTokensReady } from "../map/tokens.ts";
import type { QuestId } from "../data/schema.ts";
import { useRegionParam } from "../state/url.ts";
import { usePixelRatio } from "../ui/gameUi.tsx";
import type { Marker } from "./model.ts";
import {
  createObjectiveLayer,
  refreshObjectiveTokens,
  setObjectiveArt,
  setObjectiveMarkers,
  setStartFocus,
} from "./objective-layer.ts";

const NONE: ReadonlyArray<string> = [];

export function ObjectiveLayer(props: {
  readonly markers: ReadonlyArray<Marker>;
  // The quest whose start pin was chosen on the map.
  readonly chosen?: QuestId | undefined;
  // The objectives of the journal line chosen last.
  readonly focused?: ReadonlyArray<string> | undefined;
}): null {
  const map = useMap();
  const [layer] = useState(() => createObjectiveLayer([]));
  const art = usePinArt(useRegionParam(), usePixelRatio());

  useEffect(() => {
    map.addLayer(layer);
    const cancelRefresh = refreshWhenMapTokensReady(() => refreshObjectiveTokens(layer));
    // A start moves aside of a group under it, so the starts are drawn again when the pins regroup.
    let pins = pinGroupRevision(map.getAllLayers());
    const regrouped = map.on("postrender", () => {
      const now = pinGroupRevision(map.getAllLayers());
      if (now === pins) return;
      pins = now;
      layer.changed();
    });
    return () => {
      cancelRefresh();
      unByKey(regrouped);
      map.removeLayer(layer);
    };
  }, [map, layer]);

  useEffect(() => {
    setObjectiveMarkers(layer, props.markers);
  }, [layer, props.markers]);

  useEffect(() => {
    setObjectiveArt(layer, art);
  }, [layer, art]);

  const focused = props.focused ?? NONE;
  useEffect(() => {
    setStartFocus(layer, { chosen: props.chosen, objectives: focused });
  }, [layer, props.chosen, focused]);

  return null;
}
