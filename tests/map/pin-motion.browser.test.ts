/// <reference types="@vitest/browser-playwright" />
import type { Coordinate } from "ol/coordinate";
import { easeOut } from "ol/easing";
import type { FeatureLike } from "ol/Feature";
import OlMap from "ol/Map";
import View from "ol/View";
import Point from "ol/geom/Point";
import VectorLayer from "ol/layer/Vector";
import { Projection } from "ol/proj";
import type RenderEvent from "ol/render/Event";
import type Cluster from "ol/source/Cluster";
import { afterEach, expect, test } from "vitest";
import { cdp } from "vitest/browser";
import {
  clusterMembers,
  createFeatureLayer,
  pinGlides,
  setLayerLabels,
  setLayerSplitResolution,
} from "../../src/map/features.ts";
import { createPlaceLabels } from "../../src/map/place-labels.ts";
import { GLIDE_MS } from "../../src/map/pin-motion.ts";
import { ZoomFrozenLayer } from "../../src/map/zoom-frozen-layer.ts";
import { pinArtSet } from "../browser.ts";
import { feature } from "../builders.ts";

const ART = await pinArtSet(["NoticeBoard"]);
const SPLIT = 0.25;

const targets: Array<HTMLElement> = [];
afterEach(async () => {
  for (const target of targets.splice(0)) target.remove();
  await cdp().send("Emulation.setEmulatedMedia", { features: [] });
});

// Two pins 24 m apart: one cluster at 1 m per px, apart at the split zoom.
const mount = async (others: ReadonlyArray<ReturnType<typeof feature>> = []) => {
  const target = document.createElement("div");
  target.style.cssText = "width:400px;height:400px;position:absolute;left:0;top:0";
  document.body.append(target);
  targets.push(target);
  const pins = createFeatureLayer(
    [feature("a", "NoticeBoard", -12, 0), feature("b", "NoticeBoard", 12, 0), ...others],
    { hiddenCategories: [], hiddenExpansions: [] },
    ART,
  );
  setLayerSplitResolution(pins, SPLIT);
  const view = new View({
    projection: new Projection({ code: "atlas:test", units: "m", extent: [-256, -256, 256, 256] }),
    center: [0, 0],
    resolution: 1,
  });
  const map = new OlMap({ target, view, controls: [], layers: [pins] });
  await new Promise((resolve) => map.once("rendercomplete", resolve));
  return { map, view, pins };
};

const positions = (pins: VectorLayer<Cluster>) =>
  pins
    .getSource()!
    .getFeatures()
    .map((cluster: FeatureLike) => {
      const geometry = cluster.getGeometry();
      return {
        members: clusterMembers(cluster),
        at: geometry instanceof Point ? geometry.getCoordinates() : [],
      };
    })
    .toSorted((one, other) => one.members.join().localeCompare(other.members.join()));

// A glide's clock starts with the first frame after the one that made the clusters (docs/ui.md
// section 8).
const glideStart = (map: OlMap) =>
  new Promise<number>((resolve) =>
    map.once("postrender", (event) => resolve(event.frameState!.time)),
  );

const sorted = (glides: ReturnType<typeof pinGlides>) =>
  glides.toSorted((one, other) => one.members.join().localeCompare(other.members.join()));

const hidden = (pins: VectorLayer<Cluster>) =>
  pins
    .getSource()!
    .getFeatures()
    .filter((cluster: FeatureLike) => pins.getStyleFunction()!(cluster, SPLIT) === undefined);

// The strongest alpha in a 25 px square round a map coordinate, read off the drawn frame.
const inkAt = (map: OlMap, event: RenderEvent, at: Coordinate): number => {
  const context = event.context;
  if (!(context instanceof CanvasRenderingContext2D)) return 0;
  const [x = 0, y = 0] = map.getPixelFromCoordinate(at);
  const ratio = context.canvas.width / map.getSize()![0]!;
  const { data } = context.getImageData((x - 12) * ratio, (y - 12) * ratio, 25 * ratio, 25 * ratio);
  return Math.max(...data.filter((_, index) => index % 4 === 3));
};

test("a cluster that splits glides its pins out from where it was to their own spots", async () => {
  const { map, view, pins } = await mount();
  expect(positions(pins)).toEqual([
    { members: ["fixture-land/NoticeBoard/a", "fixture-land/NoticeBoard/b"], at: [0, 0] },
  ]);
  const drawn: Array<{
    readonly glides: ReturnType<typeof pinGlides>;
    readonly ink: Array<number>;
  }> = [];
  pins.on("postrender", (event) => {
    const glides = pinGlides(pins, event.frameState!.time);
    drawn.push({ glides, ink: glides.map(({ at }) => inkAt(map, event, at)) });
  });
  view.setResolution(SPLIT);
  await new Promise((resolve) => map.once("postrender", resolve));
  const start = await glideStart(map);
  const settled = positions(pins);
  expect(settled).toEqual([
    { members: ["fixture-land/NoticeBoard/a"], at: [-12, 0] },
    { members: ["fixture-land/NoticeBoard/b"], at: [12, 0] },
  ]);
  // Halfway through, each pin is between the cluster's spot and its own, and drawn there.
  const middle = sorted(pinGlides(pins, start + GLIDE_MS / 2));
  expect(middle.map(({ members }) => members)).toEqual(settled.map(({ members }) => members));
  const [left, right] = middle.map(({ at }) => at[0] ?? 0);
  expect(left).toBeLessThan(0);
  expect(left).toBeGreaterThan(-12);
  expect(right).toBeGreaterThan(0);
  expect(right).toBeLessThan(12);
  expect(hidden(pins)).toHaveLength(2);
  // At the end each glide stops on the spot the layer draws the pin at without one.
  expect(sorted(pinGlides(pins, start + GLIDE_MS * 4))).toEqual(settled);
  await expect.poll(() => hidden(pins), { timeout: GLIDE_MS * 8 }).toHaveLength(0);
  expect(pinGlides(pins)).toEqual([]);
  const frames = drawn.filter(({ glides }) => glides.length > 0);
  expect(frames.length).toBeGreaterThan(1);
  expect(frames.flatMap(({ ink }) => ink).every((alpha) => alpha > 0)).toBe(true);
  expect(
    frames.some(({ glides }) => glides.some(({ at }) => Math.abs(at[0] ?? 0) % 12 !== 0)),
  ).toBe(true);
});

test("clusters that join glide into the new cluster, which shows once they arrive", async () => {
  const { map, view, pins } = await mount();
  view.setResolution(SPLIT);
  await new Promise((resolve) => map.once("postrender", resolve));
  await expect.poll(() => pinGlides(pins), { timeout: GLIDE_MS * 8 }).toEqual([]);
  view.setResolution(1);
  await new Promise((resolve) => map.once("postrender", resolve));
  const start = await glideStart(map);
  expect(positions(pins)).toEqual([
    { members: ["fixture-land/NoticeBoard/a", "fixture-land/NoticeBoard/b"], at: [0, 0] },
  ]);
  expect(hidden(pins)).toHaveLength(1);
  const glides = sorted(pinGlides(pins, start + GLIDE_MS / 2));
  expect(glides.map(({ members }) => members)).toEqual([
    ["fixture-land/NoticeBoard/a"],
    ["fixture-land/NoticeBoard/b"],
  ]);
  expect(glides[0]!.at[0]).toBeGreaterThan(-12);
  expect(glides[0]!.at[0]).toBeLessThan(0);
  expect(sorted(pinGlides(pins, start + GLIDE_MS * 4)).map(({ at }) => at)).toEqual([
    [0, 0],
    [0, 0],
  ]);
  await expect.poll(() => hidden(pins), { timeout: GLIDE_MS * 8 }).toHaveLength(0);
});

test("an animated zoom starts the glide when it lands, from where the cluster was drawn", async () => {
  const { view, pins } = await mount();
  view.animate({ resolution: SPLIT, duration: GLIDE_MS * 2 });
  await new Promise((resolve) => setTimeout(resolve, GLIDE_MS));
  // The layer keeps its clusters while the view animates (docs/ui.md section 7.2).
  expect(view.getAnimating()).toBe(true);
  expect(positions(pins)).toHaveLength(1);
  expect(pinGlides(pins)).toEqual([]);
  await expect.poll(() => positions(pins), { timeout: GLIDE_MS * 8 }).toHaveLength(2);
  const glides = pinGlides(pins, 0);
  expect(glides.map(({ at }) => at)).toEqual([
    [0, 0],
    [0, 0],
  ]);
  await expect.poll(() => hidden(pins), { timeout: GLIDE_MS * 8 }).toHaveLength(0);
});

test("a recluster during a glide carries the pins on from where they are drawn", async () => {
  const { map, view, pins } = await mount();
  view.setResolution(SPLIT);
  await new Promise((resolve) => map.once("postrender", resolve));
  const start = await glideStart(map);
  await new Promise((resolve) => setTimeout(resolve, GLIDE_MS / 2));
  const drawn = sorted(pinGlides(pins));
  // The indoor levels shown change at `moveend` and recluster the layer the same way.
  setLayerSplitResolution(pins, SPLIT);
  const carried = sorted(pinGlides(pins));
  expect(carried.map(({ members }) => members)).toEqual(drawn.map(({ members }) => members));
  carried.forEach(({ at }, index) => {
    expect(at[0]).toBeCloseTo(drawn[index]!.at[0]!, 0);
    expect(Math.abs(at[0]!)).toBeGreaterThan(0);
    expect(Math.abs(at[0]!)).toBeLessThan(12);
  });
  expect(hidden(pins)).toHaveLength(2);
  expect(Date.now() - start).toBeLessThan(GLIDE_MS);
  await expect.poll(() => hidden(pins), { timeout: GLIDE_MS * 8 }).toHaveLength(0);
  expect(positions(pins).map(({ at }) => at)).toEqual([
    [-12, 0],
    [12, 0],
  ]);
});

test("a slow frame that makes the clusters does not use up the glide", async () => {
  const { view, pins } = await mount();
  // The real data's landing frame takes about half a glide (docs/ui.md section 8).
  pins.once("prerender", () => {
    const until = performance.now() + GLIDE_MS * 0.7;
    while (performance.now() < until);
  });
  const drawn: Array<{ time: number; glides: ReturnType<typeof pinGlides> }> = [];
  const record = (event: RenderEvent) => {
    const time = event.frameState!.time;
    drawn.push({ time, glides: pinGlides(pins, time) });
  };
  pins.on("postrender", record);
  view.setResolution(SPLIT);
  await expect.poll(() => drawn.length).toBeGreaterThan(2);
  pins.un("postrender", record);
  // The frames after the slow one start the glide, not end it: the first begins it, and a later
  // one is as far along as its own time says, however late a loaded machine draws it.
  const [, first, second] = drawn;
  expect(sorted(first!.glides)[0]!.at[0]).toBeCloseTo(0, 1);
  const elapsed = (second!.time - first!.time) / GLIDE_MS;
  expect(sorted(second!.glides)[0]!.at[0]).toBeCloseTo(-12 * easeOut(Math.min(1, elapsed)), 1);
});

test("a glide that ends while the view animates stays drawn until the animation lands", async () => {
  const { map, view, pins } = await mount();
  view.setResolution(SPLIT);
  await new Promise((resolve) => map.once("postrender", resolve));
  expect(hidden(pins)).toHaveLength(2);
  // The pin layer keeps its frame while a zoom animates; this one outlasts the glide and stays
  // within the split's clustering step.
  view.animate({ resolution: SPLIT * 1.002, duration: GLIDE_MS * 6 });
  await new Promise((resolve) => setTimeout(resolve, GLIDE_MS * 2));
  expect(view.getAnimating()).toBe(true);
  const ink = await new Promise<Array<number>>((resolve) =>
    pins.once("postrender", (event) =>
      resolve([inkAt(map, event, [-12, 0]), inkAt(map, event, [12, 0])]),
    ),
  );
  expect(ink.every((alpha) => alpha > 0)).toBe(true);
  await expect.poll(() => view.getAnimating(), { timeout: GLIDE_MS * 12 }).toBe(false);
  await expect.poll(() => hidden(pins), { timeout: GLIDE_MS * 8 }).toHaveLength(0);
  expect(pinGlides(pins)).toEqual([]);
});

test("the pin layer is built at the view's resolution through a pan, at the zoom's start through a zoom", async () => {
  const { map, view, pins } = await mount();
  if (!(pins instanceof ZoomFrozenLayer)) throw new Error("not a zoom-frozen layer");
  const built = async () =>
    new Promise<readonly [number | undefined, number]>((resolve) =>
      pins.once("postrender", (event) =>
        resolve([pins.builtResolution(), event.frameState!.viewState.resolution]),
      ),
    );
  view.animate({ center: [20, 0], duration: GLIDE_MS * 4 });
  await new Promise((resolve) => map.once("postrender", resolve));
  expect(view.getAnimating()).toBe(true);
  const [panBuilt, panAt] = await built();
  expect(panBuilt).toBe(panAt);
  await expect.poll(() => view.getAnimating(), { timeout: GLIDE_MS * 12 }).toBe(false);
  view.animate({ resolution: 0.5, duration: GLIDE_MS * 4 });
  await new Promise((resolve) => map.once("postrender", resolve));
  expect(view.getAnimating()).toBe(true);
  const [zoomBuilt, zoomAt] = await built();
  expect(zoomBuilt).toBe(1);
  expect(zoomAt).toBeLessThan(1);
});

test("a zoom out draws the pins it uncovers before it lands, without reclustering", async () => {
  // 150 m out: past the view and the render buffer at the split, in view at 1 m per px.
  const { map, view, pins } = await mount([feature("c", "NoticeBoard", 150, 0)]);
  view.setResolution(SPLIT);
  await new Promise((resolve) => map.once("postrender", resolve));
  await expect.poll(() => hidden(pins).length === 0 && pinGlides(pins).length === 0).toBe(true);
  const apart = positions(pins);
  expect(apart).toHaveLength(3);
  const seen: Array<{ readonly ink: number; readonly clusters: number }> = [];
  const record = (event: RenderEvent) => {
    const resolution = event.frameState!.viewState.resolution;
    if (view.getAnimating() && resolution > 0.8) {
      seen.push({ ink: inkAt(map, event, [150, 0]), clusters: positions(pins).length });
    }
  };
  pins.on("postrender", record);
  view.animate({ resolution: 1, duration: GLIDE_MS * 8 });
  await expect.poll(() => view.getAnimating(), { timeout: GLIDE_MS * 16 }).toBe(false);
  pins.un("postrender", record);
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.every(({ ink, clusters }) => ink > 0 && clusters === 3)).toBe(true);
});

test("with reduced motion a split is drawn at once, without a glide", async () => {
  await cdp().send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  const { map, view, pins } = await mount();
  view.setResolution(SPLIT);
  await new Promise((resolve) => map.once("postrender", resolve));
  expect(positions(pins)).toHaveLength(2);
  expect(pinGlides(pins)).toEqual([]);
  expect(hidden(pins)).toEqual([]);
});

test("a glide on a dimmed layer is drawn at the layer's opacity", async () => {
  const { map, view, pins } = await mount();
  pins.setOpacity(0.3);
  const ink: Array<number> = [];
  pins.on("postrender", (event) => {
    for (const { at } of pinGlides(pins, event.frameState!.time)) ink.push(inkAt(map, event, at));
  });
  view.setResolution(SPLIT);
  await new Promise((resolve) => map.once("postrender", resolve));
  await expect.poll(() => pinGlides(pins), { timeout: GLIDE_MS * 8 }).toEqual([]);
  expect(ink.length).toBeGreaterThan(0);
  // Both pins leave from one spot, where two 0.3 layers of ink make about 0.51; full ink is 255.
  expect(ink.every((alpha) => alpha > 0 && alpha <= Math.ceil((1 - 0.7 ** 2) * 255) + 1)).toBe(
    true,
  );
  expect(Math.min(...ink)).toBeLessThanOrEqual(Math.ceil(0.3 * 255) + 1);
});

test("a split pin's name stays out while it glides and comes back from the same placement", async () => {
  // A third pin, alone at both zooms, has its name placed while the other two glide.
  const { map, view, pins } = await mount([feature("c", "NoticeBoard", 0, 48)]);
  const source = pins.getSource()!;
  const ids = source.getFeatures().flatMap((cluster) => clusterMembers(cluster));
  setLayerLabels(pins, new Map(ids.map((id, at) => [id, `Fixture Board ${at}`])));
  const names = createPlaceLabels(pins);
  map.addLayer(names.group);
  pins.on("change", () => names.restyle());
  const [under] = names.group.getLayers().getArray();
  if (!(under instanceof VectorLayer)) throw new Error("no name layer");
  const read = source.getFeatures.bind(source);
  const gliders = () =>
    read().filter((cluster) => pins.getStyleFunction()!(cluster, SPLIT) === undefined);
  const named = () =>
    read().filter((cluster) => under.getStyleFunction()!(cluster, SPLIT) !== undefined);
  view.setResolution(SPLIT);
  await new Promise((resolve) => map.once("postrender", resolve));
  expect(gliders()).toHaveLength(2);
  expect(named()).toHaveLength(1);
  // The frame after the first places once more with the panels the first frame read.
  await new Promise((resolve) => map.once("postrender", resolve));
  expect(gliders()).toHaveLength(2);
  // Placing names reads every cluster; restyling from the plan made at this zoom does not.
  let reads = 0;
  source.getFeatures = () => {
    reads += 1;
    return read();
  };
  const revision = under.getRevision();
  await expect.poll(gliders, { timeout: GLIDE_MS * 8 }).toHaveLength(0);
  expect(under.getRevision()).toBeGreaterThan(revision);
  map.renderSync();
  expect(reads).toBe(0);
  expect(named()).toHaveLength(3);
});
