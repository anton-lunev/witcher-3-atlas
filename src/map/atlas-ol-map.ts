import type { FeatureLike } from "ol/Feature";
import type { Coordinate } from "ol/coordinate";
import type BaseLayer from "ol/layer/Base";
import type VectorLayer from "ol/layer/Vector";
import OlMap from "ol/Map";
import type { Pixel } from "ol/pixel";
import type VectorSource from "ol/source/Vector";

// What the 3D view answers while it covers the map (docs/3d-integration.md, In the app).
export interface SceneProjection {
  readonly fitInterior?: (planId: string) => void;
  readonly pixelOf: (coordinate: Coordinate) => Pixel;
  readonly coordinateAt: (pixel: Pixel) => Coordinate;
  readonly pinAt: (
    pixel: Pixel,
  ) => { readonly pin: FeatureLike; readonly layer: BaseLayer } | undefined;
  readonly nameAt: (pixel: Pixel) => FeatureLike | undefined;
  readonly startAt: (pixel: Pixel) =>
    | {
        readonly start: FeatureLike;
        readonly layer: VectorLayer<VectorSource>;
        readonly centre: Coordinate;
      }
    | undefined;
}

// Cards, tooltips and the zoom's anchor all go through these two methods, so a 3D view that
// answers them needs no second copy of the map's interactions.
export class AtlasOlMap extends OlMap {
  scene: SceneProjection | undefined;
  // The finest resolution of the 2D view, which the 3D view zooms past.
  finest = 0;

  override getPixelFromCoordinate(coordinate: Coordinate): Pixel {
    return this.scene?.pixelOf(coordinate) ?? super.getPixelFromCoordinate(coordinate);
  }

  override getCoordinateFromPixel(pixel: Pixel): Coordinate {
    return this.scene?.coordinateAt(pixel) ?? super.getCoordinateFromPixel(pixel);
  }
}

export const sceneOf = (map: OlMap): SceneProjection | undefined =>
  map instanceof AtlasOlMap ? map.scene : undefined;

export const finestResolution = (map: OlMap): number =>
  map instanceof AtlasOlMap && map.finest > 0 ? map.finest : map.getView().getMinResolution();
