import { Schema } from "effect";
import OlMap from "ol/Map";
import View from "ol/View";
import { Projection } from "ol/proj";
import { afterEach, expect, test, vi } from "vitest";
import { PinPicture } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
import { createPlayerLayer, playerArt, setPlayer } from "../../src/saves/player-layer.ts";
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
  const drawn = () => {
    map.renderSync();
    const canvas = target.querySelector("canvas")!;
    return canvas
      .getContext("2d")!
      .getImageData(0, 0, canvas.width, canvas.height)
      .data.some((value, index) => index % 4 === 3 && value > 0);
  };
  return { map, layer, drawn };
};

test("a canvas that denies pixel reads falls back to the triangle", async () => {
  const { layer, drawn } = mount();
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
  expect(drawn()).toBe(true);
});

test("the player draws on the first frame after a save loads or the layer remounts", () => {
  const { map, layer, drawn } = mount();
  const spot = { x: 0, y: 0, yaw: 0 };
  map.renderSync();
  expect(layer.getVisible()).toBe(false);
  setPlayer(layer, spot, undefined, en.save.playerMarker);
  expect(drawn()).toBe(true);
  setPlayer(layer, undefined, undefined, en.save.playerMarker);
  map.renderSync();
  expect(layer.getVisible()).toBe(false);
  map.removeLayer(layer);
  setPlayer(layer, spot, undefined, ru.save.playerMarker);
  map.addLayer(layer);
  expect(drawn()).toBe(true);
});
