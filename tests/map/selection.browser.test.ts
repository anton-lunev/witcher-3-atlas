/// <reference types="@vitest/browser-playwright" />
import { Schema } from "effect";
import OlFeature from "ol/Feature";
import OlMap from "ol/Map";
import View from "ol/View";
import Point from "ol/geom/Point";
import Polygon from "ol/geom/Polygon";
import type BaseLayer from "ol/layer/Base";
import VectorLayer from "ol/layer/Vector";
import type { Pixel } from "ol/pixel";
import { getUid } from "ol/util";
import { Projection } from "ol/proj";
import VectorSource from "ol/source/Vector";
import type { FeatureLike } from "ol/Feature";
import type Cluster from "ol/source/Cluster";
import { Fill, Style } from "ol/style";
import { HOVER_GLOW_OPACITY } from "../../src/map/symbols.ts";
import "../../src/map/atlas-map.css";
import { afterEach, expect, test, vi } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import {
  FeatureId,
  FloorId,
  StringsFile,
  type Feature as AtlasFeature,
} from "../../src/data/schema.ts";
import {
  PIN_OVERLAY,
  clusterMembers,
  createFeatureLayer,
  placeLabelStyle,
  placeOf,
  setLayerGrouping,
  setLayerHover,
  setLayerLabels,
  setLayerSelection,
  setLayerSplitResolution,
  withinRestingSprite,
} from "../../src/map/features.ts";
import { featureLabel } from "../../src/data/names.ts";
import { MOVE_DURATION_MS, moveTo } from "../../src/map/motion.ts";
import type { PinArtSet } from "../../src/map/pin-art.ts";
import { createPlaceLabels } from "../../src/map/place-labels.ts";
import {
  CLUSTER_FIT_PADDING,
  FOOTPRINT_OVERLAY,
  HIT_TOLERANCE,
  HOVER_DELAY_MS,
  attachMapInteractions,
  pinAt,
  type ClusterTarget,
} from "../../src/map/selection.ts";
import { pinArtSet, wait } from "../browser.ts";
import { feature } from "../builders.ts";

const FEATURES = [
  feature("a", "NoticeBoard", 0, 0),
  feature("b", "PlayerStash", 30, 0),
  feature("door", "Entrance", -100, -100),
  feature("sign", "NoticeBoard", 100, 100),
];
const DOOR = "fixture-land/Entrance/door";
const SIGN = "fixture-land/NoticeBoard/sign";
const CAVE = Schema.decodeSync(FloorId)("cave.t");
// An opaque square glow 720 twips across, 71 CSS px at the map scale (the game's is about 67): it
// reaches over a pin 42 px away, the nearest a pin can be without joining the selected one's cluster
const ART: PinArtSet = await pinArtSet(["NoticeBoard"], [360, 360]);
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

/** The opacity of each image a pin's style draws, bottom first. */
const opacities = (pins: VectorLayer<Cluster>, cluster: FeatureLike): Array<number | undefined> =>
  [pins.getStyleFunction()!(cluster, 1)]
    .flat()
    .filter((style) => style instanceof Style)
    .map((style) => style.getImage()?.getOpacity());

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
  separateLabels = false,
}: { features?: ReadonlyArray<AtlasFeature>; art?: PinArtSet; separateLabels?: boolean } = {}) => {
  const target = document.createElement("div");
  target.style.cssText = "width:400px;height:400px;position:absolute;left:0;top:0";
  target.tabIndex = 0;
  const outside = document.createElement("button");
  outside.style.cssText = "position:absolute;left:450px;top:10px;width:40px;height:40px";
  document.body.append(target, outside);
  const pins = createFeatureLayer(
    features,
    { hiddenCategories: [], hiddenExpansions: [] },
    art,
    false,
    separateLabels,
  );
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
  // the cluster card's requests, apart from the log: "hover:ab", "hover:none", "pin:ab", "pin:none"
  const cards: Array<string> = [];
  // the pin name tooltip's requests: "tip:sign", "tip:none"
  const tips: Array<string> = [];
  const tags = (cluster: ClusterTarget | undefined): string =>
    cluster === undefined
      ? "none"
      : cluster.members.map((member) => member.id.split("/").at(-1)).join("");
  // when each pointermove reached the viewport and each preview came, in performance.now() time
  const moves: Array<number> = [];
  const previews: Array<number> = [];
  map.getViewport()!.addEventListener("pointermove", (event) => moves.push(event.timeStamp));
  const detach = attachMapInteractions(
    map,
    {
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
    },
    {
      onClusterHover: (cluster) => cards.push(`hover:${tags(cluster)}`),
      onClusterPin: (cluster) => cards.push(`pin:${tags(cluster)}`),
      onPinHover: (pin) => tips.push(`tip:${tags(pin)}`),
    },
  );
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
  return {
    target,
    outside,
    view,
    log,
    cards,
    tips,
    moves,
    previews,
    at,
    tap,
    groups,
    detach,
    pins,
    settled,
    map,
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
  const before = moves.length;
  await userEvent.hover(target, at(-175, 75));
  await expect.poll(() => log).toEqual(["preview:cave.t:hover"]);
  // measured, not slept on: the timer starts at the first move onto the floor, and the preview
  // came no sooner than the delay after it
  expect(moves.length).toBeGreaterThan(before);
  expect(previews[0]! - moves[before]!).toBeGreaterThanOrEqual(HOVER_DELAY_MS);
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

test("Escape closes a dialog before clearing a pinned preview", async () => {
  const { log, tap } = await mount();
  tap(-175, 75);
  await expect.poll(() => log).toEqual(["preview:cave.t:pinned"]);
  const dialog = document.createElement("dialog");
  document.body.append(dialog);
  try {
    dialog.showModal();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => dialog.open).toBe(false);
    expect(log).toEqual(["preview:cave.t:pinned"]);
    await userEvent.keyboard("{Escape}");
    expect(log).toEqual(["preview:cave.t:pinned", "preview:none"]);
  } finally {
    dialog.remove();
  }
});

test("a click on the empty map clears the selection", async () => {
  const { target, log, at } = await mount();
  await userEvent.click(target, at(150, -150));
  await expect.poll(() => log).toEqual(["select:none"]);
});

test("detaching dismisses the preview and stops reporting map events", async () => {
  const { target, log, at, detach, tap } = await mount();
  const prevented: Array<boolean> = [];
  target.addEventListener("keydown", (event) => prevented.push(event.defaultPrevented));
  target.focus();
  await userEvent.keyboard("{Enter}");
  expect(log).toEqual(["enter"]);
  expect(prevented).toEqual([true]);
  tap(-175, 75);
  await expect.poll(() => log).toEqual(["enter", "preview:cave.t:pinned"]);
  detach();
  expect(log).toEqual(["enter", "preview:cave.t:pinned", "preview:none"]);
  await userEvent.keyboard("{Enter}");
  await userEvent.click(target, at(100, 100));
  await wait(400);
  expect(log).toEqual(["enter", "preview:cave.t:pinned", "preview:none"]);
  expect(prevented).toEqual([true, false]);
});

test("a click on a pin beside the selected one selects that pin, not the selected pin's glow", async () => {
  // 42 px apart at 1 m per pixel: two pins, not a cluster
  const { target, log, at, pins, settled } = await mount({
    features: [feature("chosen", "NoticeBoard", 0, 0), feature("next", "NoticeBoard", 42, 0)],
    art: ART,
  });
  setLayerSelection(pins, Schema.decodeSync(FeatureId)("fixture-land/NoticeBoard/chosen"));
  await settled();
  // the glow, drawn above the other pin, reaches 35.7 px right of the selected pin, over the
  // other pin's ring, which spans 32 to 38 px; the click lands on both
  await userEvent.click(target, at(34, 0));
  await expect.poll(() => log).toEqual(["select:fixture-land/NoticeBoard/next"]);
  await wait(300);
  // the resting ring's sprite reaches 18 px, so a click 25 px away, in the glow, is on empty map
  await userEvent.click(target, at(-25, 0));
  await expect.poll(() => log).toEqual(["select:fixture-land/NoticeBoard/next", "select:none"]);
});

/** A selected pin 10 px right of the cave's footprint, whose glow reaches over it. */
const mountGlowOverCave = async () => {
  const mounting = await mount({
    features: [feature("chosen", "NoticeBoard", -140, 75)],
    art: ART,
  });
  setLayerSelection(mounting.pins, Schema.decodeSync(FeatureId)("fixture-land/NoticeBoard/chosen"));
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

test("a click on a labelled pin still selects it", async () => {
  const named = feature("named", "NoticeBoard", 100, 100, { nameStringId: "1053361" });
  const strings = Schema.decodeSync(StringsFile)({
    locale: "en",
    strings: { "1053361": "Novigrad" },
  });
  const { target, log, at, pins, settled } = await mount({ features: [named], art: ART });
  setLayerLabels(pins, new Map([[named.id, featureLabel(named, strings, undefined)]]));
  await settled();
  // on the ring's ink, 7 px right of its centre, not in its hollow middle
  await userEvent.click(target, at(107, 100));
  await expect.poll(() => log).toEqual([`select:${named.id}`]);
});

test("clicking a place name selects its pin without hitting the pin sprite", async () => {
  const named = feature("named", "NoticeBoard", 100, 100);
  const { map, target, log, at, pins, settled } = await mount({
    features: [named],
    separateLabels: true,
  });
  setLayerLabels(pins, new Map([[named.id, "Fixture Crossing"]]));
  const names = createPlaceLabels(
    pins.getSource()!,
    (pin) => placeOf(pins, pin),
    (pin, text) => placeLabelStyle(pins, pin, text),
  );
  map.addLayer(names);
  await settled();
  const positions = Array.from({ length: 30 }, (_, offset) => at(100, 78 - offset).position);
  const position = positions.find(({ x, y }) =>
    map.hasFeatureAtPixel([x, y], {
      layerFilter: (layer) => layer === names,
    }),
  );
  if (position === undefined) throw new Error("No place-name pixels were drawn");
  await userEvent.click(target, { position });
  await expect.poll(() => log).toEqual([`select:${named.id}`]);
});

test("a click on pins at one position pins their card instead of zooming or selecting", async () => {
  const { target, view, log, cards, at, groups } = await mount({
    features: [feature("one", "NoticeBoard", 100, 100), feature("two", "PlayerStash", 100, 100)],
  });
  expect(groups()).toEqual(["onetwo"]);
  await userEvent.click(target, at(100, 100));
  await expect.poll(() => cards).toContain("pin:onetwo");
  expect([view.getResolution(), view.getAnimating()]).toEqual([1, false]);
  expect(log).toEqual([]);
  // a click elsewhere, a move and Escape each close it
  await wait(300);
  await userEvent.click(target, at(150, -150));
  await expect.poll(() => cards.at(-1)).toBe("pin:none");
});

test("at the split zoom a click on two pins 5 cm apart opens their card", async () => {
  const near = [feature("one", "NoticeBoard", 50, 50), feature("two", "PlayerStash", 50.05, 50)];
  const { target, cards, log, at, pins, settled } = await mount({ features: near });
  setLayerSplitResolution(pins, 1);
  await settled();
  cards.length = 0;
  await userEvent.click(target, at(50, 50));
  await expect.poll(() => cards).toContain("pin:onetwo");
  expect(log).toEqual([]);
});

test("a pinned card closes when the map moves and on Escape", async () => {
  const { view, cards, tap } = await mount({
    features: [feature("one", "NoticeBoard", 100, 100), feature("two", "PlayerStash", 100, 100)],
  });
  cards.length = 0;
  tap(100, 100);
  await expect.poll(() => cards).toEqual(["pin:onetwo"]);
  view.setCenter([5, 5]);
  await expect.poll(() => cards).toEqual(["pin:onetwo", "pin:none"]);
  tap(105, 105);
  await expect.poll(() => cards.at(-1)).toBe("pin:onetwo");
  await userEvent.keyboard("{Escape}");
  expect(cards.at(-1)).toBe("pin:none");
});

test("the pointer over a cluster asks for its card at once and leaving it takes the card back", async () => {
  const { target, outside, cards, log, at } = await mount();
  cards.length = 0;
  await userEvent.hover(target, at(15, 0));
  await expect.poll(() => cards).toEqual(["hover:ab"]);
  await userEvent.hover(target, at(100, 100));
  await expect.poll(() => cards).toEqual(["hover:ab", "hover:none"]);
  await userEvent.hover(target, at(15, 0));
  await userEvent.hover(outside);
  await expect.poll(() => cards).toEqual(["hover:ab", "hover:none", "hover:ab", "hover:none"]);
  expect(log).toEqual([]);
});

test("the pointer over a pin or a cluster shows the pointer cursor and the hover glow", async () => {
  const { target, at, pins } = await mount({ art: ART });
  target.classList.add("atlas-map");
  await userEvent.hover(target, at(100, 100));
  await expect.poll(() => target.hasAttribute("data-over-pin")).toBe(true);
  expect(getComputedStyle(target.querySelector("canvas")!).cursor).toBe("pointer");
  const hovered = pins
    .getSource()!
    .getFeatures()
    .find((cluster) => clusterMembers(cluster).some((id) => id === SIGN))!;
  // the glow at half strength under the pin
  expect(opacities(pins, hovered)).toEqual([HOVER_GLOW_OPACITY, 1]);
  await userEvent.hover(target, at(150, -150));
  await expect.poll(() => target.hasAttribute("data-over-pin")).toBe(false);
  expect(opacities(pins, hovered)).toEqual([1]);
});

test("the pointer over a single pin asks for its name at once, and not over a cluster", async () => {
  const { target, outside, tips, cards, at } = await mount();
  await userEvent.hover(target, at(100, 100));
  await expect.poll(() => tips).toEqual(["tip:sign"]);
  await userEvent.hover(target, at(15, 0));
  await expect.poll(() => cards).toContain("hover:ab");
  expect(tips).toEqual(["tip:sign", "tip:none"]);
  await userEvent.hover(target, at(100, 100));
  await userEvent.hover(outside);
  await expect.poll(() => tips).toEqual(["tip:sign", "tip:none", "tip:sign", "tip:none"]);
});

test("a map that starts moving takes the pin's name back", async () => {
  const { target, tips, at, view } = await mount();
  await userEvent.hover(target, at(100, 100));
  await expect.poll(() => tips).toEqual(["tip:sign"]);
  view.setCenter([10, 0]);
  await expect.poll(() => tips).toEqual(["tip:sign", "tip:none"]);
});

test("pins are drawn in the area a drag reveals before the drag ends", async () => {
  // 800 px past the right edge at 1 m per pixel, beyond any buffer drawn ahead of the view
  const far = feature("far", "NoticeBoard", 1000, 0);
  const { target, map, pins } = await mount({ features: [...FEATURES, far] });
  target.focus();
  const frame = () => new Promise<void>((resolve) => map.once("postrender", () => resolve()));
  const box = target.getBoundingClientRect();
  const pointer = (type: string, x: number, buttons: number) =>
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: box.left + x,
      clientY: box.top + 200,
      pointerId: 3,
      pointerType: "mouse",
      isPrimary: true,
      button: 0,
      buttons,
    });
  const farPin = () =>
    map.getFeaturesAtPixel(map.getPixelFromCoordinate([1000, 0]), {
      layerFilter: (layer) => layer === pins,
      hitTolerance: 4,
    });
  map.getViewport()!.dispatchEvent(pointer("pointerdown", 390, 1));
  // ten steps of 100 px to the left, the button held throughout; the first only starts the drag
  for (let step = 1; step <= 10; step += 1) {
    document.dispatchEvent(pointer("pointermove", 390 - step * 100, 1));
    await frame();
  }
  expect(map.getView().getCenter()![0]).toBeCloseTo(900, -1);
  expect(farPin().length).toBeGreaterThan(0);
  document.dispatchEvent(pointer("pointerup", -610, 0));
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

test("a press cancels a pending preview, a move while pressed starts none, and the release opens the floor", async () => {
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
  const viewport = target.querySelector(".ol-viewport")!;
  viewport.dispatchEvent(new PointerEvent("pointerdown", { ...init, buttons: 1 }));
  // a move within the drag tolerance, with the button down: not a drag, yet no hover
  viewport.dispatchEvent(new PointerEvent("pointermove", { ...init, buttons: 1 }));
  await wait(HOVER_DELAY_MS + 150);
  expect(log).toEqual([]);
  document.dispatchEvent(new PointerEvent("pointerup", { ...init, buttons: 0 }));
  await expect.poll(() => log).toEqual(["open:cave.t:none"]);
});

// The hit test as it was before the spatial index: OpenLayers' pixel hit detection of every pin
// within the render buffer, then the resting sprite and the nearest anchor.
const pixelHitAt = (map: OlMap, pixel: Pixel) => {
  let nearest: { readonly pin: FeatureLike; readonly layer: BaseLayer } | undefined;
  let nearestDistanceSq = Number.POSITIVE_INFINITY;
  map.forEachFeatureAtPixel(
    pixel,
    (pin, layer) => {
      const geometry = pin instanceof OlFeature ? pin.getGeometry() : undefined;
      if (!(geometry instanceof Point)) return;
      const [x = 0, y = 0] = map.getPixelFromCoordinate(geometry.getCoordinates());
      const dx = (pixel[0] ?? 0) - x;
      const dy = (pixel[1] ?? 0) - y;
      if (!withinRestingSprite(layer, pin, dx, dy, HIT_TOLERANCE)) return;
      if (dx * dx + dy * dy < nearestDistanceSq) {
        nearest = { pin, layer };
        nearestDistanceSq = dx * dx + dy * dy;
      }
    },
    { hitTolerance: HIT_TOLERANCE, layerFilter: (layer) => layer.get("overlay") === PIN_OVERLAY },
  );
  return nearest;
};

/** Where the hit test and the pixel hit detection disagree, at every other pixel of the map. */
const hitDifferences = (map: OlMap, tag: (hit: ReturnType<typeof pinAt>) => string) => {
  const differ: Array<string> = [];
  let hits = 0;
  for (let y = 0; y < 400; y += 2) {
    for (let x = 0; x < 400; x += 2) {
      const ours = tag(pinAt(map, [x, y]));
      const theirs = tag(pixelHitAt(map, [x, y]));
      if (ours !== theirs) differ.push(`${x},${y}: ${ours} / ${theirs}`);
      if (ours !== "none") hits += 1;
    }
  }
  return { differ, hits };
};

/** The parity scene, turned by `rotation`. */
const compareHits = async (rotation = 0) => {
  const named = feature("named", "NoticeBoard", 100, 100, { nameStringId: "1053361" });
  const { map, pins, settled } = await mount({
    features: [
      // the selected pin's glow reaches over the next one, 42 px away
      feature("chosen", "NoticeBoard", 0, 0),
      feature("next", "NoticeBoard", 42, 0),
      // a cluster of one type with its count, hovered; a mixed cluster's badge; a badge of one
      feature("one", "NoticeBoard", -100, 60),
      feature("two", "NoticeBoard", -90, 60),
      feature("mixed", "PlayerStash", 100, -100),
      feature("other", "NoticeBoard", 105, -100),
      feature("lone", "PlayerStash", -120, -120),
      named,
    ],
    art: ART,
  });
  // a second pin layer on top, one of its pins on the next pin's point
  const dense = createFeatureLayer(
    [feature("herb", "NoticeBoard", 42, 0), feature("bush", "NoticeBoard", 60, -40)],
    { hiddenCategories: [], hiddenExpansions: [] },
    ART,
    true,
  );
  map.addLayer(dense);
  setLayerSelection(pins, Schema.decodeSync(FeatureId)("fixture-land/NoticeBoard/chosen"));
  // as long as the longest label of the build of 2026-12-09, whose end lies far from the pin
  setLayerLabels(pins, new Map([[named.id, "The Bloody Baron's Crow's Perch Keep"]]));
  await settled();
  const hovered = pins
    .getSource()!
    .getFeatures()
    .find(
      (cluster) =>
        clusterMembers(cluster).length === 2 && clusterMembers(cluster)[0]?.endsWith("one"),
    );
  setLayerHover(pins, hovered);
  map.getView().setRotation(rotation);
  await settled();
  return hitDifferences(map, (hit) =>
    hit === undefined
      ? "none"
      : `${hit.layer === dense ? "dense" : "pins"}:${clusterMembers(hit.pin).join(",")}`,
  );
};

test("at every pixel the hit test takes the pin OpenLayers' pixel hit detection takes", async () => {
  const { differ, hits } = await compareHits();
  expect(differ).toEqual([]);
  // every pin is hit somewhere
  expect(hits).toBeGreaterThan(1000);
}, 60_000);

test("at a device pixel ratio of 2 the hit test still takes the pixel hit detection's pin", async () => {
  await cdp().send("Emulation.setDeviceMetricsOverride", {
    width: 800,
    height: 600,
    deviceScaleFactor: 2,
    mobile: false,
  });
  try {
    expect(window.devicePixelRatio).toBe(2);
    const { differ, hits } = await compareHits();
    expect(differ).toEqual([]);
    expect(hits).toBeGreaterThan(1000);
  } finally {
    await cdp().send("Emulation.clearDeviceMetricsOverride", {});
  }
}, 60_000);

for (const [name, rotation] of [
  ["45°", Math.PI / 4],
  ["90°", Math.PI / 2],
] as const) {
  test(`on a map turned ${name} the hit test still takes the pixel hit detection's pin`, async () => {
    const { differ, hits } = await compareHits(rotation);
    expect(differ).toEqual([]);
    expect(hits).toBeGreaterThan(1000);
  }, 60_000);
}

test("with grouping off, of pins at one spot the top one is hit, and a hovered one over the rest", async () => {
  const { map, pins, settled } = await mount({
    features: [-150, -50, 50, 150].flatMap((x, at) => [
      feature(`r${at}`, "NoticeBoard", x, 0),
      feature(`h${at}`, "PlayerStash", x, 0),
    ]),
    art: ART,
  });
  setLayerGrouping(pins, false);
  await settled();
  // the lower of one pair: hovered, it is drawn over the other
  const [lower] = pins
    .getSource()!
    .getFeatures()
    .filter((pin) => clusterMembers(pin)[0]?.endsWith("1"))
    .toSorted((one, other) => Number(getUid(one)) - Number(getUid(other)));
  setLayerHover(pins, lower);
  await settled();
  const { differ, hits } = hitDifferences(map, (hit) =>
    hit === undefined ? "none" : clusterMembers(hit.pin).join(","),
  );
  expect(differ).toEqual([]);
  expect(hits).toBeGreaterThan(500);
}, 60_000);

// 17 px right of the anchor: inside the image and the resting box, 7 px past the ring's ink
const offRing = async (tag = "") => {
  const lone = feature("lone", "NoticeBoard", 0, 0);
  const art = await pinArtSet(["NoticeBoard"]);
  // OpenLayers shares an icon by its image's URL, so a tagged copy gets a mask of its own.
  const image = new Image();
  image.src = `${art.images.get("NoticeBoard")?.src}${encodeURIComponent(`<!--${tag}-->`)}`;
  await image.decode();
  const { map } = await mount({
    features: [lone],
    art: { ...art, images: new Map([["NoticeBoard", image]]) },
  });
  const [x = 0, y = 0] = map.getPixelFromCoordinate([0, 0]);
  return () => pinAt(map, [x + 17, y])?.pin;
};

test("a point past a pin's ink but inside its box misses", async () => {
  const at = await offRing();
  expect(at()).toBeUndefined();
});

test("a pin image that cannot be read back counts its whole box, with one warning", async () => {
  const at = await offRing("tainted");
  const reads = vi
    .spyOn(CanvasRenderingContext2D.prototype, "getImageData")
    .mockImplementation(() => {
      throw new DOMException("tainted", "SecurityError");
    });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    expect([at(), at()].map((pin) => (pin === undefined ? [] : clusterMembers(pin)))).toEqual([
      ["fixture-land/NoticeBoard/lone"],
      ["fixture-land/NoticeBoard/lone"],
    ]);
    expect(warn).toHaveBeenCalledTimes(1);
  } finally {
    reads.mockRestore();
    warn.mockRestore();
  }
});
