import type OlMap from "ol/Map";
import TileLayer from "ol/layer/Tile";
import { markMilestone } from "../lib/milestones.ts";

// The first frame after any base tile has loaded, and the first frame with every tile in.
export function markMapMilestones(map: OlMap): void {
  let loaded = false;
  const firstTile = () => {
    if (loaded) return;
    loaded = true;
    map.once("postrender", () => markMilestone("atlas:first-tile"));
  };
  for (const layer of map.getAllLayers()) {
    if (layer instanceof TileLayer) layer.getSource()?.once("tileloadend", firstTile);
  }
  map.once("rendercomplete", () => markMilestone("atlas:map-complete"));
}
