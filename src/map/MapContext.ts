import type OlMap from "ol/Map";
import { createContext, use } from "react";

export const MapContext = createContext<OlMap | null>(null);

export function useMap(): OlMap {
  const map = use(MapContext);
  if (map === null) throw new Error("useMap must be used inside AtlasMap");
  return map;
}
