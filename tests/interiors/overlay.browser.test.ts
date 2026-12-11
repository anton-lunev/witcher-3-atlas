import OlMap from "ol/Map";
import View from "ol/View";
import { afterEach, expect, test, vi } from "vitest";
import { Schema } from "effect";
import { InteriorId } from "../../src/data/schema.ts";
import { createIndoorOverlay } from "../../src/interiors/overlay.ts";
import { SameOriginIcon } from "../../src/map/same-origin-icon.ts";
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

function paintedAtCentre(): boolean {
  return [...host.querySelectorAll("canvas")].some((canvas) => {
    const context = canvas.getContext("2d");
    if (context === null || canvas.width === 0) return false;
    const [, , , alpha] = context.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
    return (alpha ?? 0) > 0;
  });
}

test("a cave bigger than the view is drawn while its centre is far off screen", async () => {
  // 2000 px at 0.125 m per pixel: 250 m wide, centred 120 m east of the view's centre, so it covers
  // the centre while its own centre is 280 px past the view's 50 m half-width.
  const piece = floor("big.t", "fixture_big", { x: 120, y: 0 }, 0, rect(0, -125, 245, 125), 0, 9);
  const cave = index([
    cavePiece("big", { ...piece, image: { path: solidPicture(2000), width: 2000, height: 2000 } }),
  ]);
  const overlay = createIndoorOverlay(cave, "", 0.25);
  overlay.show(new Map([[id("big"), 0]]), undefined);
  Object.assign(host.style, { width: "400px", height: "300px" });
  document.body.append(host);
  const map = new OlMap({
    target: host,
    layers: [overlay.layer],
    controls: [],
    interactions: [],
    view: new View({ center: [0, 0], resolution: 0.25 }),
  });
  await expect.poll(async () => (await rendered(map), paintedAtCentre())).toBe(true);
  map.setTarget(undefined);
});

// The colour drawn `right` CSS px east of the view's centre, over every canvas of the map.
function colourRightOfCentre(right: number): ReadonlyArray<number> {
  for (const canvas of host.querySelectorAll("canvas")) {
    const context = canvas.getContext("2d");
    if (context === null || canvas.width === 0) continue;
    const ratio = canvas.width / 400;
    const data = context.getImageData(
      canvas.width / 2 + right * ratio,
      canvas.height / 2,
      1,
      1,
    ).data;
    if ((data[3] ?? 0) > 0) return [...data];
  }
  return [0, 0, 0, 0];
}

test("the cave in focus darkens the ground around its picture; another cave and a building do not", async () => {
  // 10 m wide at 0.125 m per pixel and a view of 0.125 m per pixel: its east edge is 40 px out.
  const piece = (id: string) => ({
    ...floor(id, `fixture_${id}`, { x: 0, y: 0 }, 0, rect(-5, -5, 5, 5), 0, 3),
    image: { path: solidPicture(80), width: 80, height: 80 },
  });
  Object.assign(host.style, { width: "400px", height: "300px" });
  document.body.append(host);
  const drawn = async (plans: ReturnType<typeof index>, plan: string, focus = plan) => {
    const overlay = createIndoorOverlay(plans, "", 0.0625);
    overlay.show(new Map([[id(plan), 0]]), id(focus));
    const map = new OlMap({
      target: host,
      layers: [overlay.layer],
      controls: [],
      interactions: [],
      view: new View({ center: [0, 0], resolution: 0.125 }),
    });
    return map;
  };
  const cave = await drawn(index([cavePiece("cave", piece("cave.t"))]), "cave");
  // 1 m past the edge the shade is drawn, dark; the picture itself keeps its colour.
  await expect
    .poll(async () => (await rendered(cave), colourRightOfCentre(48)[3] ?? 0))
    .toBeGreaterThan(0);
  const [red = 0, green = 0, blue = 0] = colourRightOfCentre(48);
  expect(Math.max(red, green, blue)).toBeLessThan(16);
  expect(colourRightOfCentre(0)).toEqual([192, 128, 64, 255]);
  cave.setTarget(undefined);

  const other = await drawn(index([cavePiece("cave", piece("cave.t"))]), "cave", "elsewhere");
  await expect
    .poll(async () => (await rendered(other), colourRightOfCentre(0)))
    .toEqual([192, 128, 64, 255]);
  expect(colourRightOfCentre(48)).toEqual([0, 0, 0, 0]);
  other.setTarget(undefined);

  const house = await drawn(index([interior("house", [piece("house.1")])]), "house");
  await expect
    .poll(async () => (await rendered(house), colourRightOfCentre(0)[3] ?? 0))
    .toBe(Math.round(255 * 0.85));
  expect(colourRightOfCentre(48)).toEqual([0, 0, 0, 0]);
  house.setTarget(undefined);
});

test("a house draws over a cave around it, and the plan in focus over every other plan", async () => {
  // A 40 m blue cave, a 10 m green house at its centre and a 40 m red cave 10 m east.
  const square = (name: string, x: number, metres: number, colour: string) => ({
    ...floor(
      name,
      `fixture_${name}`,
      { x, y: 0 },
      0,
      rect(x - metres / 2, -metres / 2, x + metres / 2, metres / 2),
      0,
      3,
    ),
    image: { path: solidPicture(metres * 8, colour), width: metres * 8, height: metres * 8 },
  });
  // The house comes first, so creation order alone would draw it under the caves.
  const plans = index([
    interior("house", [square("house.1", 0, 10, "#00ff00")]),
    cavePiece("blue", square("blue.t", 0, 40, "#0000ff")),
    cavePiece("red", square("red.t", 10, 40, "#ff0000"), [], "levels/fixture_land/other.w2l"),
  ]);
  Object.assign(host.style, { width: "400px", height: "300px" });
  document.body.append(host);
  const overlay = createIndoorOverlay(plans, "", 0.0625);
  const map = new OlMap({
    target: host,
    layers: [overlay.layer],
    controls: [],
    interactions: [],
    view: new View({ center: [0, 0], resolution: 0.125 }),
  });
  const levels = new Map([
    [id("house"), 0],
    [id("blue"), 0],
    [id("red"), 0],
  ]);
  const at = async (right: number) => (await rendered(map), colourRightOfCentre(right));
  // 100 px east is 12.5 m: inside both caves, outside the house.
  overlay.show(levels, undefined);
  await expect.poll(async () => (await at(0))[1] ?? 0).toBeGreaterThan(200);
  expect((await at(0))[2] ?? 0).toBeLessThan(60);
  overlay.show(levels, id("red"));
  await expect.poll(() => at(100)).toEqual([255, 0, 0, 255]);
  overlay.show(levels, id("blue"));
  await expect.poll(() => at(100)).toEqual([0, 0, 255, 255]);
  map.setTarget(undefined);
});

test("a cave under a settlement is drawn only when the map names it", async () => {
  const house = (name: string, x: number) =>
    interior(name, [
      {
        ...floor(`${name}.1`, `fixture_${name}`, { x, y: 0 }, 0, rect(x - 2, -2, x + 2, 2), 5, 8),
        image: { path: solidPicture(32, "#00ff00"), width: 32, height: 32 },
      },
    ]);
  const sewer = cavePiece("sewer", {
    ...floor("sewer.t", "fixture_sewer", { x: 0, y: 0 }, 0, rect(-20, -20, 20, 20), 0, 3),
    image: { path: solidPicture(320, "#0000ff"), width: 320, height: 320 },
  });
  const plans = index([sewer, house("a", -12), house("b", 12), house("c", 16)]);
  Object.assign(host.style, { width: "400px", height: "300px" });
  document.body.append(host);
  const overlay = createIndoorOverlay(plans, "", 0.0625);
  const map = new OlMap({
    target: host,
    layers: [overlay.layer],
    controls: [],
    interactions: [],
    view: new View({ center: [0, 0], resolution: 0.125 }),
  });
  overlay.show(new Map(), undefined);
  await rendered(map);
  expect(colourRightOfCentre(0)).toEqual([0, 0, 0, 0]);
  overlay.show(new Map([[id("sewer"), 0]]), id("sewer"));
  await expect
    .poll(async () => (await rendered(map), colourRightOfCentre(0)))
    .toEqual([0, 0, 255, 255]);
  map.setTarget(undefined);
});

test("the plan pictures and the shade are drawn without reading a canvas back", async () => {
  const piece = {
    ...floor("cave.t", "fixture_cave", { x: 0, y: 0 }, 0, rect(-5, -5, 5, 5), 0, 3),
    image: { path: solidPicture(80), width: 80, height: 80 },
  };
  const overlay = createIndoorOverlay(index([cavePiece("cave", piece)]), "", 0.0625);
  overlay.show(new Map([[id("cave"), 0]]), id("cave"));
  Object.assign(host.style, { width: "400px", height: "300px" });
  document.body.append(host);
  // OpenLayers' taint probe reads one pixel back per new image; nothing else here reads a canvas.
  const reads = vi.spyOn(CanvasRenderingContext2D.prototype, "getImageData");
  const map = new OlMap({
    target: host,
    layers: [overlay.layer],
    controls: [],
    interactions: [],
    view: new View({ center: [0, 0], resolution: 0.125 }),
  });
  const [feature] = overlay.layer.getSource()?.getFeatures() ?? [];
  const styles = () => [overlay.layer.getStyleFunction()?.(feature!, 0.125) ?? []].flat();
  await expect.poll(async () => (await rendered(map), styles().length)).toBe(2);
  await rendered(map);
  expect(reads).not.toHaveBeenCalled();
  reads.mockRestore();
  map.setTarget(undefined);
});

// A plan picture: `metres` wide at x, painted `colour`, its piece's floor at minZ.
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

test("the layer holds only the shown levels' pictures, already in drawing order", async () => {
  // Created high first, so creation order alone would draw the higher cave under the lower one.
  const plans = index([
    cavePiece("high", square("high.t", 30, 10, 10)),
    cavePiece("low", square("low.t", 10, 10, 2), [], "levels/fixture_land/other.w2l"),
    interior("house", [square("house.1", -20, 4, 20), square("house.2", -20, 6, 23)]),
  ]);
  const overlay = createIndoorOverlay(plans, "", 0.0625);
  const shownXs = () =>
    (overlay.layer.getSource()?.getFeatures() ?? []).map((feature) => {
      const [minX = 0, , maxX = 0] = feature.getGeometry()?.getExtent() ?? [];
      return (minX + maxX) / 2;
    });
  overlay.show(
    new Map([
      [id("high"), 0],
      [id("low"), 0],
      [id("house"), 1],
    ]),
    undefined,
  );
  // Per frame the layer draws its source's features in their order: it sorts none of them.
  expect(overlay.layer.getRenderOrder()).toBeNull();
  expect(shownXs()).toEqual([10, 30, -20]);
  overlay.show(new Map([[id("house"), 0]]), undefined);
  expect(shownXs()).toEqual([-20]);
});

test("a higher cave piece draws over a lower one where they overlap", async () => {
  const plans = index([
    cavePiece("high", square("high.t", 5, 20, 10, "#ff0000")),
    cavePiece("low", square("low.t", -5, 20, 2, "#0000ff"), [], "levels/fixture_land/other.w2l"),
  ]);
  Object.assign(host.style, { width: "400px", height: "300px" });
  document.body.append(host);
  const overlay = createIndoorOverlay(plans, "", 0.0625);
  const map = new OlMap({
    target: host,
    layers: [overlay.layer],
    controls: [],
    interactions: [],
    view: new View({ center: [0, 0], resolution: 0.125 }),
  });
  overlay.show(
    new Map([
      [id("high"), 0],
      [id("low"), 0],
    ]),
    undefined,
  );
  // 2 m east of the centre lies inside both.
  await expect
    .poll(async () => (await rendered(map), colourRightOfCentre(16)))
    .toEqual([255, 0, 0, 255]);
  map.setTarget(undefined);
});

test("a pan at one zoom draws the pictures again without restyling them", async () => {
  const plans = index([cavePiece("cave", square("cave.t", 0, 10, 0))]);
  Object.assign(host.style, { width: "400px", height: "300px" });
  document.body.append(host);
  const overlay = createIndoorOverlay(plans, "", 0.0625);
  overlay.show(new Map([[id("cave"), 0]]), undefined);
  const view = new View({ center: [0, 0], resolution: 0.125 });
  const map = new OlMap({
    target: host,
    layers: [overlay.layer],
    controls: [],
    interactions: [],
    view,
  });
  await expect.poll(async () => (await rendered(map), paintedAtCentre())).toBe(true);
  const scaled = vi.spyOn(SameOriginIcon.prototype, "setScale");
  // 4 m steps, past the 80 px (10 m) render buffer after three, so the layer builds its frame again.
  for (const x of [4, 8, 12, 16]) {
    view.setCenter([x, 0]);
    await rendered(map);
  }
  // The picture's west edge, 5 m west of its centre, now lies 21 m west of the view's centre.
  expect(colourRightOfCentre(-160)).toEqual([192, 128, 64, 255]);
  expect(scaled).not.toHaveBeenCalled();
  scaled.mockRestore();
  map.setTarget(undefined);
});

test("showing the same levels and focus again leaves the layer as it is", () => {
  const cave = index([
    cavePiece("cave", floor("cave.t", "fixture_cave", { x: 0, y: 0 }, 0, rect(-5, -5, 5, 5), 0, 3)),
  ]);
  const overlay = createIndoorOverlay(cave, "", 0.25);
  overlay.show(new Map([[id("cave"), 0]]), id("cave"));
  const revision = overlay.layer.getRevision();
  const source = overlay.layer.getSource()?.getRevision();
  overlay.show(new Map([[id("cave"), 0]]), id("cave"));
  expect(overlay.layer.getRevision()).toBe(revision);
  expect(overlay.layer.getSource()?.getRevision()).toBe(source);
  overlay.show(new Map([[id("cave"), 0]]), undefined);
  expect(overlay.layer.getRevision()).toBeGreaterThan(revision);
});
