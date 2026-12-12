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
import { afterEach, expect, test } from "vitest";
import { PinPicture } from "../../src/data/schema.ts";
import { NAME_DECLUTTER, PLACE_LABEL_LAYER_Z } from "../../src/map/layer-order.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
import { createPlayerLayer, playerArt, setPlayer } from "../../src/saves/player-layer.ts";
import "../../src/index.css";

const SIZE = 200;
const RATIO = 2;
// A stand-in arrow, 50 px square with its anchor in the middle: the tip 22 px up, the tail 20 px down.
const ARROW = "M25 3L40 38L31 38L25 45L19 38L10 38Z";
const PLAYER_FILE = "data/pins/Player.0000000000000000.svg";
const picture = Schema.decodeSync(PinPicture)({
  files: [PLAYER_FILE, PLAYER_FILE, PLAYER_FILE],
  width: 50,
  height: 50,
  anchor: [25, 25],
});

const svg = async (body: string): Promise<HTMLImageElement> => {
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50">${body}</svg>`,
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

const mount = () => {
  const target = document.createElement("div");
  target.style.cssText = `width:${SIZE}px;height:${SIZE}px;position:absolute;left:0;top:0`;
  document.body.append(target);
  const layer = createPlayerLayer();
  const view = new View({
    projection: new Projection({ code: "atlas:test", units: "m", extent: [-256, -256, 256, 256] }),
    center: [0, 0],
    resolution: 1,
  });
  const map = new OlMap({ target, view, controls: [], layers: [layer], pixelRatio: RATIO });
  mounted.push({ map, target });
  // The inked rows and columns, in CSS px from the player's spot.
  const ink = () => {
    map.renderSync();
    const canvas = target.querySelector("canvas")!;
    const { data, width, height } = canvas
      .getContext("2d")!
      .getImageData(0, 0, canvas.width, canvas.height);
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
      top: top / RATIO - cy,
      bottom: bottom / RATIO - cy,
      centre: (left + right) / 2 / RATIO - cx,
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

test("the label's ink starts 2 px below the farthest the arrow reaches at any heading, centred under it", async () => {
  await document.fonts.load(
    "20px 'Sofia Sans Condensed Variable'",
    `${en.save.playerMarker}${ru.save.playerMarker}`,
  );
  const arrow = playerArt(await svg(`<path d="${ARROW}"/>`), picture);
  const blank = { ...arrow, image: await svg("") };
  const { layer, ink } = mount();
  const yaws = Array.from({ length: 24 }, (_, step) => step * 15);
  const lowest = Math.max(
    ...yaws.map((yaw) => {
      setPlayer(layer, { x: 0, y: 0, yaw }, arrow, "");
      return ink().bottom;
    }),
  );
  // The tip turned straight down reaches 22 px.
  expect(lowest).toBeCloseTo(22, 0);
  for (const label of [en.save.playerMarker, ru.save.playerMarker]) {
    for (const yaw of [0, 90, 180]) {
      setPlayer(layer, { x: 0, y: 0, yaw }, blank, label);
      const text = ink();
      expect(text.top - lowest).toBeGreaterThanOrEqual(1.5);
      expect(text.top - lowest).toBeLessThanOrEqual(2.5);
      expect(Math.abs(text.centre)).toBeLessThanOrEqual(0.5);
    }
  }
});

test("a place name that would meet the player or its label gives way to them", async () => {
  await document.fonts.load("20px 'Sofia Sans Condensed Variable'", en.save.playerMarker);
  const arrow = playerArt(await svg(`<path d="${ARROW}"/>`), picture);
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
});
