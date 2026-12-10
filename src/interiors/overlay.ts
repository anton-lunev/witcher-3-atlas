import Feature from "ol/Feature";
import Point from "ol/geom/Point";
import Polygon from "ol/geom/Polygon";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import Icon from "ol/style/Icon";
import Style from "ol/style/Style";
import type { InteriorId, InteriorIndex } from "../data/schema.ts";
import { FOOTPRINT_LAYER_Z } from "../map/layer-order.ts";
import { RADIANS_PER_DEGREE, type PlanePoint } from "./model.ts";
import { isBuilding, pictureCorners, plansOf, type Plan } from "./plans.ts";

// Under the footprints and the pins, over the artwork.
const OVERLAY_Z = FOOTPRINT_LAYER_Z - 1;
// Metres per screen pixel at which plans appear (docs/ui.md, 6.16).
export const CAVE_MAX_RESOLUTION = 1.5;
export const BUILDING_MAX_RESOLUTION = 0.5;
// The artwork stays faintly visible through a picture, so a cave still reads against the land above.
const OVERLAY_OPACITY = 0.85;

export const drawnAt = (plan: Plan, resolution: number): boolean =>
  resolution <= (isBuilding(plan) ? BUILDING_MAX_RESOLUTION : CAVE_MAX_RESOLUTION);

// One drawn picture: a piece, or the extractor's joined picture of a whole level.
interface Drawn {
  readonly plan: Plan;
  readonly level: number;
  readonly minZ: number;
  readonly src: string;
  readonly centre: PlanePoint;
  readonly yaw: number;
  readonly metresPerPixel: number;
  readonly corners: ReadonlyArray<PlanePoint>;
}

function drawnPictures(index: InteriorIndex, baseUrl: string): ReadonlyArray<Drawn> {
  return plansOf(index).flatMap((plan) =>
    plan.levels.flatMap((pieces, level): ReadonlyArray<Drawn> => {
      const joined = plan.images[level];
      if (joined !== undefined) {
        const halfW = (joined.image.width * joined.metresPerPixel) / 2;
        const halfH = (joined.image.height * joined.metresPerPixel) / 2;
        const { x, y } = joined.centre;
        return [
          {
            plan,
            level,
            minZ: Math.min(...pieces.map(({ minZ }) => minZ)),
            src: baseUrl + joined.image.path,
            centre: joined.centre,
            yaw: 0,
            metresPerPixel: joined.metresPerPixel,
            corners: [
              { x: x - halfW, y: y - halfH },
              { x: x + halfW, y: y - halfH },
              { x: x + halfW, y: y + halfH },
              { x: x - halfW, y: y + halfH },
            ],
          },
        ];
      }
      return pieces.map((floor) => ({
        plan,
        level,
        minZ: floor.minZ,
        src: baseUrl + floor.image.path,
        centre: floor.centre,
        yaw: floor.yaw,
        metresPerPixel: floor.metresPerPixel,
        corners: pictureCorners(floor),
      }));
    }),
  );
}

export interface IndoorOverlay {
  readonly layer: VectorLayer<VectorSource<Feature<Polygon>>>;
  // The level drawn of each plan; a plan missing from the map is drawn at its lowest level.
  readonly show: (levels: ReadonlyMap<InteriorId, number>) => void;
}

export function createIndoorOverlay(
  index: InteriorIndex,
  baseUrl: string,
  minResolution: number,
): IndoorOverlay {
  const pictures = drawnPictures(index, baseUrl);
  // OpenLayers drops a picture whose centre lies outside the view grown by renderBuffer pixels, so
  // the buffer reaches the farthest corner of the largest picture at the closest zoom.
  const reach = Math.max(
    0,
    ...pictures.flatMap(({ centre, corners }) =>
      corners.map(({ x, y }) => Math.hypot(x - centre.x, y - centre.y)),
    ),
  );
  const drawnOf = new Map<string, { readonly drawn: Drawn; readonly style: Style }>();
  const entryOf = (feature: { getId(): string | number | undefined }) =>
    drawnOf.get(String(feature.getId()));
  const features = pictures.map((drawn, at) => {
    // The picture's rectangle is the geometry, so the source finds a big cave by its whole extent,
    // not by its centre, which can lie far off screen while the cave fills the view.
    const ring = drawn.corners.map(({ x, y }) => [x, y]);
    const feature = new Feature(new Polygon([[...ring, ...ring.slice(0, 1)]]));
    // The game turns the picture by −yaw on a screen whose y points down (docs/data-sources.md).
    const icon = new Icon({ src: drawn.src, rotation: -drawn.yaw * RADIANS_PER_DEGREE });
    const style = new Style({ image: icon, geometry: new Point([drawn.centre.x, drawn.centre.y]) });
    feature.setId(String(at));
    drawnOf.set(String(at), { drawn, style });
    return feature;
  });
  let shown: ReadonlyMap<InteriorId, number> = new Map();
  const layer = new VectorLayer({
    source: new VectorSource({ features }),
    zIndex: OVERLAY_Z,
    maxResolution: CAVE_MAX_RESOLUTION,
    opacity: OVERLAY_OPACITY,
    updateWhileAnimating: true,
    updateWhileInteracting: true,
    renderBuffer: Math.ceil(reach / minResolution),
    // Higher pieces over lower ones, as the dialog draws them.
    renderOrder: (a, b) => (entryOf(a)?.drawn.minZ ?? 0) - (entryOf(b)?.drawn.minZ ?? 0),
    style: (feature, resolution) => {
      const entry = entryOf(feature);
      if (entry === undefined) return undefined;
      const { drawn, style } = entry;
      if ((shown.get(drawn.plan.id) ?? 0) !== drawn.level || !drawnAt(drawn.plan, resolution)) {
        return undefined;
      }
      style.getImage()?.setScale(drawn.metresPerPixel / resolution);
      return style;
    },
  });
  return {
    layer,
    show: (levels) => {
      shown = levels;
      layer.changed();
    },
  };
}
