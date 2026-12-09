import Feature from "ol/Feature";
import Point from "ol/geom/Point";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import Icon from "ol/style/Icon";
import Style from "ol/style/Style";
import type { FloorId, InteriorIndex } from "../data/schema.ts";
import { FOOTPRINT_LAYER_Z } from "../map/layer-order.ts";
import { RADIANS_PER_DEGREE, type MappedFloor } from "./model.ts";
import { isBuilding, plansOf, type Plan } from "./plans.ts";

// Under the footprints and the pins, over the artwork.
const OVERLAY_Z = FOOTPRINT_LAYER_Z - 1;
// Metres per screen pixel. Coarser than the first a cave is a few pixels across; buildings wait
// for the second, or a town turns into a carpet of floor plans over its roofs (caves-report.md).
export const CAVE_MAX_RESOLUTION = 1.5;
export const BUILDING_MAX_RESOLUTION = 0.5;
// The artwork stays faintly visible through a picture, so a cave still reads against the land above.
const OVERLAY_OPACITY = 0.85;

export const drawnAt = (plan: Plan, resolution: number): boolean =>
  resolution <= (isBuilding(plan) ? BUILDING_MAX_RESOLUTION : CAVE_MAX_RESOLUTION);

export interface IndoorOverlay {
  readonly layer: VectorLayer<VectorSource<Feature<Point>>>;
  // The floors drawn: one level of each plan.
  readonly show: (floors: ReadonlySet<FloorId>) => void;
}

export function createIndoorOverlay(index: InteriorIndex, baseUrl: string): IndoorOverlay {
  const pieces = new Map<string, { readonly floor: MappedFloor; readonly plan: Plan }>(
    plansOf(index).flatMap((plan) =>
      plan.levels.flat().map((floor) => [floor.id, { floor, plan }] as const),
    ),
  );
  const features = [...pieces.values()].map(({ floor }) => {
    const feature = new Feature(new Point([floor.centre.x, floor.centre.y]));
    feature.setId(floor.id);
    return feature;
  });
  const styles = new Map<string, { readonly style: Style; readonly icon: Icon }>();
  const styleOf = (floor: MappedFloor) => {
    const known = styles.get(floor.id);
    if (known !== undefined) return known;
    // The game turns the picture by −yaw on a screen whose y points down (docs/data-sources.md).
    const icon = new Icon({
      src: baseUrl + floor.image.path,
      rotation: -floor.yaw * RADIANS_PER_DEGREE,
    });
    const made = { style: new Style({ image: icon }), icon };
    styles.set(floor.id, made);
    return made;
  };
  const pieceOf = (feature: { getId(): string | number | undefined }) =>
    pieces.get(String(feature.getId()));
  let shown: ReadonlySet<FloorId> = new Set();
  const layer = new VectorLayer({
    source: new VectorSource({ features }),
    zIndex: OVERLAY_Z,
    maxResolution: CAVE_MAX_RESOLUTION,
    opacity: OVERLAY_OPACITY,
    updateWhileAnimating: true,
    updateWhileInteracting: true,
    // Higher pieces over lower ones, as the dialog draws them.
    renderOrder: (a, b) => (pieceOf(a)?.floor.minZ ?? 0) - (pieceOf(b)?.floor.minZ ?? 0),
    style: (feature, resolution) => {
      const piece = pieceOf(feature);
      if (piece === undefined || !shown.has(piece.floor.id) || !drawnAt(piece.plan, resolution)) {
        return undefined;
      }
      const { style, icon } = styleOf(piece.floor);
      icon.setScale(piece.floor.metresPerPixel / resolution);
      return style;
    },
  });
  return {
    layer,
    show: (floors) => {
      shown = floors;
      layer.changed();
    },
  };
}
