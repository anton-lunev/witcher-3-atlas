/// <reference types="@vitest/browser-playwright" />
import { Schema } from "effect";
import OlFeature from "ol/Feature";
import OlMap from "ol/Map";
import View from "ol/View";
import Polygon from "ol/geom/Polygon";
import VectorLayer from "ol/layer/Vector";
import { Projection } from "ol/proj";
import VectorSource from "ol/source/Vector";
import { Fill, Style } from "ol/style";
import { afterEach, expect, test } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import {
  FeatureId,
  FloorId,
  StringsFile,
  UiSymbol,
  type Feature as AtlasFeature,
} from "../../src/data/schema.ts";
import {
  clusterMembers,
  createFeatureLayer,
  setLayerArt,
  setLayerLabels,
  setLayerSelection,
} from "../../src/map/features.ts";
import { featureLabel } from "../../src/data/names.ts";
import { MOVE_DURATION_MS, moveTo } from "../../src/map/motion.ts";
import type { PinArt } from "../../src/map/pin-symbols.ts";
import {
  CLUSTER_FIT_PADDING,
  FOOTPRINT_OVERLAY,
  HOVER_DELAY_MS,
  attachMapInteractions,
} from "../../src/map/selection.ts";
import { feature, ringSymbol } from "../builders.ts";

const FEATURES = [
  feature("a", "RoadSign", 0, 0),
  feature("b", "Harbor", 30, 0),
  feature("door", "Entrance", -100, -100),
  feature("sign", "RoadSign", 100, 100),
];
const DOOR = "fixture-land/Entrance/door";
const SIGN = "fixture-land/RoadSign/sign";
const CAVE = Schema.decodeSync(FloorId)("cave.t");
// An opaque square glow 720 twips across, 71 CSS px at the map scale (the game's is about 67): it
// reaches over a pin 42 px away, the nearest a pin can be without joining the selected one's cluster
const OVERLAPPING_GLOW = Schema.decodeSync(UiSymbol)({
  name: "pinGlow",
  viewBox: [-360, -360, 720, 720],
  layers: [
    {
      _tag: "Fill",
      d: "M-360 -360L360 -360L360 360L-360 360L-360 -360Z",
      paint: { colour: "#123456" },
    },
  ],
});
const ART: PinArt = {
  symbols: new Map([["RoadSign", ringSymbol("RoadSign")]]),
  images: new Map(),
  glow: OVERLAPPING_GLOW,
};
const olFootprint = (
  id: string,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  minZ: number,
): OlFeature<Polygon> => {
  const ring = [
    [minX, minY],
    [maxX, minY],
    [maxX, maxY],
    [minX, maxY],
    [minX, minY],
  ];
  const footprint = new OlFeature({ geometry: new Polygon([ring]) });
  footprint.setId(id);
  footprint.set("minZ", minZ);
  return footprint;
};
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const mounted: Array<{ readonly outside: HTMLElement; readonly undo: () => void }> = [];
afterEach(async () => {
  for (const { outside, undo } of mounted.splice(0)) {
    // the real cursor rests off the map, so that the next test's map gets no stray pointermove
    await userEvent.hover(outside);
    undo();
  }
  await cdp().send("Emulation.setEmulatedMedia", { features: [] });
});
const mount = async ({
  features = FEATURES,
  art,
}: { features?: ReadonlyArray<AtlasFeature>; art?: PinArt } = {}) => {
  const target = document.createElement("div");
  target.style.cssText = "width:400px;height:400px;position:absolute;left:0;top:0";
  target.tabIndex = 0;
  const outside = document.createElement("button");
  outside.style.cssText = "position:absolute;left:450px;top:10px;width:40px;height:40px";
  document.body.append(target, outside);
  const pins = createFeatureLayer(features, { hiddenCategories: [], hiddenExpansions: [] }, art);
  const footprints = new VectorLayer({
    properties: { overlay: FOOTPRINT_OVERLAY },
    source: new VectorSource({
      features: [
        olFootprint("cave.t", -200, 50, -150, 100, -5),
        olFootprint("house.2", -60, -160, -20, -120, 23),
        olFootprint("house.1", -60, -160, -20, -120, 20),
      ],
    }),
    style: new Style({ fill: new Fill({ color: "rgba(0,0,0,0.01)" }) }),
  });
  const view = new View({
    projection: new Projection({ code: "atlas:test", units: "m", extent: [-256, -256, 256, 256] }),
    center: [0, 0],
    resolution: 1,
    minResolution: 0.0625,
    maxResolution: 4,
  });
  const map = new OlMap({ target, view, controls: [], layers: [footprints, pins] });
  const settled = (): Promise<void> =>
    new Promise<void>((resolve) => map.once("rendercomplete", () => resolve()));
  await settled();
  const log: Array<string> = [];
  // when each pointermove reached the viewport and each preview came, in performance.now() time
  const moves: Array<number> = [];
  const previews: Array<number> = [];
  map.getViewport()!.addEventListener("pointermove", (event) => moves.push(event.timeStamp));
  const detach = attachMapInteractions(map, {
    floorOf: (id) => (id === DOOR ? CAVE : undefined),
    onSelect: (id) => log.push(`select:${id ?? "none"}`),
    onOpen: (floor, feature) => log.push(`open:${floor}:${feature ?? "none"}`),
    onPreview: (preview) => {
      previews.push(performance.now());
      log.push(
        preview === undefined
          ? "preview:none"
          : `preview:${preview.floor}:${preview.pinned ? "pinned" : "hover"}`,
      );
    },
    onEnter: () => log.push("enter"),
  });
  mounted.push({
    outside,
    undo: () => {
      detach();
      map.setTarget(undefined);
      target.remove();
      outside.remove();
    },
  });
  /** The click or hover position, inside the map element, of a world position. */
  const at = (x: number, y: number) => {
    const [px, py] = map.getPixelFromCoordinate([x, y]);
    return { position: { x: Math.round(px!), y: Math.round(py!) } };
  };
  const tap = (x: number, y: number): void => {
    const { position } = at(x, y);
    const init = {
      bubbles: true,
      cancelable: true,
      clientX: position.x,
      clientY: position.y,
      pointerId: 7,
      pointerType: "touch",
      isPrimary: true,
      button: 0,
    };
    map.getViewport()!.dispatchEvent(new PointerEvent("pointerdown", init));
    document.dispatchEvent(new PointerEvent("pointerup", init));
  };
  const groups = (): Array<string> =>
    pins
      .getSource()!
      .getFeatures()
      .map((cluster) =>
        clusterMembers(cluster)
          .map((id) => id.split("/").at(-1))
          .join(""),
      )
      .sort();
  /** The drawn pixels, on every canvas of the map, in a box of CSS px relative to a world position. */
  const inkNear = (
    x: number,
    y: number,
    left: number,
    top: number,
    right: number,
    bottom: number,
  ) => {
    const [px, py] = map.getPixelFromCoordinate([x, y]);
    let ink = 0;
    for (const canvas of target.querySelectorAll("canvas")) {
      const ratio = canvas.width / 400;
      const sx = Math.round((px! + left) * ratio);
      const sy = Math.round((py! + top) * ratio);
      const width = Math.round((right - left) * ratio);
      const height = Math.round((bottom - top) * ratio);
      const { data } = canvas.getContext("2d")!.getImageData(sx, sy, width, height);
      for (let index = 3; index < data.length; index += 4) if (data[index]! > 0) ink++;
    }
    return ink;
  };
  return {
    target,
    outside,
    view,
    log,
    moves,
    previews,
    at,
    tap,
    groups,
    detach,
    pins,
    settled,
    inkNear,
  };
};

test("a click on a pin selects it, and on an entrance with a floor opens the floor with the entrance", async () => {
  const { target, log, at } = await mount();
  await userEvent.click(target, at(100, 100));
  await expect.poll(() => log).toEqual([`select:${SIGN}`]);
  await wait(300);
  await userEvent.click(target, at(-100, -100));
  await expect.poll(() => log).toEqual([`select:${SIGN}`, `open:cave.t:${DOOR}`]);
});

test("a touch tap on an entrance selects it without opening anything", async () => {
  const { log, tap } = await mount();
  tap(-100, -100);
  await expect.poll(() => log).toEqual([`select:${DOOR}`]);
  await wait(300);
  expect(log).toEqual([`select:${DOOR}`]);
});

test("a click on a cluster zooms, animated, until its members separate, and selects nothing", async () => {
  const { target, view, log, at, groups } = await mount();
  expect(groups()).toEqual(["ab", "door", "sign"]);
  const steps: Array<number | undefined> = [];
  view.on("change:resolution", () => steps.push(view.getResolution()));
  await userEvent.click(target, at(15, 0));
  // the 30 m between the two pins must fill 400 - 2 x 80 pixels
  await expect.poll(() => view.getResolution()).toBe(30 / (400 - 2 * CLUSTER_FIT_PADDING));
  expect(view.getCenter()).toEqual([15, 0]);
  expect(steps.length).toBeGreaterThan(1);
  await expect.poll(() => groups()).toContain("a");
  expect(log).toEqual([]);
});

test("with reduced motion the zoom and a move are not animated", async () => {
  await cdp().send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  const { target, view, at } = await mount();
  const steps: Array<number | undefined> = [];
  view.on("change:resolution", () => steps.push(view.getResolution()));
  await userEvent.click(target, at(15, 0));
  await expect.poll(() => view.getResolution()).toBe(0.125);
  expect(steps).toEqual([0.125]);
  moveTo(view, [50, 50]);
  expect([view.getCenter(), view.getAnimating()]).toEqual([[50, 50], false]);
});

test("without reduced motion a move is animated and ends at the target", async () => {
  const { view } = await mount();
  moveTo(view, [50, 50]);
  expect(view.getAnimating()).toBe(true);
  await expect.poll(() => view.getCenter()).toEqual([50, 50]);
  expect(MOVE_DURATION_MS).toBe(250);
});

test("hovering a footprint shows its preview after the delay and not before", async () => {
  const { target, log, moves, previews, at } = await mount();
  await userEvent.hover(target, at(-175, 75));
  await expect.poll(() => log).toEqual(["preview:cave.t:hover"]);
  // measured, not slept on: the preview came no sooner than the delay after the last move
  expect(previews[0]! - moves.at(-1)!).toBeGreaterThanOrEqual(HOVER_DELAY_MS);
  await userEvent.hover(target, at(-175, 150));
  await expect.poll(() => log).toEqual(["preview:cave.t:hover", "preview:none"]);
});

test("the preview does not open when the pointer leaves the map within the delay", async () => {
  const { target, outside, log, at } = await mount();
  await userEvent.hover(target, at(-175, 75));
  await userEvent.hover(outside);
  await wait(HOVER_DELAY_MS + 150);
  expect(log).toEqual([]);
});

test("the preview does not open when the map moves within the delay, and a move hides a shown one", async () => {
  const { target, view, log, at } = await mount();
  await userEvent.hover(target, at(-175, 75));
  view.setCenter([5, 5]);
  await wait(HOVER_DELAY_MS + 150);
  expect(log).toEqual([]);
  await userEvent.hover(target, at(-40, -140));
  await expect.poll(() => log).toEqual(["preview:house.1:hover"]);
  view.setCenter([0, 0]);
  await expect.poll(() => log).toEqual(["preview:house.1:hover", "preview:none"]);
});

test("hovering an entrance previews its floor, and a pin without a floor previews nothing", async () => {
  const { target, log, at } = await mount();
  await userEvent.hover(target, at(-100, -100));
  await expect.poll(() => log).toEqual(["preview:cave.t:hover"]);
  await userEvent.hover(target, at(100, 100));
  await wait(HOVER_DELAY_MS + 150);
  expect(log).toEqual(["preview:cave.t:hover", "preview:none"]);
});

test("where footprints overlap the lowest floor is taken, and a click opens it", async () => {
  const { target, log, at } = await mount();
  await userEvent.click(target, at(-40, -140));
  await expect.poll(() => log).toContain("open:house.1:none");
  expect(log.filter((line) => line.startsWith("open:") || line.startsWith("select:"))).toEqual([
    "open:house.1:none",
  ]);
});

test("a touch tap on a footprint pins a preview, and Escape closes it", async () => {
  const { log, tap } = await mount();
  tap(-175, 75);
  await expect.poll(() => log).toEqual(["preview:cave.t:pinned"]);
  await userEvent.keyboard("{Escape}");
  expect(log).toEqual(["preview:cave.t:pinned", "preview:none"]);
});

test("a click on the empty map clears the selection", async () => {
  const { target, log, at } = await mount();
  await userEvent.click(target, at(150, -150));
  await expect.poll(() => log).toEqual(["select:none"]);
});

test("Enter on the focused map is reported, and nothing is reported after detaching", async () => {
  const { target, log, at, detach } = await mount();
  const prevented: Array<boolean> = [];
  target.addEventListener("keydown", (event) => prevented.push(event.defaultPrevented));
  target.focus();
  await userEvent.keyboard("{Enter}");
  expect(log).toEqual(["enter"]);
  expect(prevented).toEqual([true]);
  detach();
  await userEvent.keyboard("{Enter}");
  await userEvent.click(target, at(100, 100));
  await wait(400);
  expect(log).toEqual(["enter"]);
  expect(prevented).toEqual([true, false]);
});

test("a click on a pin beside the selected one selects that pin, not the selected pin's glow", async () => {
  // 42 px apart at 1 m per pixel: two pins, not a cluster
  const { target, log, at, pins, settled } = await mount({
    features: [feature("chosen", "RoadSign", 0, 0), feature("next", "RoadSign", 42, 0)],
    art: ART,
  });
  setLayerSelection(pins, Schema.decodeSync(FeatureId)("fixture-land/RoadSign/chosen"));
  await settled();
  // the glow, drawn above the other pin, reaches 35.7 px right of the selected pin, over the
  // other pin's ring, which spans 32 to 38 px; the click lands on both
  await userEvent.click(target, at(34, 0));
  await expect.poll(() => log).toEqual(["select:fixture-land/RoadSign/next"]);
  await wait(300);
  // the resting ring's sprite reaches 18 px, so a click 25 px away, in the glow, is on empty map
  await userEvent.click(target, at(-25, 0));
  await expect.poll(() => log).toEqual(["select:fixture-land/RoadSign/next", "select:none"]);
});

/** A selected pin 10 px right of the cave's footprint, whose glow reaches over it. */
const mountGlowOverCave = async () => {
  const mounting = await mount({ features: [feature("chosen", "RoadSign", -140, 75)], art: ART });
  setLayerSelection(mounting.pins, Schema.decodeSync(FeatureId)("fixture-land/RoadSign/chosen"));
  await mounting.settled();
  return mounting;
};

test("a click on a footprint inside the selected pin's glow opens the floor", async () => {
  const { target, log, at } = await mountGlowOverCave();
  await userEvent.click(target, at(-165, 75));
  await expect.poll(() => log).toEqual(["open:cave.t:none"]);
});

test("hovering a footprint inside the selected pin's glow previews it", async () => {
  const { target, log, at } = await mountGlowOverCave();
  await userEvent.hover(target, at(-165, 75));
  await expect.poll(() => log).toEqual(["preview:cave.t:hover"]);
});

test("a labelled pin is drawn with its label under it, and a click on the pin still selects it", async () => {
  const named = feature("named", "RoadSign", 100, 100, { nameStringId: "1053361" });
  const strings = Schema.decodeSync(StringsFile)({
    locale: "en",
    strings: { "1053361": "Novigrad" },
  });
  const { target, log, at, pins, settled, inkNear } = await mount({ features: [named] });
  // the label sits below the ring, which reaches 10 px from the centre
  const labelInk = () => inkNear(100, 100, -40, 14, 40, 40);
  setLayerArt(pins, ART);
  await settled();
  expect(labelInk()).toBe(0);
  setLayerLabels(pins, new Map([[named.id, featureLabel(named, strings, undefined)]]));
  await settled();
  expect(labelInk()).toBeGreaterThan(0);
  // on the ring's ink, 7 px right of its centre, not in its hollow middle
  await userEvent.click(target, at(107, 100));
  await expect.poll(() => log).toEqual([`select:${named.id}`]);
});

test("a click on pins at one position selects the first of them instead of zooming", async () => {
  const { target, view, log, at, groups } = await mount({
    features: [feature("one", "RoadSign", 100, 100), feature("two", "Harbor", 100, 100)],
  });
  expect(groups()).toEqual(["onetwo"]);
  await userEvent.click(target, at(100, 100));
  await expect.poll(() => log).toEqual(["select:fixture-land/RoadSign/one"]);
  expect([view.getResolution(), view.getAnimating()]).toEqual([1, false]);
});

test("hovering does not replace a pinned preview", async () => {
  const { target, log, at, tap } = await mount();
  tap(-175, 75);
  await expect.poll(() => log).toEqual(["preview:cave.t:pinned"]);
  await userEvent.hover(target, at(-40, -140));
  await wait(HOVER_DELAY_MS + 150);
  expect(log).toEqual(["preview:cave.t:pinned"]);
});

test("the pointer leaving the map does not hide a pinned preview", async () => {
  const { target, outside, log, at, tap } = await mount();
  tap(-175, 75);
  await expect.poll(() => log).toEqual(["preview:cave.t:pinned"]);
  await userEvent.hover(target, at(150, -150));
  await userEvent.hover(outside);
  await wait(100);
  expect(log).toEqual(["preview:cave.t:pinned"]);
});

test("Enter on a control inside the map is not reported and not prevented", async () => {
  const { target, log } = await mount();
  const control = document.createElement("button");
  target.append(control);
  const prevented: Array<boolean> = [];
  target.addEventListener("keydown", (event) => prevented.push(event.defaultPrevented));
  control.focus();
  await userEvent.keyboard("{Enter}");
  expect(log).toEqual([]);
  expect(prevented).toEqual([false]);
});

test("a press cancels a pending preview, and its release opens the floor", async () => {
  const { target, log, at } = await mount();
  const { position } = at(-175, 75);
  await userEvent.hover(target, { position });
  const init = {
    bubbles: true,
    cancelable: true,
    clientX: position.x,
    clientY: position.y,
    pointerId: 1,
    pointerType: "mouse",
    isPrimary: true,
    button: 0,
  };
  target
    .querySelector(".ol-viewport")!
    .dispatchEvent(new PointerEvent("pointerdown", { ...init, buttons: 1 }));
  await wait(HOVER_DELAY_MS + 150);
  expect(log).toEqual([]);
  document.dispatchEvent(new PointerEvent("pointerup", { ...init, buttons: 0 }));
  await expect.poll(() => log).toEqual(["open:cave.t:none"]);
});
