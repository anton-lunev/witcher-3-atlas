import Feature from "ol/Feature";
import Polygon from "ol/geom/Polygon";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import { FOOTPRINT_LAYER_Z } from "../map/layer-order.ts";
import { Fill, Stroke, Style } from "ol/style";
import type { FloorId, InteriorIndex } from "../data/schema.ts";
import { FOOTPRINT_OVERLAY } from "../map/selection.ts";
import { readMapTokens } from "../map/tokens.ts";

type FootprintVectorLayer = VectorLayer<VectorSource<Feature<Polygon>>>;
const HOVERED_FLOOR = "hoveredFloor";

export function createFootprintLayer(index: InteriorIndex): FootprintVectorLayer {
  const features = index.interiors.flatMap((interior) =>
    interior.floors.map((floor) => {
      const ring = floor.footprint.map(({ x, y }) => [x, y]);
      const first = ring[0];
      if (first !== undefined) ring.push(first);
      const feature = new Feature(new Polygon([ring]));
      feature.setId(floor.id);
      feature.set("minZ", floor.minZ);
      return feature;
    }),
  );
  const { outline, accent } = readMapTokens(document.documentElement);
  // A fill lets OpenLayers hit-test the whole footprint, including its centre.
  const fill = new Fill({ color: "rgba(0,0,0,0.01)" });
  const rest = new Style({ fill, stroke: new Stroke({ color: outline, width: 1 }) });
  const hover = new Style({ fill, stroke: new Stroke({ color: accent, width: 2 }) });
  const layer: FootprintVectorLayer = new VectorLayer({
    source: new VectorSource({ features }),
    zIndex: FOOTPRINT_LAYER_Z,
    properties: { overlay: FOOTPRINT_OVERLAY },
    updateWhileInteracting: true,
    updateWhileAnimating: true,
    style: (feature) => (feature.getId() === layer.get(HOVERED_FLOOR) ? hover : rest),
  });
  return layer;
}

export function setFootprintHover(layer: FootprintVectorLayer, floor: FloorId | undefined): void {
  layer.set(HOVERED_FLOOR, floor, true);
  layer.changed();
}
