import type OlMap from "ol/Map";
import { createContext, use } from "react";

/** The map of the enclosing `AtlasMap`; `null` outside one. */
export const MapContext = createContext<OlMap | null>(null);

/** The map of the enclosing `AtlasMap`. Throws outside one. */
export function useMap(): OlMap {
  const map = use(MapContext);
  if (map === null) throw new Error("useMap must be used inside AtlasMap");
  return map;
}
