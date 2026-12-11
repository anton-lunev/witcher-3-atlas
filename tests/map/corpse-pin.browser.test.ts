import { expect, test } from "vitest";
import { MAP_SCALE } from "../../src/map/pin-symbols.ts";
import { skullSymbol } from "../../tools/extract/white-pin.ts";
import { svgDocument, wholeView } from "../../tools/extract/svg.ts";

const WHITE = 235;
const DARK = 120;

/** The skull's SVG at `ratio`, decoded and drawn at device pixels; `at` reads one twip position. */
async function skullPixels(ratio: number) {
  const { layers, viewBox } = skullSymbol();
  const view = wholeView(viewBox, MAP_SCALE, ratio);
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent(svgDocument(layers, view, new Map(), () => ""))}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = view.width * ratio;
  canvas.height = view.height * ratio;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return (twipX: number, twipY: number) => {
    const x = Math.floor(((twipX - view.box[0]) / view.box[2]) * canvas.width);
    const y = Math.floor(((twipY - view.box[1]) / view.box[3]) * canvas.height);
    const [red = 0, , , alpha = 0] = context.getImageData(x, y, 1, 1).data;
    return { red, alpha };
  };
}

test.each([1, 2])(
  "the corpse pin draws a white skull with dark sockets and nose at pixel ratio %i",
  async (ratio) => {
    const at = await skullPixels(ratio);
    // The cranium and the bone between the sockets are white, opaque.
    for (const [x, y] of [
      [0, -80],
      [0, -10],
      [-80, -60],
      [80, -60],
      [0, 100],
    ] as const) {
      expect(at(x, y), `white at ${x},${y}`).toMatchObject({ alpha: 255 });
      expect(at(x, y).red).toBeGreaterThan(WHITE);
    }
    // Both sockets and the nose are the pins' dark.
    for (const [x, y] of [
      [-44, -3],
      [44, -3],
      [0, 58],
    ] as const) {
      expect(at(x, y).red, `dark at ${x},${y}`).toBeLessThan(DARK);
    }
    // The outline runs round the cranium, and the corner of the picture is empty.
    expect(at(-110, -22).red).toBeLessThan(DARK);
    expect(at(-114, -130).alpha).toBe(0);
  },
);

test("the teeth are told apart by dark gaps once the pin is drawn at pixel ratio 2", async () => {
  const at = await skullPixels(2);
  expect(at(-17, 118).red).toBeLessThan(DARK);
  expect(at(17, 118).red).toBeLessThan(DARK);
  expect(at(0, 118).red).toBeGreaterThan(WHITE);
  expect(at(-38, 118).red).toBeGreaterThan(WHITE);
});
