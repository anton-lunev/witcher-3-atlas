import { useAtomValue } from "@effect/atom-react";
import { useEffect, useState } from "react";
import type { FloorId, InteriorIndex } from "../data/schema.ts";
import { useMap } from "../map/MapContext.ts";
import { interiorsOnMapAtom } from "../state/preferences.ts";
import { createFootprintLayer, setFootprintHover } from "./footprints.ts";

export function FootprintLayer(props: {
  readonly index: InteriorIndex;
  readonly hovered: FloorId | undefined;
}): null {
  const map = useMap();
  const [layer] = useState(() => createFootprintLayer(props.index));
  const indoor = useAtomValue(interiorsOnMapAtom);
  useEffect(() => {
    map.addLayer(layer);
    return () => {
      map.removeLayer(layer);
    };
  }, [map, layer]);
  useEffect(() => {
    setFootprintHover(layer, props.hovered);
  }, [layer, props.hovered]);
  // With indoor maps the plans themselves are on the map: no squares, no hover preview.
  useEffect(() => {
    layer.setVisible(!indoor);
  }, [layer, indoor]);
  return null;
}
