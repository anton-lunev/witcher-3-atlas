import { Schema } from "effect";
import Feature from "ol/Feature";
import Point from "ol/geom/Point";
import VectorLayer from "ol/layer/Vector";
import type OlMap from "ol/Map";
import VectorSource from "ol/source/Vector";
import { Suspense } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-react";
import type { LoadedRegion } from "../../src/data/atlas-data.ts";
import { RegionManifest } from "../../src/data/schema.ts";
import { AtlasMap } from "../../src/map/AtlasMap.tsx";
import type { Camera } from "../../src/map/camera.ts";
import { LEVELS, layerOf, manifestOf, NO_ARTWORK, settled, recordImages } from "../browser.ts";
import "../../src/i18n/i18n.ts";

// Every cell listed, so the art the mirrors copy has no empty quarter.
const FULL = regionOf([
  { ...layerOf("regional"), levels: LEVELS.map((level) => ({ ...level, absent: [] })) },
]);

function regionOf(
  layers: ReadonlyArray<unknown>,
  bounds?: Parameters<typeof manifestOf>[2],
): LoadedRegion {
  return {
    baseUrl: "/data/regions/fixture-land/",
    manifest: Schema.decodeUnknownSync(RegionManifest)(manifestOf("fixture-land", layers, bounds)),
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
  const requested = recordImages(image);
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
  return { map: map!, screen, requested };
};

const mirrorOf = (map: OlMap) =>
  map.getViewport()!.querySelector<HTMLCanvasElement>(".atlas-map-mirror canvas");

// The mirror and tile canvases have different numbers of samples per CSS pixel.
const drawnAt = (canvas: HTMLCanvasElement, [x, y]: ReadonlyArray<number>) => {
  const scale = canvas.width / canvas.getBoundingClientRect().width;
  const data = canvas
    .getContext("2d")!
    .getImageData(Math.floor(x! * scale), Math.floor(y! * scale), 1, 1).data;
  return data[3]! > 0;
};

const drawn = async (map: OlMap): Promise<HTMLCanvasElement> => {
  await expect.poll(() => mirrorOf(map)).not.toBeNull();
  return mirrorOf(map)!;
};

afterEach(() => vi.restoreAllMocks());

test("the mirrors draw the tiles the map fetched, without fetching them again", async () => {
  const bytes = await (await fetch(QUARTERS)).blob();
  const fetched = vi
    .spyOn(window, "fetch")
    .mockImplementation(
      async () => new Response(bytes, { headers: { "content-type": "image/png" } }),
    );
  // 4 m per pixel: the map draws the finest level, the one the mirrors copy.
  const { map, requested } = await mount({ width: 1600, height: 1000 }, { x: 0, y: 0, res: 4 });
  const canvas = await drawn(map);
  const tiles = fetched.mock.calls.map(([url]) => (typeof url === "string" ? url : ""));
  expect(tiles.toSorted()).toEqual(
    ["0/0", "0/1", "1/0", "1/1"].map(
      (cell) => `/data/regions/fixture-land/tiles/regional-0000000000000000/1/${cell}.webp`,
    ),
  );
  expect(requested).toEqual([]);
  const [west = 0, north = 0] = map.getPixelFromCoordinate([-256, 256]);
  expect(drawnAt(canvas, [west - 4, north + 4])).toBe(true);
});

test("a contained region shows mirrors on every side and leaves the region itself clear", async () => {
  // 512 m on a 1600 × 1000 map: covering would enlarge the finest art past its pixels, so it
  // contains, and at 8 m per px it is 64 px across in the middle.
  const { map } = await mount({ width: 1600, height: 1000 }, { x: 0, y: 0, res: 8 });
  const canvas = await drawn(map);
  const [west = 0, north = 0] = map.getPixelFromCoordinate([-256, 256]);
  const [east = 0, south = 0] = map.getPixelFromCoordinate([256, -256]);
  const middleX = (west + east) / 2;
  const middleY = (north + south) / 2;
  expect(drawnAt(canvas, [middleX, middleY])).toBe(false);
  for (const point of [
    [west - 3, middleY],
    [east + 3, middleY],
    [middleX, north - 3],
    [middleX, south + 3],
  ])
    expect(drawnAt(canvas, point)).toBe(true);
});

test("a pan to the extent's edge fills the uncovered half with the mirror", async () => {
  // At 1 m per px a 400 × 300 map lies inside the region; the centre on the west edge uncovers
  // the left half.
  const { map } = await mount({ width: 400, height: 300 }, { x: -256, y: 0, res: 1 });
  const canvas = await drawn(map);
  const [west = 0] = map.getPixelFromCoordinate([-256, 0]);
  expect(drawnAt(canvas, [west / 2, 150])).toBe(true);
  expect(drawnAt(canvas, [west * 1.5, 150])).toBe(false);
});

test("unmounting the map frees the mirror's canvas", async () => {
  const { map, screen } = await mount({ width: 400, height: 300 }, { x: -256, y: 0, res: 1 });
  const canvas = await drawn(map);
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
  await settled();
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
  expect(element.querySelectorAll("[role], a, button, [tabindex]")).toHaveLength(0);
});

test("a region without art has no mirrors", async () => {
  const { map } = await mount(
    { width: 400, height: 300 },
    { x: 0, y: 0, res: 8 },
    regionOf(NO_ARTWORK),
  );
  const layerCount = new Promise<number | undefined>((resolve) =>
    map.once("rendercomplete", (event) => resolve(event.frameState?.layerStatesArray.length)),
  );
  map.renderSync();
  // The mirror is unmanaged, so it would appear in the frame even before its canvas was ready.
  expect(await layerCount).toBe(0);
  expect(mirrorOf(map)).toBeNull();
});
