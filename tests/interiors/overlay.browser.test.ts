import OlMap from "ol/Map";
import View from "ol/View";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { Schema } from "effect";
import { InteriorId } from "../../src/data/schema.ts";
import { createIndoorOverlay } from "../../src/interiors/overlay.ts";
import { cavePiece, floor, index, interior, rect } from "../builders.ts";

const id = Schema.decodeSync(InteriorId);

const host = document.createElement("div");
afterEach(() => host.remove());

// A solid picture, so any pixel it covers is painted.
function solidPicture(size: number, colour = "#c08040"): string {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d")!;
  context.fillStyle = colour;
  context.fillRect(0, 0, size, size);
  return canvas.toDataURL("image/png");
}

const rendered = (map: OlMap) =>
  new Promise<void>((resolve) => {
    map.once("rendercomplete", () => resolve());
    map.render();
  });

function draw(plans: ReturnType<typeof index>, resolution = 0.125, minResolution = 0.0625) {
  Object.assign(host.style, { width: "400px", height: "300px" });
  document.body.append(host);
  const overlay = createIndoorOverlay(plans, "", minResolution);
  const map = new OlMap({
    target: host,
    layers: [overlay.layer],
    controls: [],
    interactions: [],
    view: new View({ center: [0, 0], resolution }),
  });
  onTestFinished(() => map.dispose());
  const at = async (right: number) => {
    await rendered(map);
    return colourRightOfCentre(right);
  };
  return { map, show: overlay.show, at };
}

// A square picture at the fixture scale of 8 px per metre.
const square = (name: string, x: number, metres: number, minZ: number, colour = "#c08040") => ({
  ...floor(
    name,
    `fixture_${name}`,
    { x, y: 0 },
    0,
    rect(x - metres / 2, -metres / 2, x + metres / 2, metres / 2),
    minZ,
    minZ + 2.5,
  ),
  image: { path: solidPicture(metres * 8, colour), width: metres * 8, height: metres * 8 },
});

test("a cave bigger than the view is drawn while its centre is far off screen", async () => {
  // 2000 px at 0.125 m per pixel: 250 m wide, centred 120 m east of the view's centre, so it covers
  // the centre while its own centre is 280 px past the view's 50 m half-width.
  const piece = floor("big.t", "fixture_big", { x: 120, y: 0 }, 0, rect(0, -125, 245, 125), 0, 9);
  const cave = index([
    cavePiece("big", { ...piece, image: { path: solidPicture(2000), width: 2000, height: 2000 } }),
  ]);
  const { show, at } = draw(cave, 0.25, 0.25);
  show(new Map([[id("big"), 0]]), undefined);
  await expect.poll(() => at(0)).toEqual([192, 128, 64, 255]);
});

const readPixel: CanvasRenderingContext2D["getImageData"] = Object.getOwnPropertyDescriptor(
  CanvasRenderingContext2D.prototype,
  "getImageData",
)!.value;
// The colour drawn `right` CSS px east of the view's centre, over every canvas of the map.
function colourRightOfCentre(right: number): ReadonlyArray<number> {
  for (const canvas of host.querySelectorAll("canvas")) {
    const context = canvas.getContext("2d");
    if (context === null || canvas.width === 0) continue;
    const ratio = canvas.width / 400;
    const data = readPixel.call(
      context,
      canvas.width / 2 + right * ratio,
      canvas.height / 2,
      1,
      1,
    ).data;
    if ((data[3] ?? 0) > 0) return [...data];
  }
  return [0, 0, 0, 0];
}

test("only the focused cave casts a shadow, even when canvas reads are unavailable", async () => {
  const plans = index([
    cavePiece("cave", square("cave.t", 0, 10, 0)),
    interior("house", [square("house.1", 0, 10, 5)]),
  ]);
  // The test samples pixels with the original method, bypassing this browser restriction.
  const reads = vi
    .spyOn(CanvasRenderingContext2D.prototype, "getImageData")
    .mockImplementation(() => {
      throw new DOMException("Canvas read blocked", "SecurityError");
    });
  onTestFinished(() => reads.mockRestore());
  const { show, at } = draw(plans);
  const cave = new Map([[id("cave"), 0]]);
  show(cave, id("cave"));
  // At 8 px per metre, 48 px is one metre beyond the picture's east edge.
  await expect.poll(async () => (await at(48))[3]).toBeGreaterThan(0);
  const [red = 0, green = 0, blue = 0] = colourRightOfCentre(48);
  expect(Math.max(red, green, blue)).toBeLessThan(16);
  expect(colourRightOfCentre(0)).toEqual([192, 128, 64, 255]);

  show(cave, id("house"));
  expect(await at(0)).toEqual([192, 128, 64, 255]);
  expect(colourRightOfCentre(48)).toEqual([0, 0, 0, 0]);
  show(new Map([[id("house"), 0]]), id("house"));
  await expect.poll(async () => (await at(0))[3]).toBe(Math.round(255 * 0.85));
  expect(colourRightOfCentre(48)).toEqual([0, 0, 0, 0]);
  expect(reads).not.toHaveBeenCalled();
});

test("a house draws over a cave around it, and the plan in focus over every other plan", async () => {
  // A 40 m blue cave, a 10 m green house at its centre and a 40 m red cave 10 m east.
  // The house comes first, so creation order alone would draw it under the caves.
  const plans = index([
    interior("house", [square("house.1", 0, 10, 0, "#00ff00")]),
    cavePiece("blue", square("blue.t", 0, 40, 0, "#0000ff")),
    cavePiece("red", square("red.t", 10, 40, 0, "#ff0000"), [], "levels/fixture_land/other.w2l"),
  ]);
  const { show, at } = draw(plans);
  const levels = new Map([
    [id("house"), 0],
    [id("blue"), 0],
    [id("red"), 0],
  ]);
  // 100 px east is 12.5 m: inside both caves, outside the house.
  show(levels, undefined);
  await expect.poll(async () => (await at(0))[1] ?? 0).toBeGreaterThan(200);
  expect((await at(0))[2] ?? 0).toBeLessThan(60);
  show(levels, id("red"));
  await expect.poll(() => at(100)).toEqual([255, 0, 0, 255]);
  show(levels, id("blue"));
  await expect.poll(() => at(100)).toEqual([0, 0, 255, 255]);
});

test("a cave under a settlement is drawn only when the map names it", async () => {
  const house = (name: string, x: number) =>
    interior(name, [square(`${name}.1`, x, 4, 5, "#00ff00")]);
  const sewer = cavePiece("sewer", square("sewer.t", 0, 40, 0, "#0000ff"));
  const plans = index([sewer, house("a", -12), house("b", 12), house("c", 16)]);
  const { show, at } = draw(plans);
  show(new Map(), undefined);
  expect(await at(0)).toEqual([0, 0, 0, 0]);
  show(new Map([[id("sewer"), 0]]), id("sewer"));
  await expect.poll(() => at(0)).toEqual([0, 0, 255, 255]);
});

test("switching floors replaces the picture and clears plans no longer shown", async () => {
  const { show, at } = draw(
    index([
      cavePiece("low", square("low.t", 10, 10, 2)),
      interior("house", [
        square("house.1", 0, 4, 20, "#ff0000"),
        square("house.2", 0, 6, 23, "#00ff00"),
      ]),
    ]),
  );
  show(
    new Map([
      [id("low"), 0],
      [id("house"), 1],
    ]),
    undefined,
  );
  await expect.poll(async () => (await at(0))[1]).toBe(255);
  await expect.poll(() => at(80)).toEqual([192, 128, 64, 255]);
  show(new Map([[id("house"), 0]]), undefined);
  await expect.poll(async () => (await at(0))[0]).toBe(255);
  expect(colourRightOfCentre(20)).toEqual([0, 0, 0, 0]);
  expect(colourRightOfCentre(80)).toEqual([0, 0, 0, 0]);
});

test("a higher cave piece draws over a lower one where they overlap", async () => {
  const plans = index([
    cavePiece("high", square("high.t", 5, 20, 10, "#ff0000")),
    cavePiece("low", square("low.t", -5, 20, 2, "#0000ff"), [], "levels/fixture_land/other.w2l"),
  ]);
  const { show, at } = draw(plans);
  show(
    new Map([
      [id("high"), 0],
      [id("low"), 0],
    ]),
    undefined,
  );
  // 2 m east of the centre lies inside both.
  await expect.poll(() => at(16)).toEqual([255, 0, 0, 255]);
});

test("a pan keeps the picture at its world position", async () => {
  const { map, show, at } = draw(index([cavePiece("cave", square("cave.t", 0, 10, 0))]));
  show(new Map([[id("cave"), 0]]), undefined);
  await expect.poll(() => at(0)).toEqual([192, 128, 64, 255]);
  for (const x of [4, 8, 12, 16]) {
    map.getView().setCenter([x, 0]);
    await rendered(map);
  }
  expect(colourRightOfCentre(-160)).toEqual([192, 128, 64, 255]);
  expect(colourRightOfCentre(0)).toEqual([0, 0, 0, 0]);
});
