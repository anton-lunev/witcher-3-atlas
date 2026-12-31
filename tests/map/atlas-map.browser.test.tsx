import DataTile from "ol/DataTile";
import TileLayer from "ol/layer/Tile";
import { unByKey } from "ol/Observable";
import OlMap from "ol/Map";
import ImageTile from "ol/source/ImageTile";
import TileState from "ol/TileState";
import Icon from "ol/style/Icon";
import { shared as iconCache } from "ol/style/IconImageCache";
import { getUid } from "ol/util";
import { Suspense } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { cdp, page } from "vitest/browser";
import { render } from "vitest-browser-react";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { AtlasMap, type AtlasMapProps } from "../../src/map/AtlasMap.tsx";
import { readCamera, type Camera } from "../../src/map/camera.ts";
import { createFeatureLayer } from "../../src/map/features.ts";
import { warmNextTiles } from "../../src/map/first-frame.ts";
import { firstTile } from "../../src/map/first-tile.ts";
import { createBaseLayers, createOverviewLayer } from "../../src/map/layers.ts";
import { useMap } from "../../src/map/MapContext.ts";
import { addMirrors } from "../../src/map/mirror.ts";
import { layerExtent, projectionFor, viewExtent } from "../../src/map/region.ts";
import { holdTileBytes, tileBytes } from "../../src/map/tile-bytes.ts";
import { GL_DRAWS_PINS } from "../../src/map/zoom-frozen-layer.ts";
import { layerOf, LEVELS, recordImages, renderComplete, settled } from "../browser.ts";
import { BOTH, FINER, FINER_LAYERS, NONE, POINT, regionOf } from "./atlas-map-fixture.ts";
import "../../src/i18n/i18n.ts";

/** Centres the view on `center` and waits until the map reports the move. */
const moveTo = (map: OlMap, center: Array<number>): Promise<void> => {
  const moved = new Promise<void>((resolve) => map.once("moveend", () => resolve()));
  map.getView().setCenter(center);
  return moved;
};
const visibleKinds = (map: OlMap): Array<unknown> =>
  map
    .getLayers()
    .getArray()
    .filter((layer) => layer.getVisible())
    .map((layer) => layer.get("kind"));
function Child() {
  return <output>{`layers ${useMap().getLayers().getLength()}`}</output>;
}
const frame = (props: AtlasMapProps) => (
  <Suspense fallback={null}>
    {/* The map fills its box; the region page gives it one (docs/ui.md section 9). */}
    <div style={{ width: "512px", height: "70vh" }}>
      <AtlasMap {...props}>
        <Child />
      </AtlasMap>
    </div>
  </Suspense>
);
const mount = async (props: Partial<AtlasMapProps> = {}) => {
  let map: OlMap | undefined;
  const moves: Array<Camera> = [];
  const base: AtlasMapProps = {
    region: BOTH,
    camera: undefined,
    onCameraChange: (camera) => moves.push(camera),
    onMapReady: (ready) => (map = ready),
    ...props,
  };
  const screen = await render(frame(base));
  await expect.poll(() => map).toBeDefined();
  // With no tiles, OpenLayers reports the initial camera one frame after rendercomplete.
  if (map!.getLayers().getLength() === 0) await expect.poll(() => moves.length).toBeGreaterThan(0);
  else await renderComplete(map!);
  return { map: map!, moves, screen, base };
};

afterEach(async () => {
  vi.restoreAllMocks();
  await cdp().send("Emulation.setEmulatedMedia", { features: [] });
});

test("closing each region releases its viewport, document listeners and cached sprites", async () => {
  recordImages();
  const added = vi.spyOn(document, "addEventListener");
  const removed = vi.spyOn(document, "removeEventListener");
  for (let i = 0; i < 5; i++) {
    const { map, screen } = await mount();
    const viewport = map.getViewport();
    const canvas = viewport?.querySelector("canvas");
    expect(canvas?.width).toBeGreaterThan(0);
    const sprite = document.createElement("canvas");
    const icon = new Icon({ img: sprite });
    expect(iconCache.get(getUid(sprite), null)?.getImage(1)).toBe(icon.getImage(1));
    await screen.unmount();
    expect(viewport?.isConnected).toBe(false);
    expect(canvas?.width).toBe(0);
    expect(iconCache.get(getUid(sprite), null)).toBeNull();
    for (const [type, listener, capture] of added.mock.calls) {
      if (type === "keydown" || type === "keyup")
        expect(removed).toHaveBeenCalledWith(type, listener, capture);
    }
  }
});

test("closing one region keeps a second map's sprites and viewport live", async () => {
  recordImages();
  const first = await mount();
  const second = await mount();
  const sprite = document.createElement("canvas");
  const icon = new Icon({ img: sprite });
  await first.screen.unmount();
  expect(iconCache.get(getUid(sprite), null)?.getImage(1)).toBe(icon.getImage(1));
  expect(second.map.getViewport()?.querySelector("canvas")?.width).toBeGreaterThan(0);
  await second.screen.unmount();
  expect(iconCache.get(getUid(sprite), null)).toBeNull();
});

test("without a camera the map fits the bounds, and children get the map", async () => {
  recordImages();
  const { map, moves } = await mount();
  await expect.element(page.getByRole("application", { name: en.map.label })).toBeVisible();
  // the fixture's minimap is no finer than its regional art, so only the regional art is drawn
  await expect.element(page.getByText("layers 1")).toBeVisible();
  expect(map.getView().getCenter()).toEqual([0, 0]);
  // 512 m in a 512 px wide element is 1 m per pixel, the finest resolution of 4 enlarged four times
  expect(map.getView().getResolution()).toBe(1);
  expect(map.getView().getProjection().getCode()).toBe("atlas:fixture-land");
  expect(visibleKinds(map)).toEqual(["regional"]);
  expect(moves.at(-1)).toEqual({ x: 0, y: 0, res: 1 });
});

test("the coarsest view requests its tile once", async () => {
  const requested = recordImages();
  await mount({ camera: { x: 0, y: 0, res: 8 } });
  expect(requested.filter((url) => url === firstTile(BOTH))).toHaveLength(1);
});

test("moving to a denser display redraws finer tiles without moving the camera", async () => {
  const ratio = vi.spyOn(window, "devicePixelRatio", "get");
  const media = window.matchMedia.bind(window);
  const display = media("(resolution: 1dppx)");
  vi.spyOn(window, "matchMedia").mockImplementation((query) =>
    query.startsWith("(resolution:") ? display : media(query),
  );
  const move = (value: number) => {
    ratio.mockReturnValue(value);
    display.dispatchEvent(new Event("change"));
  };
  recordImages(RED);
  const camera = { x: 0, y: 0, res: 7 };
  const { map } = await mount({ camera });
  const layer = map.getLayers().item(0);
  const source: unknown = layer instanceof TileLayer ? layer.getSource() : undefined;
  if (!(source instanceof ImageTile)) throw new Error("Expected a tile source");
  const grid = source.getTileGrid()!;
  expect(grid.getZForResolution(camera.res)).toBe(0);
  expect(alphaAt(map, [128, 128])).toBe(255);
  move(1.5);
  await expect.poll(() => map.getPixelRatio()).toBe(1.5);
  expect(grid.getZForResolution(camera.res)).toBe(1);
  await expect.poll(() => alphaAt(map, [128, 128])).toBe(0);
  await expect.poll(() => alphaAt(map, [-128, 128])).toBe(255);
  expect(readCamera(map.getView())).toEqual(camera);
  move(1);
  await expect.poll(() => map.getPixelRatio()).toBe(1);
  expect(grid.getZForResolution(camera.res)).toBe(0);
});

test("only tiles the manifest lists are requested", async () => {
  const requested = recordImages();
  await mount({ camera: { x: 0, y: 0, res: 4 } });
  expect([...new Set(requested)].sort()).toEqual([
    "/data/regions/fixture-land/tiles/regional-0000000000000000/1/0/0.webp",
    "/data/regions/fixture-land/tiles/regional-0000000000000000/1/0/1.webp",
    "/data/regions/fixture-land/tiles/regional-0000000000000000/1/1/1.webp",
  ]);
});

// An opaque red pixel: a drawn tile can be told from an empty cell.
const RED = (() => {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#ff0000";
  context.fillRect(0, 0, 1, 1);
  return canvas.toDataURL();
})();
/** The alpha of the drawn map at a world point. */
const alphaAt = (map: OlMap, point: Array<number>): number => {
  const canvas = map.getViewport()!.querySelector<HTMLCanvasElement>(".ol-layer canvas")!;
  const [x, y] = map.getPixelFromCoordinate(point);
  const data = canvas
    .getContext("2d")!
    .getImageData(Math.round(x! * devicePixelRatio), Math.round(y! * devicePixelRatio), 1, 1).data;
  return data[3]!;
};

const tileSource = () => createBaseLayers(BOTH, projectionFor(BOTH.manifest))[0]!.getSource()!;
const loadTile = (source: ImageTile) => {
  const tile = source.getTile(0, 0, 0, 1, source.getProjection()!);
  if (!(tile instanceof DataTile)) throw new Error("Expected a data tile");
  tile.load();
  return tile;
};

test("the map draws a bitmap from tile bytes and releases it on unmount", async () => {
  const bytes = await (await fetch(RED)).blob();
  vi.spyOn(window, "fetch").mockImplementation(async () => new Response(bytes));
  const decode = vi.spyOn(window, "createImageBitmap");
  const { map, screen } = await mount({ camera: { x: 0, y: 0, res: 8 } });
  expect(decode).toHaveBeenCalledWith(expect.any(Blob));
  const bitmap = await decode.mock.results[0]!.value;
  expect(bitmap.width).toBe(1);
  expect(alphaAt(map, [0, 0])).toBe(255);
  await screen.unmount();
  expect(bitmap.width).toBe(0);
});

test("a direct 3D visit can enable the 2D pin renderer and releases it on unmount", async () => {
  const { map, base, screen } = await mount({ scene: true, region: NONE });
  map.addLayer(createFeatureLayer([], { hiddenCategories: [], hiddenExpansions: [] }, undefined));
  expect(map.get(GL_DRAWS_PINS)).toBeUndefined();
  await screen.rerender(frame({ ...base, scene: false }));
  await expect.poll(() => map.get(GL_DRAWS_PINS)).toBe(true);
  await screen.unmount();
  expect(map.get(GL_DRAWS_PINS)).toBe(false);
});

test("3D skips the mirror's tile requests and keeps it out of the render loop", () => {
  const fetches = vi.spyOn(window, "fetch").mockImplementation(async () => new Response());
  const map = new OlMap({ target: document.createElement("div"), controls: [], interactions: [] });
  map.setSize([512, 512]);
  map.getView().setCenter([0, 0]);
  map.getView().setResolution(8);
  const group = map.getLayerGroup();
  group.setVisible(false);
  const remove = addMirrors(map, BOTH);
  const layersInFrame = () => {
    let count: number | undefined;
    map.once("postrender", ({ frameState }) => {
      count = frameState?.layerStatesArray.length;
    });
    map.renderSync();
    return count;
  };
  try {
    expect(layersInFrame()).toBe(0);
    map.dispatchEvent("rendercomplete");
    expect(fetches).not.toHaveBeenCalled();
    group.setVisible(true);
    expect(layersInFrame()).toBe(1);
    map.dispatchEvent("rendercomplete");
    expect(fetches).toHaveBeenCalled();
    group.setVisible(false);
    expect(layersInFrame()).toBe(0);
    group.setVisible(true);
    expect(layersInFrame()).toBe(1);
  } finally {
    remove();
    map.dispose();
  }
});

test("idle prefetch skips an adjacent tile the mirror is already fetching", () => {
  const requested = recordImages(RED);
  const fetches = vi.spyOn(window, "fetch").mockImplementation(async () => new Response());
  const idle = vi.spyOn(window, "requestIdleCallback").mockReturnValue(1);
  vi.spyOn(window, "cancelIdleCallback").mockImplementation(() => {});
  const map = new OlMap({ controls: [], interactions: [] });
  map.getView().setCenter([-128, 128]);
  map.getView().setResolution(8);
  const stop = warmNextTiles(map, BOTH);
  const remove = addMirrors(map, BOTH);
  vi.stubGlobal("navigator", { onLine: true });
  try {
    map.dispatchEvent("rendercomplete");
    const url = "/data/regions/fixture-land/tiles/regional-0000000000000000/1/0/0.webp";
    expect(fetches).toHaveBeenCalledWith(url, expect.anything());
    idle.mock.calls[0]![0]({ didTimeout: false, timeRemaining: () => 10 });
    expect(requested).not.toContain(url);
  } finally {
    vi.unstubAllGlobals();
    stop();
    remove();
    map.dispose();
  }
});

test.each(["succeeds", "throws"])(
  "the mirror shares level zero with the inset and releases its own bitmap when drawing %s",
  async (outcome) => {
    const region = regionOf([
      { ...layerOf("regional"), tileSize: 512, resolutions: [1], levels: [LEVELS[0]] },
    ]);
    const bytes = await (await fetch(RED)).blob();
    const fetches = vi.spyOn(window, "fetch").mockImplementation(async () => new Response(bytes));
    const map = new OlMap({ controls: [], interactions: [] });
    const remove = addMirrors(map, region);
    const inset = createOverviewLayer(region, projectionFor(region.manifest))!;
    const tile = loadTile(inset.getSource()!);
    try {
      await expect.poll(() => tile.getState()).toBe(TileState.LOADED);
      const bitmap = tile.getData();
      if (!(bitmap instanceof ImageBitmap)) throw new Error("Expected an inset bitmap");
      const draw = vi.spyOn(CanvasRenderingContext2D.prototype, "drawImage");
      if (outcome === "throws")
        draw.mockImplementationOnce(() => {
          throw new Error("Failed to draw");
        });
      map.dispatchEvent("rendercomplete");
      await expect.poll(() => draw.mock.calls.length).toBeGreaterThan(0);
      const mirror = draw.mock.calls[0]![0];
      if (!(mirror instanceof ImageBitmap)) throw new Error("Expected a mirror bitmap");
      expect(mirror).not.toBe(bitmap);
      expect(mirror.width).toBe(0);
      expect(bitmap.width).toBe(1);
      expect(fetches).toHaveBeenCalledTimes(1);
      await tileBytes(firstTile(region)!, new AbortController().signal);
      expect(fetches).toHaveBeenCalledTimes(2);
    } finally {
      tile.dispose();
      remove();
      map.dispose();
    }
  },
);

test("eviction before a held tile resumes skips the decode and image fallback", async () => {
  const bytes = await (await fetch(RED)).blob();
  const requested = recordImages(RED);
  vi.spyOn(window, "fetch").mockResolvedValue(new Response(bytes));
  const decode = vi.spyOn(window, "createImageBitmap");
  const url = firstTile(BOTH)!;
  const release = holdTileBytes([url]);
  try {
    await tileBytes(url, new AbortController().signal);
    const tile = loadTile(tileSource());
    tile.dispose();
    await expect.poll(() => tile.getState()).toBe(TileState.ERROR);
    expect(decode).not.toHaveBeenCalled();
    expect(requested).toEqual([]);
  } finally {
    release();
  }
});

test("evicting a tile during decode closes only its bitmap, even if its URL is reused", async () => {
  const bytes = await (await fetch(RED)).blob();
  const late = await createImageBitmap(bytes);
  let finish!: (bitmap: ImageBitmap) => void;
  const pending = new Promise<ImageBitmap>((resolve) => {
    finish = resolve;
  });
  vi.spyOn(window, "fetch").mockImplementation(async () => new Response(bytes));
  const decode = vi.spyOn(window, "createImageBitmap").mockReturnValueOnce(pending);
  const source = tileSource();
  const first = loadTile(source);
  await expect.poll(() => decode.mock.calls.length).toBe(1);
  first.dispose();
  const next = loadTile(source);
  await expect.poll(() => next.getState()).toBe(TileState.LOADED);
  finish(late);
  await settled();
  expect(late.width).toBe(0);
  expect(first.getData()).toBeNull();
  const current = next.getData();
  if (!(current instanceof ImageBitmap)) throw new Error("Expected a bitmap");
  expect(current.width).toBe(1);
  next.dispose();
  expect(current.width).toBe(0);
});

test("an aborted tile fetch never retries as an image", async () => {
  const requested = recordImages(RED);
  const request = vi.spyOn(window, "fetch").mockImplementation(
    (_url, options) =>
      new Promise<Response>((_resolve, reject) => {
        options?.signal?.addEventListener("abort", () =>
          reject(new DOMException("Aborted", "AbortError")),
        );
      }),
  );
  const tile = loadTile(tileSource());
  tile.dispose();
  expect(request.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  await settled();
  expect(requested).toEqual([]);
});

test.each(["missing", "unclosable", "rejected"])(
  "a %s bitmap decoder falls back to an image",
  async (mode) => {
    const requested = recordImages(RED);
    const request = vi.spyOn(window, "fetch").mockResolvedValue(new Response("invalid image"));
    if (mode === "missing") vi.stubGlobal("createImageBitmap", undefined);
    if (mode === "unclosable") vi.stubGlobal("ImageBitmap", class {});
    try {
      const tile = loadTile(tileSource());
      await expect.poll(() => tile.getState()).toBe(TileState.LOADED);
      expect(request).toHaveBeenCalledTimes(mode === "rejected" ? 1 : 0);
      expect(requested).toEqual([firstTile(BOTH)]);
      expect(tile.getData()).toBeInstanceOf(HTMLImageElement);
      tile.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  },
);

test("a cell the manifest does not list stays empty in every frame: no request, no load error, no coarser artwork in it", async () => {
  const requested = recordImages(RED);
  // At 8 m per pixel the one coarse tile is loaded: it is at hand to fill a cell that failed to load.
  const { map } = await mount({ camera: { x: 0, y: 0, res: 8 } });
  const errors: Array<unknown> = [];
  for (const layer of map.getLayers().getArray()) {
    const source: unknown = layer instanceof TileLayer ? layer.getSource() : undefined;
    if (source instanceof ImageTile) source.on("tileloaderror", (event) => errors.push(event));
  }
  expect(alphaAt(map, [128, 128])).toBe(255);
  // the absent cell 1/1/0 in each frame from the zoom to the settled view
  const frames: Array<number> = [];
  const sample = map.on("postrender", () => frames.push(alphaAt(map, [128, 128])));
  map.getView().setResolution(4);
  await renderComplete(map);
  unByKey(sample);
  expect(frames.length).toBeGreaterThan(0);
  expect(frames.filter((alpha) => alpha !== 0)).toEqual([]);
  expect(requested).not.toContain(
    "/data/regions/fixture-land/tiles/regional-0000000000000000/1/1/0.webp",
  );
  expect(errors).toEqual([]);
  // listed cell 1/0/0, then absent cell 1/1/0
  expect(alphaAt(map, [-128, 128])).toBe(255);
  expect(alphaAt(map, [128, 128])).toBe(0);
  // a tile marked loaded by hand must not keep the map asking for frames
  let later = 0;
  const count = map.on("postrender", () => later++);
  await settled();
  unByKey(count);
  expect(later).toBe(0);
});

test("the minimap draws over the regional art from where its pixels are finer, with no switch", async () => {
  const requested = recordImages();
  const { map } = await mount({ region: FINER, camera: { x: -100, y: 100, res: 4 } });
  expect(visibleKinds(map)).toEqual(["regional", "outdoor"]);
  expect(
    map
      .getLayers()
      .getArray()
      .map((layer) => layer.getMaxResolution()),
  ).toEqual([Infinity, 4]);
  expect(requested.some((url) => url.includes("/tiles/outdoor-"))).toBe(false);
  map.getView().setResolution(2);
  await renderComplete(map);
  expect(requested.filter((url) => url.includes("/tiles/outdoor-"))).toContain(
    "/data/regions/fixture-land/tiles/outdoor-0000000000000000/2/0/0.webp",
  );
});

test("a region without artwork opens at its bounds with usable zoom limits", async () => {
  recordImages();
  const { map } = await mount({ region: NONE });
  expect(map.getView().getCenter()).toEqual([0, 0]);
  await expect.element(page.getByText("layers 0")).toBeVisible();
  expect(map.getView().getMaxResolution()).toBe(1);
  expect(map.getView().getMinResolution()).toBe(0.015625);
});

test("a region whose bounds have no area and that has no layer opens on a finite view whose centre may move within the grown extent", async () => {
  const requested = recordImages();
  const { map, moves } = await mount({ region: POINT });
  await expect.element(page.getByText("layers 0")).toBeVisible();
  const view = map.getView();
  // the bounds grow to 512 m around their centre, which fit the 512 px wide element at 1 m per pixel
  expect(view.getCenter()).toEqual([100, 50]);
  expect(view.getResolution()).toBe(1);
  expect(view.getMaxResolution()).toBe(1);
  expect(view.getMinResolution()).toBe(0.015625);
  expect(moves.at(-1)).toEqual({ x: 100, y: 50, res: 1 });
  expect(view.getProjection().getExtent()).toEqual([-156, -206, 356, 306]);
  expect(view.calculateExtent().every(Number.isFinite)).toBe(true);
  // the centre may move within the grown extent and no further
  view.setCenter([1000, 1000]);
  expect(view.getCenter()).toEqual([356, 306]);
  expect(requested).toEqual([]);
});

test("the base layers take the layer extent and the view the view's extent", async () => {
  recordImages();
  // 400 × 200 m: both sides shorter than 512 m, so the two extents differ
  const region = regionOf(FINER_LAYERS, { minX: -200, minY: -100, maxX: 200, maxY: 100 });
  const { map } = await mount({ region });
  const layers = map.getLayers().getArray();
  expect(layers).toHaveLength(2);
  for (const layer of layers) expect(layer.getExtent()).toEqual(layerExtent(region.manifest));
  expect(map.getView().getProjection().getExtent()).toEqual(viewExtent(region.manifest));
});

test("the echo of the map's own write does not pull back a newer move, and a camera from elsewhere still applies", async () => {
  recordImages();
  const { map, moves, screen, base } = await mount({ camera: { x: 0, y: 0, res: 4 } });
  const view = map.getView();
  await moveTo(map, [50, 20]);
  expect(moves.at(-1)).toEqual({ x: 50, y: 20, res: 4 });
  // a new gesture moves the view before the page's update for the first move arrives
  view.setCenter([-60, 10]);
  const viewport = map.getViewport()!;
  await screen.rerender(
    frame({
      ...base,
      camera: { x: 0, y: 0, res: 4 },
      onCameraChange: vi.fn(),
      onMapReady: vi.fn(),
    }),
  );
  expect(viewport.isConnected).toBe(true);
  expect(view.getCenter()).toEqual([-60, 10]);
  await screen.rerender(frame({ ...base, camera: { x: 50, y: 20, res: 4 } }));
  expect(view.getCenter()).toEqual([-60, 10]);
  // a link or a typed URL still moves the map
  await screen.rerender(frame({ ...base, camera: { x: 10, y: -10, res: 4 } }));
  expect(view.getCenter()).toEqual([10, -10]);
});

test("a move away and back before the page commits is not pulled back when both echoes arrive", async () => {
  recordImages();
  const { map, moves, screen, base } = await mount({ camera: { x: 0, y: 0, res: 4 } });
  const view = map.getView();
  // A to B and back to exactly A, while the page still holds A
  await moveTo(map, [50, 20]);
  await moveTo(map, [0, 0]);
  expect(moves.slice(-2)).toEqual([
    { x: 50, y: 20, res: 4 },
    { x: 0, y: 0, res: 4 },
  ]);
  // a new gesture moves the view before the page's updates arrive
  view.setCenter([-60, 10]);
  await screen.rerender(frame({ ...base, camera: { x: 50, y: 20, res: 4 } }));
  await screen.rerender(frame({ ...base, camera: { x: 0, y: 0, res: 4 } }));
  expect(view.getCenter()).toEqual([-60, 10]);
});

// 8192 × 4096 m: in the 512 px wide element, covering needs about 6.5 m per pixel, coarser than the
// 4 m of the finest artwork, so the region covers the map (docs/ui.md section 9.5).
const WIDE = regionOf([layerOf("regional"), layerOf("outdoor")], {
  minX: -4096,
  minY: -2048,
  maxX: 4096,
  maxY: 2048,
});
const inside = (inner: Array<number>, outer: Array<number>): boolean =>
  inner[0]! >= outer[0]! - 1e-6 &&
  inner[1]! >= outer[1]! - 1e-6 &&
  inner[2]! <= outer[2]! + 1e-6 &&
  inner[3]! <= outer[3]! + 1e-6;

test("without a camera a large region covers the map, centred, and cannot zoom out past it", async () => {
  recordImages();
  const { map, moves } = await mount({ region: WIDE });
  const view = map.getView();
  const [, height] = map.getSize()!;
  const cover = 4096 / height!;
  expect(view.getCenter()).toEqual([0, 0]);
  expect(view.getResolution()).toBeCloseTo(cover, 9);
  // the visible area spans the region's full height and lies inside it: no empty band
  const extent = viewExtent(WIDE.manifest);
  const visible = view.calculateExtent();
  expect(inside(visible, extent)).toBe(true);
  expect(visible[3]! - visible[1]!).toBeCloseTo(4096, 6);
  expect(moves.at(-1)?.x).toBe(0);
  // zooming out stops at cover; a pan may bring the region's edge to the middle, so a place under a
  // panel can always be dragged into view
  view.setResolution(8);
  expect(view.getResolution()).toBeCloseTo(cover, 9);
  view.setCenter([5000, -3000]);
  expect(view.getCenter()).toEqual([4096, -2048]);
});

test("the cover limit follows the map's size", async () => {
  recordImages();
  const { map } = await mount({ region: WIDE });
  const view = map.getView();
  const element = map.getTargetElement()!;
  const [width, tall] = map.getSize()!;
  // half as tall: cover is set by the height, so the limit doubles
  element.style.height = `${Math.round(element.clientHeight / 2)}px`;
  map.updateSize();
  const [, height] = map.getSize()!;
  expect(height).toBe(Math.round(tall! / 2));
  const cover = Math.min(8192 / width!, 4096 / height!);
  view.setResolution(8);
  expect(view.getResolution()).toBeCloseTo(Math.min(cover, 8), 9);
  // and back
  element.style.height = "";
  map.updateSize();
  view.setResolution(8);
  expect(view.getResolution()).toBeCloseTo(4096 / map.getSize()![1]!, 9);
});

test("a camera in the URL wins over the cover, within the cover's limit", async () => {
  recordImages();
  const { map } = await mount({ region: WIDE, camera: { x: 1000, y: 500, res: 4 } });
  const view = map.getView();
  expect([view.getCenter(), view.getResolution()]).toEqual([[1000, 500], 4]);
  const zoomedOut = await mount({ region: WIDE, camera: { x: 1000, y: 500, res: 8 } });
  const [, height] = zoomedOut.map.getSize()!;
  expect(zoomedOut.map.getView().getResolution()).toBeCloseTo(4096 / height!, 9);
});

test("one wheel notch from the default view zooms in by a sixth of a doubling at least", async () => {
  recordImages();
  await page.viewport(1280, 1000);
  try {
    // 2940 m in the 700 px map: cover is 4.2 m per pixel, just above the 4 of the coarser artwork
    const region = regionOf([layerOf("regional"), layerOf("outdoor")], {
      minX: -4096,
      minY: -1470,
      maxX: 4096,
      maxY: 1470,
    });
    const { map } = await mount({ region });
    const view = map.getView();
    const [, height] = map.getSize()!;
    const cover = 2940 / height!;
    expect(view.getResolution()).toBeCloseTo(cover, 9);
    const viewport = map.getViewport()!;
    const box = viewport.getBoundingClientRect();
    // Chrome's notch is 100 px; OpenLayers zooms one level per 300 px, and a level is at least √2
    viewport.dispatchEvent(
      new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        clientX: box.left + box.width / 2,
        clientY: box.top + box.height / 2,
        deltaY: -100,
      }),
    );
    await expect.poll(() => view.getResolution()!).toBeLessThan(cover / Math.SQRT2 ** (1 / 3));
  } finally {
    await page.viewport(414, 896);
  }
});

test("a region too small to cover without enlarging its finest artwork past its pixels shows whole", async () => {
  recordImages();
  // 512 m in 512 px needs 1 m per pixel; the finest artwork is 4, so the view contains the region
  const { map } = await mount();
  const view = map.getView();
  view.setResolution(8);
  expect(view.getResolution()).toBe(8);
});

// OpenLayers' default map interactions zoom with the wheel only while a target with a tabindex has focus.
test("the wheel over the map zooms while another control has focus", async () => {
  recordImages();
  const { map } = await mount({ camera: { x: 0, y: 0, res: 8 } });
  const outside = document.createElement("button");
  document.body.append(outside);
  try {
    outside.focus();
    expect(document.activeElement).toBe(outside);
    const viewport = map.getViewport()!;
    const box = viewport.getBoundingClientRect();
    const wheel = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      clientX: box.left + box.width / 2,
      clientY: box.top + box.height / 2,
      deltaY: -300,
    });
    viewport.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    await expect.poll(() => map.getView().getResolution()).toBeLessThan(8);
  } finally {
    outside.remove();
  }
});

test("wheel zoom stacks rapid notches and reports a single move for each burst", async () => {
  recordImages();
  const { map, moves } = await mount({ camera: { x: 0, y: 0, res: 8 } });
  const view = map.getView();
  const viewport = map.getViewport()!;
  const box = viewport.getBoundingClientRect();
  const wheel = (deltaY: number) =>
    viewport.dispatchEvent(
      new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        clientX: box.left + box.width / 2,
        clientY: box.top + box.height / 2,
        deltaY,
      }),
    );
  wheel(-150);
  // Two more rapid notches stack onto the in-flight target instead of dropping the first notch.
  wheel(-150);
  wheel(-150);
  await expect.poll(() => view.getAnimating()).toBe(false);
  // 450 px of wheel delta is 1.5 zoom levels (each level is a factor of 2 here: 8 / 2^1.5 ≈ 2.83).
  expect(view.getResolution()!).toBeLessThan(3.5);
  // OpenLayers reports the move on the frame after the animation ends.
  await expect.poll(() => moves.at(-1)).toEqual(readCamera(view));

  await cdp().send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  const before = view.getResolution()!;
  const reported = moves.length;
  wheel(150);
  expect(view.getResolution()!).toBeGreaterThan(before);
  // A burst of instant steps is one gesture: the camera is reported once, after the last notch.
  wheel(150);
  wheel(150);
  expect(view.getInteracting()).toBe(true);
  await expect.poll(() => view.getInteracting()).toBe(false);
  await expect.poll(() => moves.length).toBe(reported + 1);
  await settled();
  expect(moves).toHaveLength(reported + 1);
});
