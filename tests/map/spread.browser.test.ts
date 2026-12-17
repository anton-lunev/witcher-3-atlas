/// <reference types="@vitest/browser-playwright" />
import type { FeatureLike } from "ol/Feature";
import OlMap from "ol/Map";
import View from "ol/View";
import Point from "ol/geom/Point";
import { Projection } from "ol/proj";
import "../../src/map/atlas-map.css";
import { afterEach, expect, test } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import {
  clusterMembers,
  createFeatureLayer,
  layerHovered,
  pinsGliding,
  setLayerGrouping,
} from "../../src/map/features.ts";
import { spreadClusters } from "../../src/map/features.ts";
import { HOVER_DELAY_MS, attachMapInteractions } from "../../src/map/selection.ts";
import { clickTold, holdTimers, renderComplete } from "../browser.ts";
import { feature } from "../builders.ts";

// a, b and c drawn over one another round the origin; the lone pin far from them.
const FEATURES = [
  feature("a", "NoticeBoard", 0, 0),
  feature("b", "PlayerStash", 3, 0),
  feature("c", "Grindstone", 0, 3),
  feature("lone", "NoticeBoard", 120, 120),
];
const PILE = ["a", "b", "c"];
const tagOf = (id: string): string => id.split("/").at(-1) ?? id;

const mounted: Array<{ readonly outside: HTMLElement; readonly undo: () => void }> = [];
afterEach(async () => {
  for (const { outside, undo } of mounted.splice(0)) {
    await userEvent.hover(outside);
    undo();
  }
  await cdp().send("Emulation.setEmulatedMedia", { features: [] });
});

const mount = async ({ grouped = false }: { grouped?: boolean } = {}) => {
  const target = document.createElement("div");
  target.style.cssText = "width:400px;height:400px;position:absolute;left:0;top:0";
  target.tabIndex = 0;
  const outside = document.createElement("button");
  outside.style.cssText = "position:absolute;left:450px;top:10px;width:40px;height:40px";
  document.body.append(target, outside);
  const pins = createFeatureLayer(
    FEATURES,
    { hiddenCategories: [], hiddenExpansions: [] },
    undefined,
    false,
    true,
  );
  setLayerGrouping(pins, grouped);
  const view = new View({
    projection: new Projection({ code: "atlas:test", units: "m", extent: [-256, -256, 256, 256] }),
    center: [0, 0],
    resolution: 1,
    minResolution: 0.0625,
    maxResolution: 4,
  });
  const map = new OlMap({ target, view, controls: [], layers: [pins] });
  const settled = () => renderComplete(map);
  await settled();
  const log: Array<string> = [];
  const detach = attachMapInteractions(map, {
    floorOf: () => undefined,
    onSelect: (id) => log.push(`select:${id === undefined ? "none" : tagOf(id)}`),
    onSelectStart: () => {},
    onGoInside: () => {},
    onEnter: () => {},
  });
  // A first frame still due would start a move that clears the hover.
  map.renderSync();
  mounted.push({
    outside,
    undo: () => {
      detach();
      map.setTarget(undefined);
      target.remove();
      outside.remove();
    },
  });
  const pixelOf = (at: ReadonlyArray<number>) => {
    const [x = 0, y = 0] = map.getPixelFromCoordinate([...at]);
    return { x: Math.round(x), y: Math.round(y) };
  };
  const spotOf = (cluster: FeatureLike) => {
    const geometry = cluster.getGeometry();
    return geometry instanceof Point ? geometry.getCoordinates() : [Number.NaN, Number.NaN];
  };
  const pointer = (type: string, { x, y }: { x: number; y: number }, pointerType = "mouse") =>
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      pointerId: pointerType === "touch" ? 7 : 1,
      pointerType,
      isPrimary: true,
      button: 0,
    });
  // A hover lands on the next animation frame.
  const move = async (at: ReadonlyArray<number>) => {
    map.getViewport()!.dispatchEvent(pointer("pointermove", pixelOf(at)));
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  };
  const tap = (at: ReadonlyArray<number>): void => {
    const position = pixelOf(at);
    map.getViewport()!.dispatchEvent(pointer("pointerdown", position, "touch"));
    document.dispatchEvent(pointer("pointerup", position, "touch"));
  };
  const spread = (): Array<string> =>
    spreadClusters(pins)
      .flatMap((cluster) => clusterMembers(cluster).map(tagOf))
      .toSorted();
  const spreadPin = (tag: string): FeatureLike | undefined =>
    spreadClusters(pins).find((cluster) => clusterMembers(cluster).map(tagOf).includes(tag));
  // Every pin's drawn spot off its own, in px.
  const offsets = (): Array<readonly [string, number]> =>
    pins
      .getSource()!
      .getFeatures()
      .map((cluster) => {
        const [id = ""] = clusterMembers(cluster);
        const own = FEATURES.find((candidate) => candidate.id === id)!;
        const [x = 0, y = 0] = map.getPixelFromCoordinate(spotOf(cluster));
        const [ownX = 0, ownY = 0] = map.getPixelFromCoordinate([own.position.x, own.position.y]);
        return [tagOf(id), Math.hypot(x - ownX, y - ownY)] as const;
      });
  const openOnHover = async () => {
    await move([0, 0]);
    await expect.poll(spread).toEqual(PILE);
  };
  return {
    target,
    map,
    view,
    pins,
    log,
    move,
    tap,
    spread,
    spreadPin,
    spotOf,
    pixelOf,
    offsets,
    settled,
    openOnHover,
  };
};

test("at rest every pin is drawn at its own spot, and after a spread closes again", async () => {
  const { offsets, openOnHover, move, spread, settled } = await mount();
  expect(offsets().filter(([, off]) => !(off < 0.5))).toEqual([]);
  await openOnHover();
  expect(
    offsets()
      .filter(([, off]) => off > 10)
      .map(([tag]) => tag)
      .toSorted(),
  ).toEqual(PILE);
  await move([-200, -200]);
  expect(spread()).toEqual([]);
  await settled();
  expect(offsets().filter(([, off]) => !(off < 0.5))).toEqual([]);
});

test("hovering a pin that overlaps others spreads them after the hover delay, apart and round their middle", async () => {
  const { move, spread, spreadPin, spotOf, map } = await mount();
  const delay = holdTimers(HOVER_DELAY_MS);
  await move([0, 0]);
  await expect.poll(delay.pending).toBe(1);
  expect(spread()).toEqual([]);
  delay.run();
  expect(spread()).toEqual(PILE);
  const pixels = PILE.map((tag) => map.getPixelFromCoordinate(spotOf(spreadPin(tag)!)));
  for (const [index, [x = 0, y = 0]] of pixels.entries()) {
    for (const [otherX = 0, otherY = 0] of pixels.slice(index + 1)) {
      expect(Math.hypot(x - otherX, y - otherY)).toBeGreaterThan(20);
    }
  }
});

test("a lone pin never spreads", async () => {
  const { move, spread, pins } = await mount();
  const delay = holdTimers(HOVER_DELAY_MS);
  await move([120, 120]);
  await expect.poll(delay.pending).toBe(1);
  delay.run();
  expect(layerHovered(pins)).toBeDefined();
  expect(spread()).toEqual([]);
});

test("with grouping on, the pile stays one group and nothing spreads", async () => {
  const { move, spread, pins } = await mount({ grouped: true });
  const delay = holdTimers(HOVER_DELAY_MS);
  await move([0, 0]);
  await expect.poll(() => layerHovered(pins)).toBeDefined();
  delay.run();
  expect(spread()).toEqual([]);
});

test("moving onto an outer pin keeps the spread open and lights that pin", async () => {
  const { openOnHover, move, spread, spreadPin, spotOf, pins } = await mount();
  await openOnHover();
  const delay = holdTimers(HOVER_DELAY_MS);
  const outer = spreadPin("b")!;
  await move(spotOf(outer));
  await expect.poll(() => layerHovered(pins)).toBe(outer);
  delay.run();
  expect(spread()).toEqual(PILE);
  expect(layerHovered(pins)).toBe(outer);
});

for (const tag of PILE) {
  test(`a click on spread pin ${tag} selects it, and the spread closes`, async () => {
    const { openOnHover, spreadPin, spotOf, pixelOf, target, log, spread } = await mount();
    await openOnHover();
    await userEvent.click(target, { position: pixelOf(spotOf(spreadPin(tag)!)) });
    await expect.poll(() => log).toEqual([`select:${tag}`]);
    expect(spread()).toEqual([]);
  });
}

test("a click inside an open spread that hits no pin keeps it open and the selection", async () => {
  const { openOnHover, pixelOf, target, log, spread, map } = await mount();
  await openOnHover();
  const told = clickTold(map);
  await userEvent.click(target, { position: pixelOf([0, 0]) });
  await told;
  expect(log).toEqual([]);
  expect(spread()).toEqual(PILE);
});

test("the spread closes when the pointer leaves it", async () => {
  const { openOnHover, move, spread } = await mount();
  await openOnHover();
  await move([-150, 150]);
  expect(spread()).toEqual([]);
});

test("the spread closes when the map starts to move", async () => {
  const { openOnHover, view, spread, settled } = await mount();
  await openOnHover();
  view.setCenter([30, 0]);
  await settled();
  expect(spread()).toEqual([]);
});

test("Escape closes the spread", async () => {
  const { openOnHover, spread, target } = await mount();
  await openOnHover();
  let reached = false;
  const later = () => {
    reached = true;
  };
  document.addEventListener("keydown", later);
  target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  document.removeEventListener("keydown", later);
  expect(spread()).toEqual([]);
  // Only the spread: the page's own Escape, which clears the selection, does not run.
  expect(reached).toBe(false);
});

test("a tap on a pile spreads it without choosing, a tap on a spread pin chooses it", async () => {
  const { tap, spread, spreadPin, spotOf, log } = await mount();
  tap([0, 0]);
  expect(spread()).toEqual(PILE);
  expect(log).toEqual([]);
  // the pins answer at their spots while they still ease there
  tap(spotOf(spreadPin("c")!));
  expect(log).toEqual(["select:c"]);
  expect(spread()).toEqual([]);
});

test("a tap elsewhere closes the spread and chooses nothing", async () => {
  const { tap, spread, log, map } = await mount();
  tap([0, 0]);
  expect(spread()).toEqual(PILE);
  const told = clickTold(map);
  tap([-150, 150]);
  await told;
  expect(spread()).toEqual([]);
  expect(log).toEqual([]);
});

test("a tap on a lone pin chooses it at once", async () => {
  const { tap, spread, log } = await mount();
  tap([120, 120]);
  expect(log).toEqual(["select:lone"]);
  expect(spread()).toEqual([]);
});

test("the spread eases out from the pins' own spots", async () => {
  const { tap, pins } = await mount();
  tap([0, 0]);
  expect(pinsGliding(pins)).toBe(true);
});

test("with reduced motion the spread stands at once", async () => {
  await cdp().send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  const { tap, pins, spread } = await mount();
  tap([0, 0]);
  expect(spread()).toEqual(PILE);
  expect(pinsGliding(pins)).toBe(false);
});
