/// <reference types="@vitest/browser-playwright" />
import type { Coordinate } from "ol/coordinate";
import type { FeatureLike } from "ol/Feature";
import OlMap from "ol/Map";
import View from "ol/View";
import Point from "ol/geom/Point";
import type VectorLayer from "ol/layer/Vector";
import { Projection } from "ol/proj";
import type RenderEvent from "ol/render/Event";
import type Cluster from "ol/source/Cluster";
import { afterEach, expect, test } from "vitest";
import { cdp } from "vitest/browser";
import {
  clusterMembers,
  createFeatureLayer,
  pinGlides,
  setLayerSplitResolution,
} from "../../src/map/features.ts";
import { GLIDE_MS } from "../../src/map/pin-motion.ts";
import { pinArtSet } from "../browser.ts";
import { feature } from "../builders.ts";

const ART = await pinArtSet(["NoticeBoard"]);
const SPLIT = 0.25;

const targets: Array<HTMLElement> = [];
afterEach(async () => {
  for (const target of targets.splice(0)) target.remove();
  await cdp().send("Emulation.setEmulatedMedia", { features: [] });
});

// Two pins 30 m apart: one cluster at 1 m per px, apart at the split zoom.
const mount = async () => {
  const target = document.createElement("div");
  target.style.cssText = "width:400px;height:400px;position:absolute;left:0;top:0";
  document.body.append(target);
  targets.push(target);
  const pins = createFeatureLayer(
    [feature("a", "NoticeBoard", -15, 0), feature("b", "NoticeBoard", 15, 0)],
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
  const start = Date.now();
  view.setResolution(SPLIT);
  await new Promise((resolve) => map.once("postrender", resolve));
  const settled = positions(pins);
  expect(settled).toEqual([
    { members: ["fixture-land/NoticeBoard/a"], at: [-15, 0] },
    { members: ["fixture-land/NoticeBoard/b"], at: [15, 0] },
  ]);
  // Halfway through, each pin is between the cluster's spot and its own, and drawn there.
  const middle = sorted(pinGlides(pins, start + GLIDE_MS / 2));
  expect(middle.map(({ members }) => members)).toEqual(settled.map(({ members }) => members));
  const [left, right] = middle.map(({ at }) => at[0] ?? 0);
  expect(left).toBeLessThan(0);
  expect(left).toBeGreaterThan(-15);
  expect(right).toBeGreaterThan(0);
  expect(right).toBeLessThan(15);
  expect(hidden(pins)).toHaveLength(2);
  // At the end each glide stops on the spot the layer draws the pin at without one.
  expect(sorted(pinGlides(pins, start + GLIDE_MS * 4))).toEqual(settled);
  await expect.poll(() => hidden(pins), { timeout: GLIDE_MS * 8 }).toHaveLength(0);
  expect(pinGlides(pins)).toEqual([]);
  const frames = drawn.filter(({ glides }) => glides.length > 0);
  expect(frames.length).toBeGreaterThan(1);
  expect(frames.flatMap(({ ink }) => ink).every((alpha) => alpha > 0)).toBe(true);
  expect(
    frames.some(({ glides }) => glides.some(({ at }) => Math.abs(at[0] ?? 0) % 15 !== 0)),
  ).toBe(true);
});

test("clusters that join glide into the new cluster, which shows once they arrive", async () => {
  const { map, view, pins } = await mount();
  view.setResolution(SPLIT);
  await new Promise((resolve) => map.once("postrender", resolve));
  await expect.poll(() => pinGlides(pins), { timeout: GLIDE_MS * 8 }).toEqual([]);
  const start = Date.now();
  view.setResolution(1);
  await new Promise((resolve) => map.once("postrender", resolve));
  expect(positions(pins)).toEqual([
    { members: ["fixture-land/NoticeBoard/a", "fixture-land/NoticeBoard/b"], at: [0, 0] },
  ]);
  expect(hidden(pins)).toHaveLength(1);
  const glides = sorted(pinGlides(pins, start + GLIDE_MS / 2));
  expect(glides.map(({ members }) => members)).toEqual([
    ["fixture-land/NoticeBoard/a"],
    ["fixture-land/NoticeBoard/b"],
  ]);
  expect(glides[0]!.at[0]).toBeGreaterThan(-15);
  expect(glides[0]!.at[0]).toBeLessThan(0);
  expect(sorted(pinGlides(pins, start + GLIDE_MS * 4)).map(({ at }) => at)).toEqual([
    [0, 0],
    [0, 0],
  ]);
  await expect.poll(() => hidden(pins), { timeout: GLIDE_MS * 8 }).toHaveLength(0);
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
