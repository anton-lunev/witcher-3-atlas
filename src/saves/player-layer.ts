import Feature from "ol/Feature";
import Point from "ol/geom/Point";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import Fill from "ol/style/Fill";
import RegularShape from "ol/style/RegularShape";
import Stroke from "ol/style/Stroke";
import Style from "ol/style/Style";
import type { PinPicture } from "../data/schema.ts";
import { PLAYER_LAYER_Z } from "../map/layer-order.ts";
import { pictureIcon } from "../map/symbols.ts";
import { readMapTokens } from "../map/tokens.ts";

// The tag tests and the map's pointer handling find this layer by.
export const PLAYER_OVERLAY = "player";
const FALLBACK_RADIUS = 9;
const FALLBACK_LINE = 2;

export interface PlayerArt {
  readonly picture: PinPicture;
  readonly image: HTMLImageElement;
}

export interface PlayerSpot {
  readonly x: number;
  readonly y: number;
  readonly yaw: number;
}

// The game's map menu draws its player pin at -Yaw, clockwise from north (mapMenu.ws,
// UpdatePlayerPin): the save's yaw turns counter-clockwise.
export const markerRotation = (yaw: number): number => (-yaw * Math.PI) / 180;

export function createPlayerLayer(): VectorLayer<VectorSource<Feature<Point>>> {
  const layer = new VectorLayer({
    source: new VectorSource<Feature<Point>>(),
    zIndex: PLAYER_LAYER_Z,
    updateWhileAnimating: true,
    updateWhileInteracting: true,
  });
  layer.set("overlay", PLAYER_OVERLAY);
  return layer;
}

// Without the extract's Player symbol the marker is a plain arrow in the map's label colours.
function fallbackStyle(rotation: number): Style {
  const tokens = readMapTokens(document.documentElement);
  return new Style({
    image: new RegularShape({
      points: 3,
      radius: FALLBACK_RADIUS,
      rotation,
      rotateWithView: true,
      fill: new Fill({ color: tokens.label }),
      stroke: new Stroke({ color: tokens.outline, width: FALLBACK_LINE }),
    }),
  });
}

export function setPlayer(
  layer: VectorLayer<VectorSource<Feature<Point>>>,
  spot: PlayerSpot | undefined,
  art: PlayerArt | undefined,
): void {
  const source = layer.getSource();
  source?.clear();
  if (spot === undefined || source === null) return;
  const rotation = markerRotation(spot.yaw);
  const feature = new Feature(new Point([spot.x, spot.y]));
  if (art === undefined) feature.setStyle(fallbackStyle(rotation));
  else {
    const icon = pictureIcon(art.image, art.picture);
    icon.setRotation(rotation);
    icon.setRotateWithView(true);
    feature.setStyle(new Style({ image: icon }));
  }
  source.addFeature(feature);
}
