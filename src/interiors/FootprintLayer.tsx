import { useAtomValue } from "@effect/atom-react";
import { useEffect, useState } from "react";
import type { FloorId, InteriorIndex } from "../data/schema.ts";
import { useMap } from "../map/MapContext.ts";
import { interiorsOnMapAtom } from "../state/preferences.ts";
import { useRegionSearch } from "../state/url.ts";
import { createFootprintLayer, setFootprintHover, setFootprintIndoor } from "./footprints.ts";
import { findPlan } from "./plans.ts";

export function FootprintLayer(props: {
  readonly index: InteriorIndex;
  readonly hovered: FloorId | undefined;
}): null {
  const map = useMap();
  const [layer] = useState(() => createFootprintLayer(props.index));
  const indoor = useAtomValue(interiorsOnMapAtom);
  const { floor } = useRegionSearch().search;
  const chosen = floor === undefined ? undefined : findPlan(props.index, floor);
  useEffect(() => {
    map.addLayer(layer);
    return () => {
      map.removeLayer(layer);
    };
  }, [map, layer]);
  useEffect(() => {
    setFootprintHover(layer, props.hovered);
  }, [layer, props.hovered]);
  useEffect(() => {
    setFootprintIndoor(layer, indoor, chosen);
  }, [layer, indoor, chosen]);
  return null;
}
