/// <reference types="@vitest/browser-playwright" />
import { Schema } from "effect";
import OlFeature from "ol/Feature";
import OlMap from "ol/Map";
import MapBrowserEvent from "ol/MapBrowserEvent";
import View from "ol/View";
import Point from "ol/geom/Point";
import type BaseLayer from "ol/layer/Base";
import type VectorLayer from "ol/layer/Vector";
import type { Pixel } from "ol/pixel";
import { getUid } from "ol/util";
import { Projection } from "ol/proj";
import type { FeatureLike } from "ol/Feature";
import type Cluster from "ol/source/Cluster";
import { Style } from "ol/style";
import { HOVER_GLOW_OPACITY } from "../../src/map/symbols.ts";
import "../../src/map/atlas-map.css";
import { afterEach, expect, test, vi } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import {
  FeatureId,
  FloorId,
  QuestId,
  StringsFile,
  WorldPosition,
  type Feature as AtlasFeature,
} from "../../src/data/schema.ts";
import type { Marker } from "../../src/quests/model.ts";
import { createObjectiveLayer } from "../../src/quests/objective-layer.ts";
import {
  CLUSTER_DISTANCE,
  PIN_OVERLAY,
  clusterMembers,
  createFeatureLayer,
  layerHovered,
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
  separatingResolution,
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
  feature("b", "PlayerStash", 24, 0),
  feature("door", "Entrance", -100, -100),
  feature("sign", "NoticeBoard", 100, 100),
];
const DOOR = "fixture-land/Entrance/door";
const SIGN = "fixture-land/NoticeBoard/sign";
const CAVE = Schema.decodeSync(FloorId)("cave.t");
// An opaque square glow 720 twips across, 71 CSS px at the map scale (the game's is about 67): it
// reaches over a pin 42 px away, the nearest a pin can be without joining the selected one's cluster
const ART: PinArtSet = await pinArtSet(["NoticeBoard"], [360, 360]);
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
const QUEST = Schema.decodeSync(QuestId)("A0000000-00000000-00000000-00000001");
const START_ART: PinArtSet = await pinArtSet(["QuestAvailable"], [360, 360]);
const startMarker = (kind: Marker["kind"], x: number, y: number): Marker => ({
  quest: QUEST,
  source: "start",
  kind,
  position: Schema.decodeSync(WorldPosition)({ x, y, z: 0 }),
  radius: kind === "area" ? 60 : 0,
  conditional: false,
  floorId: undefined,
  featureId: undefined,
  pin: "QuestAvailable",
});

const mount = async ({
  features = FEATURES,
  art,
  separateLabels = false,
  starts,
}: {
  features?: ReadonlyArray<AtlasFeature>;
  art?: PinArtSet;
  separateLabels?: boolean;
  starts?: ReadonlyArray<Marker>;
} = {}) => {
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
  const view = new View({
    projection: new Projection({ code: "atlas:test", units: "m", extent: [-256, -256, 256, 256] }),
    center: [0, 0],
    resolution: 1,
    minResolution: 0.0625,
    maxResolution: 4,
  });
  const map = new OlMap({
    target,
    view,
    controls: [],
    layers: starts === undefined ? [pins] : [pins, createObjectiveLayer(starts, START_ART)],
  });
  const settled = (): Promise<void> =>
    new Promise<void>((resolve) => map.once("rendercomplete", () => resolve()));
  await settled();
  const log: Array<string> = [];
  // the cluster card's requests, apart from the log: "hover:ab", "hover:none", "pin:ab", "pin:none"
  const cards: Array<string> = [];
  // the pin name tooltip's requests: "tip:sign", "tip:none"
  const tips: Array<string> = [];
  // the start tooltip's requests: "start:<quest>", "start:none"
  const startTips: Array<string> = [];
  const tags = (cluster: ClusterTarget | undefined): string =>
    cluster === undefined
      ? "none"
      : cluster.members.map((member) => member.id.split("/").at(-1)).join("");
  const detach = attachMapInteractions(
    map,
    {
      floorOf: (id) => (id === DOOR ? CAVE : undefined),
      onSelect: (id) => log.push(`select:${id ?? "none"}`),
      onSelectStart: (quest) => log.push(`start:${quest}`),
      onGoInside: (floor, feature) => log.push(`inside:${floor}:${feature}`),
      onEnter: () => log.push("enter"),
    },
    {
      onClusterHover: (cluster) => cards.push(`hover:${tags(cluster)}`),
      onClusterPin: (cluster) => cards.push(`pin:${tags(cluster)}`),
      onPinHover: (pin) => tips.push(`tip:${tags(pin)}`),
      onStartHover: (start) => startTips.push(`start:${start?.quest ?? "none"}`),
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
  const pointer = (x: number, y: number) => {
    const { position } = at(x, y);
    return new PointerEvent("pointermove", {
      pointerType: "mouse",
      clientX: position.x,
      clientY: position.y,
    });
  };
  const move = (x: number, y: number) => map.getViewport()!.dispatchEvent(pointer(x, y));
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
    startTips,
    at,
    pointer,
    move,
    tap,
    groups,
    detach,
    pins,
    settled,
    map,
  };
};

test("a tap on a pin selects it at once, without a press ring or the double-click wait", async () => {
  const { target, tap, log } = await mount();
  tap(100, 100);
  expect(log).toEqual([`select:${SIGN}`]);
  expect(target.hasAttribute("data-map-press")).toBe(false);
});

test("a double click on a pin chooses it once, and one on empty map keeps the selection", async () => {
  const { target, log, at } = await mount();
  await userEvent.dblClick(target, at(100, 100));
  await wait(400);
  expect(log).toEqual([`select:${SIGN}`]);
  await userEvent.dblClick(target, at(0, 60));
  await wait(400);
  expect(log).toEqual([`select:${SIGN}`]);
});

test("a click on a pin selects it, and on an entrance with a floor goes inside with the entrance", async () => {
  const { target, log, at } = await mount();
  await userEvent.click(target, at(100, 100));
  await expect.poll(() => log).toEqual([`select:${SIGN}`]);
  await wait(300);
  await userEvent.click(target, at(-100, -100));
  await expect.poll(() => log).toEqual([`select:${SIGN}`, `inside:cave.t:${DOOR}`]);
});

test("a pin under a quest start keeps the click and the hover; a start alone takes them, an area start only on its pin", async () => {
  const { target, log, tips, startTips, at, outside } = await mount({
    starts: [
      startMarker("point", 100, 100),
      startMarker("point", 100, -100),
      startMarker("area", -100, 100),
    ],
  });
  // The notice board under the first start answers as if the start were not there.
  await userEvent.hover(target, at(100, 100));
  await expect.poll(() => tips.length).toBeGreaterThan(0);
  expect(startTips).toEqual([]);
  await userEvent.click(target, at(100, 100));
  await expect.poll(() => log).toEqual([`select:${SIGN}`]);
  await wait(300);
  await userEvent.hover(target, at(100, -100));
  await expect.poll(() => startTips).toEqual([`start:${QUEST}`]);
  expect(target.hasAttribute("data-over-pin")).toBe(true);
  await userEvent.click(target, at(100, -100));
  await expect.poll(() => log).toEqual([`select:${SIGN}`, `start:${QUEST}`]);
  await userEvent.hover(outside);
  await expect.poll(() => startTips).toEqual([`start:${QUEST}`, "start:none"]);
  await wait(300);
  // Inside the circle but well off its pin: the empty map.
  await userEvent.click(target, at(-140, 100));
  await expect.poll(() => log).toEqual([`select:${SIGN}`, `start:${QUEST}`, "select:none"]);
  await wait(300);
  await userEvent.click(target, at(-100, 100));
  await expect
    .poll(() => log)
    .toEqual([`select:${SIGN}`, `start:${QUEST}`, "select:none", `start:${QUEST}`]);
});

test("a touch tap on an entrance goes inside as a click does", async () => {
  const { log, tap } = await mount();
  tap(-100, -100);
  await expect.poll(() => log).toEqual([`inside:cave.t:${DOOR}`]);
});

test("a click or a tap on a cluster opens its card where it is: the view stays and nothing is selected", async () => {
  const { target, view, log, at, cards, tap, groups } = await mount();
  expect(groups()).toEqual(["ab", "door", "sign"]);
  const before = [view.getCenter(), view.getResolution()];
  cards.length = 0;
  await userEvent.click(target, at(12, 0));
  await expect.poll(() => cards.at(-1)).toBe("pin:ab");
  await wait(MOVE_DURATION_MS + 50);
  expect([view.getCenter(), view.getResolution()]).toEqual(before);
  cards.length = 0;
  tap(12, 0);
  await expect.poll(() => cards.at(-1)).toBe("pin:ab");
  expect(log).toEqual([]);
});

test("the resolution that parts a group is its closest pair's distance on either axis over the grouping distance", () => {
  const at = (x: number, y: number) => ({ position: { x, y } });
  expect(separatingResolution([at(0, 0), at(30, 4), at(100, 100)])).toBe(30 / CLUSTER_DISTANCE);
  expect(separatingResolution([at(0, 0), at(0, 0), at(0, 20)])).toBe(20 / CLUSTER_DISTANCE);
  expect(separatingResolution([at(5, 5), at(5, 5)])).toBeUndefined();
});

test("with reduced motion a move is not animated", async () => {
  await cdp().send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  const { view } = await mount();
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

test("hovering an entrance asks only for its name: nothing opens and nothing is drawn round it", async () => {
  const { target, log, tips, at } = await mount();
  await userEvent.hover(target, at(-100, -100));
  await expect.poll(() => tips).toEqual(["tip:door"]);
  await wait(HOVER_DELAY_MS + 150);
  expect(log).toEqual([]);
});

test("Escape closes a dialog before closing a pinned card", async () => {
  const { cards, tap } = await mount({
    features: [feature("one", "NoticeBoard", 100, 100), feature("two", "PlayerStash", 100, 100)],
  });
  cards.length = 0;
  // The first moveend can still be on its way, and a moving map closes the card.
  await wait(300);
  tap(100, 100);
  await expect.poll(() => cards).toEqual(["pin:onetwo"]);
  const dialog = document.createElement("dialog");
  document.body.append(dialog);
  try {
    dialog.showModal();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => dialog.open).toBe(false);
    expect(cards).toEqual(["pin:onetwo"]);
    await userEvent.keyboard("{Escape}");
    expect(cards).toEqual(["pin:onetwo", "pin:none"]);
  } finally {
    dialog.remove();
  }
});

test("a click on the empty map clears the selection", async () => {
  const { target, log, at } = await mount();
  await userEvent.click(target, at(150, -150));
  await expect.poll(() => log).toEqual(["select:none"]);
});

test("detaching stops reporting map events", async () => {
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
  const names = createPlaceLabels(pins);
  map.addLayer(names.group);
  await settled();
  const positions = Array.from({ length: 30 }, (_, offset) => at(100, 78 - offset).position);
  const position = positions.find(({ x, y }) =>
    map.hasFeatureAtPixel([x, y], {
      layerFilter: (layer) => names.group.getLayers().getArray().includes(layer),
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
  // The first moveend can still be on its way, and a moving map closes the card.
  await wait(300);
  tap(100, 100);
  await expect.poll(() => cards).toEqual(["pin:onetwo"]);
  view.setCenter([5, 5]);
  await expect.poll(() => cards).toEqual(["pin:onetwo", "pin:none"]);
  // A second tap this close within 250 ms is the second half of a double tap.
  await wait(300);
  tap(105, 105);
  await expect.poll(() => cards.at(-1)).toBe("pin:onetwo");
  await userEvent.keyboard("{Escape}");
  expect(cards.at(-1)).toBe("pin:none");
});

test("the pointer over a cluster asks for its card at once and leaving it takes the card back", async () => {
  const { target, outside, cards, log, at } = await mount();
  cards.length = 0;
  await userEvent.hover(target, at(12, 0));
  await expect.poll(() => cards).toEqual(["hover:ab"]);
  await userEvent.hover(target, at(100, 100));
  await expect.poll(() => cards).toEqual(["hover:ab", "hover:none"]);
  await userEvent.hover(target, at(12, 0));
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

test("a pointer burst queries only the last position once per frame and never after leave or detach", async () => {
  const { map, tips, cards, detach, move } = await mount();
  const viewport = map.getViewport()!;
  // The initial cluster load queues another frame and OpenLayers' first movestart.
  map.renderSync();
  const query = vi.spyOn(map, "getCoordinateFromPixel");
  for (let x = 0; x < 100; x++) move(x, 0);
  move(100, 100);
  await new Promise(requestAnimationFrame);
  expect(query).toHaveBeenCalledTimes(1);
  expect(tips).toEqual(["tip:sign"]);
  expect(cards).toEqual([]);
  move(12, 0);
  viewport.dispatchEvent(new PointerEvent("pointerleave"));
  await new Promise(requestAnimationFrame);
  move(12, 0);
  detach();
  await new Promise(requestAnimationFrame);
  expect(query).toHaveBeenCalledTimes(1);
  expect(tips).toEqual(["tip:sign", "tip:none"]);
  expect(cards).toEqual([]);
});

test.each(["touch pointerdown", "movestart", "pointerleave"])(
  "%s clears the current hit and cancels a queued hover",
  async (event) => {
    const { map, pins, tips, cards, target, move } = await mount();
    const viewport = map.getViewport()!;
    map.renderSync();
    move(100, 100);
    await new Promise(requestAnimationFrame);
    expect(layerHovered(pins)).toBeDefined();
    move(12, 0);
    if (event === "movestart") map.dispatchEvent(event);
    else if (event === "pointerleave") viewport.dispatchEvent(new PointerEvent(event));
    else viewport.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "touch" }));
    await new Promise(requestAnimationFrame);
    expect(layerHovered(pins)).toBeUndefined();
    expect(target.hasAttribute("data-over-pin")).toBe(false);
    expect(tips).toEqual(["tip:sign", "tip:none"]);
    expect(cards).toEqual([]);
  },
);

test("a mouse press keeps the hover glow and settles a queued hover at once (owner, 2026-12-12)", async () => {
  const { map, pins, target, move } = await mount();
  const viewport = map.getViewport()!;
  map.renderSync();
  move(12, 0);
  await new Promise(requestAnimationFrame);
  const glow = layerHovered(pins);
  expect(glow).toBeDefined();
  viewport.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse", buttons: 1 }));
  expect([layerHovered(pins), target.hasAttribute("data-over-pin")]).toEqual([glow, true]);
  document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
  move(200, -200);
  viewport.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse", buttons: 1 }));
  expect([layerHovered(pins), target.hasAttribute("data-over-pin")]).toEqual([undefined, false]);
});

test("a view change before the render frame cannot publish the old pointer hit", async () => {
  const { map, move, tips, view } = await mount();
  map.renderSync();
  move(100, 100);
  view.setCenter([50, 0]);
  await new Promise(requestAnimationFrame);
  expect(tips).toEqual([]);
});

test("a click hits its own pixel synchronously with a hover still queued", async () => {
  const { map, move, pointer, log, tips } = await mount();
  map.renderSync();
  move(-100, -100);
  map.dispatchEvent(new MapBrowserEvent("click", map, pointer(100, 100)));
  expect(log).toEqual([`select:${SIGN}`]);
  expect(tips).toEqual([]);
});

test("the pointer over a single pin asks for its name at once, and not over a cluster", async () => {
  const { target, outside, tips, cards, at } = await mount();
  await userEvent.hover(target, at(100, 100));
  await expect.poll(() => tips).toEqual(["tip:sign"]);
  await userEvent.hover(target, at(12, 0));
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

test("a press and a move within the drag tolerance hover nothing, and the release goes inside", async () => {
  const { target, log, at } = await mount();
  const { position } = at(-100, -100);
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
  expect(target.hasAttribute("data-over-pin")).toBe(false);
  expect(log).toEqual([]);
  document.dispatchEvent(new PointerEvent("pointerup", { ...init, buttons: 0 }));
  await expect.poll(() => log).toEqual([`inside:cave.t:${DOOR}`]);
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
