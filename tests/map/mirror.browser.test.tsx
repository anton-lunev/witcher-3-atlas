import { Schema } from "effect";
import Feature from "ol/Feature";
import Point from "ol/geom/Point";
import VectorLayer from "ol/layer/Vector";
import type OlMap from "ol/Map";
import VectorSource from "ol/source/Vector";
import { Suspense } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import type { LoadedRegion } from "../../src/data/atlas-data.ts";
import { RegionManifest } from "../../src/data/schema.ts";
import { AtlasMap } from "../../src/map/AtlasMap.tsx";
import type { Camera } from "../../src/map/camera.ts";
import { LEVELS, layerOf, manifestOf, NO_ARTWORK, quiet, recordImages } from "../browser.ts";
import "../../src/i18n/i18n.ts";

// Every cell listed, so the art the mirrors copy has no empty quarter.
const FULL = regionOf([
  { ...layerOf("regional"), levels: LEVELS.map((level) => ({ ...level, absent: [] })) },
]);

function regionOf(layers: ReadonlyArray<unknown>): LoadedRegion {
  return {
    baseUrl: "/data/regions/fixture-land/",
    manifest: Schema.decodeUnknownSync(RegionManifest)(manifestOf("fixture-land", layers)),
  };
}

// Each tile's quarters red, green, blue and white from the top left, so a mirror's side shows.
const QUARTERS = (() => {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d")!;
  for (const [colour, x, y] of [
    ["#ff0000", 0, 0],
    ["#00ff00", 32, 0],
    ["#0000ff", 0, 32],
    ["#ffffff", 32, 32],
  ] as const) {
    context.fillStyle = colour;
    context.fillRect(x, y, 32, 32);
  }
  return canvas.toDataURL();
})();

const mount = async (
  size: { width: number; height: number },
  camera: Camera,
  region = FULL,
  image = QUARTERS,
) => {
  recordImages(image);
  let map: OlMap | undefined;
  const screen = await render(
    <Suspense fallback={null}>
      <div style={{ width: `${size.width}px`, height: `${size.height}px` }}>
        <AtlasMap
          region={region}
          camera={camera}
          onCameraChange={() => {}}
          onMapReady={(ready) => (map = ready)}
        />
      </div>
    </Suspense>,
  );
  await expect.poll(() => map).toBeDefined();
  return { map: map!, screen };
};

const mirrorOf = (map: OlMap) =>
  map.getViewport()!.querySelector<HTMLCanvasElement>(".atlas-map-mirror canvas");

/** The mirror canvas's colour at a CSS pixel of the map. */
const colourAt = (canvas: HTMLCanvasElement, [x, y]: ReadonlyArray<number>) => {
  const scale = canvas.width / canvas.getBoundingClientRect().width;
  const [r, g, b, a] = canvas
    .getContext("2d")!
    .getImageData(Math.floor(x! * scale), Math.floor(y! * scale), 1, 1).data;
  return { r: r!, g: g!, b: b!, a: a! };
};

const drawn = async (map: OlMap): Promise<HTMLCanvasElement> => {
  await expect.poll(() => mirrorOf(map), { timeout: 5000 }).not.toBeNull();
  return mirrorOf(map)!;
};

afterEach(() => vi.restoreAllMocks());

test("a contained region zoomed out shows its mirrors on every side, without an empty band", async () => {
  // 512 m on a 1600 × 1000 map: covering would enlarge the finest art past its pixels, so it
  // contains, and at 8 m per px it is 64 px across in the middle.
  const { map } = await mount({ width: 1600, height: 1000 }, { x: 0, y: 0, res: 8 });
  const canvas = await drawn(map);
  const [width = 0, height = 0] = map.getSize()!;
  const [west = 0, north = 0] = map.getPixelFromCoordinate([-256, 256]);
  const [east = 0, south = 0] = map.getPixelFromCoordinate([256, -256]);
  expect(east - west).toBeCloseTo(64, 5);
  const gaps: Array<string> = [];
  for (let x = 0; x < width; x += 7) {
    for (let y = 0; y < height; y += 7) {
      const inside = x >= west - 1 && x <= east + 1 && y >= north - 1 && y <= south + 1;
      if (!inside && colourAt(canvas, [x, y]).a !== 255) gaps.push(`${x},${y}`);
    }
  }
  expect(gaps).toEqual([]);
  // The hole: the art alone draws the region.
  expect(colourAt(canvas, [(west + east) / 2, (north + south) / 2]).a).toBe(0);
  // Mirrored across each edge: the art's top-left quarter is red, the top right green, the bottom
  // left blue, so beside the west edge at the top is red, beside the east edge green, below blue.
  const near = (x: number, y: number) => colourAt(canvas, [x, y]);
  expect(near(west - 3, north + 6)).toMatchObject({ r: 255, g: 0, b: 0 });
  expect(near(east + 3, north + 6)).toMatchObject({ r: 0, g: 255, b: 0 });
  expect(near(west + 6, south + 3)).toMatchObject({ r: 0, g: 0, b: 255 });
  expect(near(east + 3, south + 3)).toMatchObject({ r: 255, g: 255, b: 255 });
  // Two extents away the art repeats unflipped: its top-left red again.
  expect(near(west - 128 + 6, north + 6)).toMatchObject({ r: 255, g: 0, b: 0 });
});

test("a pan to the extent's edge fills the uncovered half with the mirror", async () => {
  // At 1 m per px a 400 × 300 map lies inside the region; the centre on the west edge uncovers
  // the left half.
  const { map } = await mount({ width: 400, height: 300 }, { x: -256, y: 0, res: 1 });
  const canvas = await drawn(map);
  const [west = 0] = map.getPixelFromCoordinate([-256, 0]);
  expect(west).toBeCloseTo(200, 5);
  for (let x = 0; x < west - 1; x += 5) {
    for (let y = 0; y < 300; y += 5) expect(colourAt(canvas, [x, y]).a).toBe(255);
  }
  for (const y of [0, 150, 299]) {
    expect(colourAt(canvas, [west + 12, y]).a).toBeGreaterThan(0);
    expect(colourAt(canvas, [west + 32, y]).a).toBe(0);
  }
});

test("the blurred reflection fades across the art's dark rim without a luminance step", async () => {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 64;
  const ink = tile.getContext("2d")!;
  ink.fillStyle = "white";
  ink.fillRect(1, 0, 63, 64);
  ink.fillStyle = "black";
  ink.fillRect(0, 0, 1, 64);
  const { map } = await mount(
    { width: 400, height: 300 },
    { x: -256, y: 0, res: 1 },
    FULL,
    tile.toDataURL(),
  );
  await drawn(map);
  const shot = await page.screenshot({ element: map.getViewport()!, save: false, scale: "css" });
  const png = Uint8Array.from(atob(shot), (c) => c.charCodeAt(0));
  const image = await createImageBitmap(new Blob([png]));
  const [west = 0] = map.getPixelFromCoordinate([-256, 0]);
  ink.drawImage(image, west - 32, 100, 64, 1, 0, 0, 64, 1);
  image.close();
  const row = ink.getImageData(0, 0, 64, 1).data;
  const grey = (x: number) => row[(32 + x) * 4]!;
  expect(grey(-1)).toBeGreaterThan(64);
  expect(Math.abs(grey(0) - grey(-1))).toBeLessThanOrEqual(8);
  expect(grey(31)).toBe(255);
});

test("an odd-width RTL viewport keeps the mirror aligned with the art", async () => {
  const { map, screen } = await mount({ width: 400, height: 300 }, { x: -256, y: 0, res: 1 });
  const viewport = map.getViewport()!;
  viewport.dir = "rtl";
  const canvas = await drawn(map);
  map.getTargetElement()!.style.width = "401px";
  map.updateSize();
  map.renderSync();
  expect(canvas.getBoundingClientRect().width).toBe(404);
  expect(canvas.getBoundingClientRect().left).toBe(viewport.getBoundingClientRect().left);
  await screen.unmount();
  expect(canvas.width).toBe(0);
});

test("a view the art covers draws no mirror at all", async () => {
  const { map } = await mount({ width: 400, height: 300 }, { x: 0, y: 0, res: 1 });
  map.getView().setCenter([-200, 0]);
  await drawn(map);
  map.getView().setCenter([0, 0]);
  await expect.poll(() => mirrorOf(map)).toBeNull();
});

test("the mirrors take no hits and stay out of the layers and the accessibility tree", async () => {
  const { map } = await mount({ width: 400, height: 300 }, { x: -256, y: 0, res: 1 });
  const canvas = await drawn(map);
  const pin = new Feature(new Point([-240, 0]));
  map.addLayer(new VectorLayer({ source: new VectorSource({ features: [pin] }) }));
  await quiet();
  const hits = (point: Array<number>) =>
    map.getFeaturesAtPixel(map.getPixelFromCoordinate(point), { hitTolerance: 2 });
  expect(hits([-240, 0])).toEqual([pin]);
  // Where the pin's mirror image would be: nothing.
  expect(hits([-272, 0])).toEqual([]);
  // The map's layers are the regional art and the pin layer alone.
  expect(
    map
      .getLayers()
      .getArray()
      .map((layer) => layer.get("kind")),
  ).toEqual(["regional", undefined]);
  const element = canvas.parentElement!;
  expect(element.getAttribute("aria-hidden")).toBe("true");
  expect(getComputedStyle(element).pointerEvents).toBe("none");
  expect(element.querySelectorAll("[role], a, button, [tabindex]")).toHaveLength(0);
});

test("a region without art has no mirrors", async () => {
  const { map } = await mount(
    { width: 400, height: 300 },
    { x: 0, y: 0, res: 8 },
    regionOf(NO_ARTWORK),
  );
  await quiet();
  expect(mirrorOf(map)).toBeNull();
});
