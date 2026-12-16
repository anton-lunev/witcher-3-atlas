import Feature, { type FeatureLike } from "ol/Feature";
import Point from "ol/geom/Point";
import VectorLayer from "ol/layer/Vector";
import { measureTextHeight } from "ol/render/canvas";
import VectorSource from "ol/source/Vector";
import Fill from "ol/style/Fill";
import RegularShape from "ol/style/RegularShape";
import Stroke from "ol/style/Stroke";
import Style from "ol/style/Style";
import Text from "ol/style/Text";
import type { PinPicture } from "../data/schema.ts";
import { NAME_DECLUTTER, PLAYER_LAYER_Z } from "../map/layer-order.ts";
import { pictureIcon, type RestingBox } from "../map/symbols.ts";
import { readMapTokens, type MapTokens } from "../map/tokens.ts";

// The tag tests and the map's pointer handling find this layer by.
export const PLAYER_OVERLAY = "player";
const FALLBACK_RADIUS = 9;
const FALLBACK_LINE = 2;
// docs/ui.md §6.26
const LABEL_GAP = 2;
const LABEL_LINE = 3;
const LABEL_SIZE = 20;
const REACH_SAMPLES = 4;

export interface PlayerArt {
  readonly picture: PinPicture;
  readonly image: HTMLImageElement;
  // The farthest ink from the anchor in CSS px, which a turn of the arrow can bring below it.
  readonly reach: number;
}

function pixels(context: OffscreenCanvasRenderingContext2D): Uint8ClampedArray | undefined {
  const { width, height } = context.canvas;
  try {
    return context.getImageData(0, 0, width, height).data;
  } catch (error) {
    if (error instanceof DOMException && error.name === "SecurityError") return undefined;
    throw error;
  }
}

export function playerArt(image: HTMLImageElement, picture: PinPicture): PlayerArt | undefined {
  const width = Math.ceil(picture.width * REACH_SAMPLES);
  const height = Math.ceil(picture.height * REACH_SAMPLES);
  const context = new OffscreenCanvas(width, height).getContext("2d");
  if (context === null) return undefined;
  context.drawImage(image, 0, 0, width, height);
  // A tainted image would also taint the map's shared canvas.
  const data = pixels(context);
  if (data === undefined) return undefined;
  const [anchorX = 0, anchorY = 0] = picture.anchor.map((value) => value * REACH_SAMPLES);
  let farthest = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] === 0) continue;
      const dx = Math.max(Math.abs(x - anchorX), Math.abs(x + 1 - anchorX));
      const dy = Math.max(Math.abs(y - anchorY), Math.abs(y + 1 - anchorY));
      farthest = Math.max(farthest, Math.hypot(dx, dy));
    }
  }
  return { picture, image, reach: farthest / REACH_SAMPLES };
}

// OpenLayers draws directly on the map, so leave room for ink outside its nominal label rectangle.
function labelInk(
  context: OffscreenCanvasRenderingContext2D,
  label: string,
  font: string,
  width: number,
  ratio: number,
): { readonly left: number; readonly right: number; readonly bottom: number } | undefined {
  const height = measureTextHeight(font) + LABEL_LINE;
  const columns = Math.ceil((width + LABEL_LINE + 2) * ratio);
  const rows = Math.ceil(height * ratio);
  const margin = Math.ceil(LABEL_LINE * ratio);
  const canvas = context.canvas;
  canvas.width = columns + 2 * margin;
  canvas.height = rows + 2 * margin;
  context.translate(margin, margin);
  context.scale(ratio, ratio);
  context.font = font;
  context.textBaseline = "middle";
  context.textAlign = "center";
  context.lineWidth = LABEL_LINE;
  context.lineJoin = "round";
  const centre = (width + LABEL_LINE) / 2;
  context.strokeText(label, centre, height / 2);
  context.fillText(label, centre, height / 2);
  const data = pixels(context);
  if (data === undefined) return undefined;
  const { width: stride, height: lines } = canvas;
  let first = stride;
  let last = 0;
  let bottom = 0;
  for (let y = 0; y < lines; y += 1) {
    for (let x = 0; x < stride; x += 1) {
      if (data[(y * stride + x) * 4 + 3] === 0) continue;
      first = Math.min(first, x);
      last = Math.max(last, x + 1);
      bottom = y + 1;
    }
  }
  if (first >= last) return undefined;
  // OpenLayers leaves the extra 2 px out of the anchor (docs/ui.md §6.26).
  const anchor = margin + columns / 2 - ratio;
  return {
    left: (anchor - first) / ratio,
    right: (last - anchor) / ratio,
    bottom: (bottom - margin - rows / 2) / ratio,
  };
}

// The label's ink starts LABEL_GAP below the farthest the arrow reaches at any heading. The box
// holds the arrow at every heading and the label, in CSS px round the spot.
function labelPlace(
  label: string,
  font: string,
  reach: number,
  ratio: number,
): {
  readonly x: number;
  readonly y: number;
  readonly box: RestingBox;
  readonly padding: number[];
} {
  const context = new OffscreenCanvas(1, 1).getContext("2d");
  if (context !== null) {
    context.font = font;
    context.textBaseline = "middle";
    context.textAlign = "center";
  }
  const metrics = context?.measureText(label);
  const ascent = metrics?.actualBoundingBoxAscent ?? LABEL_SIZE / 2;
  const descent = metrics?.actualBoundingBoxDescent ?? LABEL_SIZE / 2;
  const left = metrics?.actualBoundingBoxLeft ?? (label.length * LABEL_SIZE) / 2;
  const right = metrics?.actualBoundingBoxRight ?? left;
  const width = metrics?.width ?? left + right;
  const x = Math.trunc(left - right) / 2;
  const ink = context === null ? undefined : labelInk(context, label, font, width, ratio);
  const bounds = ink ?? {
    left: left + LABEL_LINE / 2,
    right: right + LABEL_LINE / 2,
    bottom: descent + LABEL_LINE / 2,
  };
  const y = reach + LABEL_GAP + Math.ceil((ascent + LABEL_LINE / 2) * ratio) / ratio;
  // Half a device pixel for snapping and one for rotated text (docs/ui.md §6.26).
  const allowance = 1.5 / ratio;
  const side = Math.max(reach, Math.ceil(Math.max(bounds.left - x, bounds.right + x) + allowance));
  const bottom = Math.ceil(y + bounds.bottom + allowance);
  // Include the arrow in the label obstacle. Rotating the whole image would reserve its transparent corners.
  const extra = Math.max(0, reach + Math.abs(x) - width / 2);
  return {
    x,
    y,
    box: [-side, -reach, side, bottom],
    padding: [2 * reach + LABEL_GAP, extra, 0, extra],
  };
}

const BOX = "box";

// What the marker covers round its spot, which place names keep clear of (docs/ui.md 6.26).
export function playerBox(feature: FeatureLike): RestingBox | undefined {
  const box: unknown = feature.get(BOX);
  if (!Array.isArray(box)) return undefined;
  const [left, top, right, bottom]: ReadonlyArray<unknown> = box;
  return typeof left === "number" &&
    typeof top === "number" &&
    typeof right === "number" &&
    typeof bottom === "number"
    ? [left, top, right, bottom]
    : undefined;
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
    // The arrow and its label share one obstacle in the place names' overlap group.
    declutter: NAME_DECLUTTER,
    updateWhileAnimating: true,
    updateWhileInteracting: true,
  });
  layer.set("overlay", PLAYER_OVERLAY);
  // An empty canvas layer still costs a clear and a compose per frame (docs/performance.md, Lane 5).
  const source = layer.getSource()!;
  const show = () => layer.setVisible(source.getFeatures().length > 0);
  source.on("change", show);
  show();
  return layer;
}

// Without the extract's Player symbol the marker is a plain arrow in the map's label colours.
function fallbackArrow(tokens: MapTokens): RegularShape {
  return new RegularShape({
    points: 3,
    radius: FALLBACK_RADIUS,
    fill: new Fill({ color: tokens.label }),
    stroke: new Stroke({ color: tokens.outline, width: FALLBACK_LINE }),
    declutterMode: "none",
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
  const image =
    art === undefined ? fallbackArrow(tokens) : pictureIcon(art.image, art.picture, 1, "none");
  image.setRotation(markerRotation(spot.yaw));
  image.setRotateWithView(true);
  const font = `400 ${LABEL_SIZE * tokens.fontScale}px ${tokens.font}`;
  const reach = art === undefined ? FALLBACK_RADIUS + FALLBACK_LINE : art.reach;
  const place = labelPlace(
    label,
    font,
    reach,
    layer.getMapInternal()?.getPixelRatio() ?? window.devicePixelRatio,
  );
  const feature = new Feature(new Point([spot.x, spot.y]));
  feature.set(BOX, place.box);
  feature.setStyle(
    new Style({
      image,
      text: new Text({
        text: label,
        offsetX: place.x,
        offsetY: place.y,
        padding: place.padding,
        declutterMode: "obstacle",
        font,
        fill: new Fill({ color: tokens.label }),
        stroke: new Stroke({ color: tokens.shadow, width: LABEL_LINE }),
      }),
    }),
  );
  source.addFeature(feature);
}
