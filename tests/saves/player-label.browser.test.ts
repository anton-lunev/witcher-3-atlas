// The player label clears the arrow at every heading (docs/ui.md 6.26).
import { Schema } from "effect";
import Feature from "ol/Feature";
import Point from "ol/geom/Point";
import VectorLayer from "ol/layer/Vector";
import OlMap from "ol/Map";
import VectorSource from "ol/source/Vector";
import Fill from "ol/style/Fill";
import Style from "ol/style/Style";
import Text from "ol/style/Text";
import View from "ol/View";
import { Projection } from "ol/proj";
import { afterEach, expect, test, vi } from "vitest";
import { PinPicture } from "../../src/data/schema.ts";
import { NAME_DECLUTTER, PLACE_LABEL_LAYER_Z } from "../../src/map/layer-order.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
import {
  createPlayerLayer,
  playerArt,
  playerBox,
  setPlayer,
} from "../../src/saves/player-layer.ts";
import "../../src/index.css";

const SIZE = 200;
// A stand-in arrow, 50 px square with its anchor in the middle: the tip 22 px up, the tail 20 px down.
const ARROW = "M25 3L40 38L31 38L25 45L19 38L10 38Z";
const PLAYER_FILE = "data/pins/Player.0000000000000000.svg";
const picture = Schema.decodeSync(PinPicture)({
  files: [PLAYER_FILE, PLAYER_FILE, PLAYER_FILE],
  width: 50,
  height: 50,
  anchor: [25, 25],
});

const svg = async (body: string, ratio = 1): Promise<HTMLImageElement> => {
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${50 * ratio}" height="${50 * ratio}" viewBox="0 0 50 50">${body}</svg>`,
  )}`;
  await image.decode();
  return image;
};

const mounted: Array<{ map: OlMap; target: HTMLElement }> = [];
afterEach(() => {
  for (const { map, target } of mounted.splice(0)) {
    map.setTarget(undefined);
    target.remove();
  }
});

const mount = (ratio = 2) => {
  const target = document.createElement("div");
  target.style.cssText = `width:${SIZE}px;height:${SIZE}px;position:absolute;left:0;top:0`;
  document.body.append(target);
  const layer = createPlayerLayer();
  const view = new View({
    projection: new Projection({ code: "atlas:test", units: "m", extent: [-256, -256, 256, 256] }),
    center: [0, 0],
    resolution: 1,
  });
  const map = new OlMap({ target, view, controls: [], layers: [layer], pixelRatio: ratio });
  mounted.push({ map, target });
  // The inked rows and columns, in CSS px from the player's spot.
  const ink = () => {
    map.renderSync();
    const canvas = target.querySelector("canvas")!;

    // OpenLayers turns the backing canvas with CSS when the view rotates.
    const screen = new OffscreenCanvas(SIZE * ratio, SIZE * ratio).getContext("2d")!;
    screen.setTransform(
      new DOMMatrix().scale(ratio).multiply(new DOMMatrix(canvas.style.transform)),
    );
    screen.drawImage(canvas, 0, 0);
    const { data, width, height } = screen.getImageData(0, 0, SIZE * ratio, SIZE * ratio);
    let top = Infinity;
    let bottom = -Infinity;
    let left = Infinity;
    let right = -Infinity;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if ((data[(y * width + x) * 4 + 3] ?? 0) === 0) continue;
        top = Math.min(top, y);
        bottom = Math.max(bottom, y + 1);
        left = Math.min(left, x);
        right = Math.max(right, x + 1);
      }
    }
    const [cx = 0, cy = 0] = map.getPixelFromCoordinate([0, 0]);
    return {
      top: top / ratio - cy,
      bottom: bottom / ratio - cy,
      left: left / ratio - cx,
      right: right / ratio - cx,
      centre: (left + right) / 2 / ratio - cx,
    };
  };
  // Pure red pixels across every canvas the map drew.
  const red = () => {
    map.renderSync();
    let count = 0;
    for (const canvas of target.querySelectorAll("canvas")) {
      const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
      for (let index = 0; index < data.length; index += 4) {
        if (data[index]! > 200 && data[index + 1]! < 40 && data[index + 2]! < 40) count += 1;
      }
    }
    return count;
  };
  return { map, layer, ink, red };
};

test.each([1, 2, 3])(
  "the label's ink starts 2 px below the farthest the arrow reaches at any heading at ratio %i",
  async (ratio) => {
    await document.fonts.load(
      "20px 'Sofia Sans Condensed Variable'",
      `${en.save.playerMarker}${ru.save.playerMarker}`,
    );
    const arrow = playerArt(await svg(`<path d="${ARROW}"/>`, ratio), picture)!;
    const blank = { ...arrow, image: await svg("", ratio) };
    const { map, layer, ink } = mount(ratio);
    const yaws = Array.from({ length: 24 }, (_, step) => step * 15);
    const lowest = Math.max(
      ...yaws.map((yaw) => {
        setPlayer(layer, { x: 0, y: 0, yaw }, arrow, "");
        return ink().bottom;
      }),
    );
    // The tip turned straight down reaches 22 px.
    expect(lowest).toBeCloseTo(22, 0);
    for (const label of [en.save.playerMarker, ru.save.playerMarker, "Игрок Игрок Игрок"]) {
      let upright = 0;
      for (const yaw of [0, 90, 180]) {
        map.getView().setRotation((yaw * Math.PI) / 180);
        setPlayer(layer, { x: 0, y: 0, yaw }, blank, label);
        const text = ink();
        const box = playerBox(layer.getSource()!.getFeatures()[0]!)!;
        expect(text.top - lowest).toBeGreaterThanOrEqual(1.5);
        expect(text.top - lowest).toBeLessThanOrEqual(2.5);
        // A turned map draws the text rotated, up to a device pixel off the upright text (docs/ui.md §6.26).
        if (yaw === 0) {
          upright = text.centre;
          expect(Math.abs(text.centre)).toBeLessThanOrEqual(0.5);
        } else
          expect(Math.round(Math.abs(text.centre - upright) * ratio * 2) / 2).toBeLessThanOrEqual(
            1,
          );
        expect(text.left).toBeGreaterThanOrEqual(box[0]);
        expect(text.right).toBeLessThanOrEqual(box[2]);
        expect(text.bottom).toBeLessThanOrEqual(box[3]);
      }
    }
  },
);

test("the box covers the label between device pixels at fractional ratios", async () => {
  await document.fonts.load(
    "20px 'Sofia Sans Condensed Variable'",
    en.save.playerMarker + ru.save.playerMarker,
  );
  const arrow = playerArt(await svg(`<path d="${ARROW}"/>`), picture)!;
  const blank = { ...arrow, image: await svg("") };
  for (const ratio of [0.8, 1.25, 2.25]) {
    const { map, layer, ink } = mount(ratio);
    for (const label of [en.save.playerMarker, ru.save.playerMarker]) {
      setPlayer(layer, { x: 0, y: 0, yaw: 0 }, blank, label);
      const box = playerBox(layer.getSource()!.getFeatures()[0]!)!;
      for (const rotation of [0, Math.PI / 2, Math.PI]) {
        map.getView().setRotation(rotation);
        for (const offset of [0.01, 0.49, 0.51, 0.99]) {
          map.getView().setCenter([-offset / ratio, offset / ratio]);
          const text = ink();
          expect(text.left).toBeLessThan(text.right);
          expect(text.left).toBeGreaterThanOrEqual(box[0]);
          expect(text.right).toBeLessThanOrEqual(box[2]);
          expect(text.bottom).toBeLessThanOrEqual(box[3]);
        }
      }
    }
  }
});

test("a canvas that denies pixel reads falls back to the triangle", async () => {
  const { layer, ink } = mount();
  const image = await svg(`<path d="${ARROW}"/>`);
  const read = vi
    .spyOn(OffscreenCanvasRenderingContext2D.prototype, "getImageData")
    .mockImplementation(() => {
      throw new DOMException("Canvas is tainted", "SecurityError");
    });
  try {
    const art = playerArt(image, picture);
    expect(art).toBeUndefined();
    setPlayer(layer, { x: 0, y: 0, yaw: 0 }, art, en.save.playerMarker);
  } finally {
    read.mockRestore();
  }
  const text = ink();
  const box = playerBox(layer.getSource()!.getFeatures()[0]!)!;
  expect(text.bottom).toBeGreaterThan(0);
  expect(text.left).toBeGreaterThanOrEqual(box[0]);
  expect(text.right).toBeLessThanOrEqual(box[2]);
  expect(text.bottom).toBeLessThanOrEqual(box[3]);
});

test("a place name that would meet the player or its label gives way to them", async () => {
  await document.fonts.load("20px 'Sofia Sans Condensed Variable'", en.save.playerMarker);
  const arrow = playerArt(await svg(`<path d="${ARROW}"/>`), picture)!;
  const { map, layer, red } = mount();
  // An ordinary place name in red, centred where the label sits.
  const name = new Feature(new Point([0, -36]));
  name.setStyle(
    new Style({
      text: new Text({
        text: "Woesong Bridge",
        font: "20px sans-serif",
        fill: new Fill({ color: "#ff0000" }),
      }),
    }),
  );
  map.addLayer(
    new VectorLayer({
      source: new VectorSource({ features: [name] }),
      zIndex: PLACE_LABEL_LAYER_Z,
      declutter: NAME_DECLUTTER,
    }),
  );
  setPlayer(layer, undefined, arrow, en.save.playerMarker);
  expect(red()).toBeGreaterThan(0);
  setPlayer(layer, { x: 0, y: 0, yaw: 0 }, arrow, en.save.playerMarker);
  expect(red()).toBe(0);
  name.getGeometry()!.setCoordinates([0, 0]);
  expect(red()).toBe(0);
  // At 45 degrees a transparent corner reaches 35 px above the anchor, but the arrow never exceeds 22.
  name.getGeometry()!.setCoordinates([0, 42]);
  setPlayer(layer, { x: 0, y: 0, yaw: 45 }, arrow, en.save.playerMarker);
  expect(red()).toBeGreaterThan(0);
});

test("the player draws on the first frame after a save loads or the layer remounts", () => {
  const { map, layer, ink } = mount();
  const spot = { x: 0, y: 0, yaw: 0 };
  map.renderSync();
  expect(layer.getVisible()).toBe(false);
  setPlayer(layer, spot, undefined, en.save.playerMarker);
  expect(ink().bottom).toBeGreaterThan(0);
  setPlayer(layer, undefined, undefined, en.save.playerMarker);
  map.renderSync();
  expect(layer.getVisible()).toBe(false);
  map.removeLayer(layer);
  setPlayer(layer, spot, undefined, ru.save.playerMarker);
  map.addLayer(layer);
  expect(ink().bottom).toBeGreaterThan(0);
});
