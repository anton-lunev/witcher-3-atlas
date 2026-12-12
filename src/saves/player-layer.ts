import Feature from "ol/Feature";
import Point from "ol/geom/Point";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import Fill from "ol/style/Fill";
import RegularShape from "ol/style/RegularShape";
import Stroke from "ol/style/Stroke";
import Style from "ol/style/Style";
import Text from "ol/style/Text";
import type { PinPicture } from "../data/schema.ts";
import { PLAYER_LAYER_Z } from "../map/layer-order.ts";
import { pictureIcon } from "../map/symbols.ts";
import { readMapTokens, type MapTokens } from "../map/tokens.ts";

// The tag tests and the map's pointer handling find this layer by.
export const PLAYER_OVERLAY = "player";
const FALLBACK_RADIUS = 9;
const FALLBACK_LINE = 2;
// docs/ui.md §6.26
const LABEL_OFFSET = 28;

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
function fallbackArrow(tokens: MapTokens): RegularShape {
  return new RegularShape({
    points: 3,
    radius: FALLBACK_RADIUS,
    fill: new Fill({ color: tokens.label }),
    stroke: new Stroke({ color: tokens.outline, width: FALLBACK_LINE }),
  });
}

export function setPlayer(
  layer: VectorLayer<VectorSource<Feature<Point>>>,
  spot: PlayerSpot | undefined,
  art: PlayerArt | undefined,
  label: string,
): void {
  const source = layer.getSource();
  source?.clear();
  if (spot === undefined || source === null) return;
  const tokens = readMapTokens(document.documentElement);
  const image = art === undefined ? fallbackArrow(tokens) : pictureIcon(art.image, art.picture);
  image.setRotation(markerRotation(spot.yaw));
  image.setRotateWithView(true);
  const feature = new Feature(new Point([spot.x, spot.y]));
  feature.setStyle(
    new Style({
      image,
      text: new Text({
        text: label,
        offsetY: LABEL_OFFSET,
        declutterMode: "none",
        font: `400 ${20 * tokens.fontScale}px ${tokens.font}`,
        fill: new Fill({ color: tokens.label }),
        stroke: new Stroke({ color: tokens.shadow, width: 3 }),
      }),
    }),
  );
  source.addFeature(feature);
}
