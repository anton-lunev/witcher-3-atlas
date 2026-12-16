import Feature, { type FeatureLike } from "ol/Feature";
import Point from "ol/geom/Point";
import VectorLayer from "ol/layer/Vector";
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

export function playerArt(image: HTMLImageElement, picture: PinPicture): PlayerArt | undefined {
  const width = Math.ceil(picture.width * REACH_SAMPLES);
  const height = Math.ceil(picture.height * REACH_SAMPLES);
  const context = new OffscreenCanvas(width, height).getContext("2d");
  if (context === null) return undefined;
  context.drawImage(image, 0, 0, width, height);
  let data: Uint8ClampedArray;
  try {
    data = context.getImageData(0, 0, width, height).data;
  } catch (error) {
    // A tainted image would also taint the map's shared canvas.
    if (error instanceof DOMException && error.name === "SecurityError") return undefined;
    throw error;
  }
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

// The label's ink, outline included, in CSS px either side of where OpenLayers' label canvas
// centres the text. Chromium on Linux rounds measureText's ink box to whole pixels.
function labelInk(
  label: string,
  font: string,
  width: number,
  half: number,
  ratio: number,
): { readonly left: number; readonly right: number } | undefined {
  const centre = (width + LABEL_LINE) / 2;
  const middle = half + LABEL_LINE;
  const columns = Math.ceil((width + LABEL_LINE + 2) * ratio);
  const rows = Math.ceil(2 * middle * ratio);
  if (columns === 0 || rows === 0) return undefined;
  const context = new OffscreenCanvas(columns, rows).getContext("2d");
  if (context === null) return undefined;
  context.scale(ratio, ratio);
  context.font = font;
  context.textBaseline = "middle";
  context.textAlign = "center";
  context.lineWidth = LABEL_LINE;
  context.lineJoin = "round";
  context.strokeText(label, centre, middle);
  context.fillText(label, centre, middle);
  const { data } = context.getImageData(0, 0, columns, rows);
  let first = columns;
  let last = 0;
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      if (data[(y * columns + x) * 4 + 3] === 0) continue;
      first = Math.min(first, x);
      last = Math.max(last, x + 1);
    }
  }
  if (first >= last) return { left: 0, right: 0 };
  return { left: centre - first / ratio, right: last / ratio - centre };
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
  const ink = labelInk(label, font, width, Math.max(ascent, descent), ratio) ?? {
    left: left + LABEL_LINE / 2,
    right: right + LABEL_LINE / 2,
  };
  // OpenLayers anchors its label canvas at a whole-pixel width, then snaps it to a device pixel
  // (docs/ui.md §6.26).
  const centre =
    x + (width + LABEL_LINE + 2 - Math.ceil((width + LABEL_LINE + 2) * ratio) / ratio) / 2;
  const y = reach + LABEL_GAP + Math.ceil((ascent + LABEL_LINE / 2) * ratio) / ratio;
  const side = Math.max(
    reach,
    Math.ceil(Math.max(ink.left - centre, ink.right + centre) + 0.5 / ratio),
  );
  const bottom = Math.ceil(y + descent + LABEL_LINE / 2 + 0.5 / ratio);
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
