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
    return drawnAt(right);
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
  await expect.poll(() => at(0)).toBe(true);
});

const readPixel: CanvasRenderingContext2D["getImageData"] = Object.getOwnPropertyDescriptor(
  CanvasRenderingContext2D.prototype,
  "getImageData",
)!.value;
function drawnAt(right: number): boolean {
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
    if ((data[3] ?? 0) > 0) return true;
  }
  return false;
}

test("the focused plan draws when canvas reads are unavailable", async () => {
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
  await expect.poll(() => at(0)).toBe(true);

  show(cave, id("house"));
  expect(await at(0)).toBe(true);
  show(new Map([[id("house"), 0]]), id("house"));
  expect(await at(0)).toBe(true);
  expect(reads).not.toHaveBeenCalled();
});

test("a cave under a settlement is drawn only when the map names it", async () => {
  const house = (name: string, x: number) =>
    interior(name, [square(`${name}.1`, x, 4, 5, "#00ff00")]);
  const sewer = cavePiece("sewer", square("sewer.t", 0, 40, 0, "#0000ff"));
  const plans = index([sewer, house("a", -12), house("b", 12), house("c", 16)]);
  const { show, at } = draw(plans);
  show(new Map(), undefined);
  expect(await at(0)).toBe(false);
  show(new Map([[id("sewer"), 0]]), id("sewer"));
  await expect.poll(() => at(0)).toBe(true);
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
  await expect.poll(() => at(20)).toBe(true);
  await expect.poll(() => at(80)).toBe(true);
  show(new Map([[id("house"), 0]]), undefined);
  await expect.poll(() => at(0)).toBe(true);
  await expect.poll(() => at(20)).toBe(false);
  expect(drawnAt(80)).toBe(false);
});

test("a pan keeps the picture at its world position", async () => {
  const { map, show, at } = draw(index([cavePiece("cave", square("cave.t", 0, 10, 0))]));
  show(new Map([[id("cave"), 0]]), undefined);
  await expect.poll(() => at(0)).toBe(true);
  for (const x of [4, 8, 12, 16]) {
    map.getView().setCenter([x, 0]);
    await rendered(map);
  }
  expect(drawnAt(-160)).toBe(true);
  expect(drawnAt(0)).toBe(false);
});
