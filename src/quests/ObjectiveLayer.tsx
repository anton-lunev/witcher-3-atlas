import { useEffect, useState } from "react";
import { unByKey } from "ol/Observable";
import { pinGroupRevision } from "../map/features.ts";
import { useMap } from "../map/MapContext.ts";
import { usePinArt } from "../map/pin-art.ts";
import { refreshWhenMapTokensReady } from "../map/tokens.ts";
import type { QuestId } from "../data/schema.ts";
import { useRegionParam } from "../state/url.ts";
import { usePixelRatio } from "../ui/gameUi.tsx";
import { shownLevelsOf } from "../map/shown-levels.ts";
import type { Marker } from "./model.ts";
import {
  createObjectiveLayer,
  refreshObjectiveTokens,
  setObjectiveArt,
  setObjectiveMarkers,
  setObjectiveShownLevels,
  setStartFocus,
  type MarkerLevels,
} from "./objective-layer.ts";

const NONE: ReadonlyArray<string> = [];

export function ObjectiveLayer(props: {
  readonly markers: ReadonlyArray<Marker>;
  // A marker on a level the map does not draw waits until it does (src/map/shown-levels.ts).
  readonly levels: MarkerLevels;
  // The quest whose start pin was chosen on the map.
  readonly chosen?: QuestId | undefined;
  // The objectives of the journal line chosen last.
  readonly focused?: ReadonlyArray<string> | undefined;
}): null {
  const map = useMap();
  const [layer] = useState(() => createObjectiveLayer([]));
  const art = usePinArt(useRegionParam(), usePixelRatio());

  useEffect(() => {
    setObjectiveShownLevels(layer, shownLevelsOf(map));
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

  const { levelOf, quest } = props.levels;
  useEffect(() => {
    setObjectiveMarkers(layer, props.markers, { levelOf, quest });
  }, [layer, props.markers, levelOf, quest]);

  useEffect(() => {
    setObjectiveArt(layer, art);
  }, [layer, art]);

  const focused = props.focused ?? NONE;
  useEffect(() => {
    setStartFocus(layer, { chosen: props.chosen, objectives: focused });
  }, [layer, props.chosen, focused]);

  return null;
}
