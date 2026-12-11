/// <reference types="@vitest/browser-playwright" />
import OlMap from "ol/Map";
import View from "ol/View";
import { Projection } from "ol/proj";
import { afterEach, expect, test } from "vitest";
import { WheelZoom } from "../../src/map/wheel-zoom.ts";

const targets: Array<HTMLElement> = [];
afterEach(() => {
  for (const target of targets.splice(0)) target.remove();
});

const mount = () => {
  const target = document.createElement("div");
  target.style.cssText = "width:400px;height:400px;position:absolute;left:0;top:0";
  document.body.append(target);
  targets.push(target);
  const view = new View({
    projection: new Projection({ code: "atlas:test", units: "m", extent: [-256, -256, 256, 256] }),
    center: [0, 0],
    resolution: 1,
  });
  const wheelZoom = new WheelZoom();
  const map = new OlMap({ target, view, controls: [], interactions: [wheelZoom] });
  map.renderSync();
  const viewport = map.getViewport();
  const box = viewport.getBoundingClientRect();
  // A small delta reads as a trackpad, which holds one interaction until the scroll goes idle.
  const scroll = () =>
    viewport.dispatchEvent(
      new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        clientX: box.left + 200,
        clientY: box.top + 200,
        deltaY: -2,
      }),
    );
  return { map, view, wheelZoom, scroll };
};

test("removing the wheel zoom mid-scroll ends the interaction it held", async () => {
  const { map, view, wheelZoom, scroll } = await mount();
  scroll();
  expect(view.getInteracting()).toBe(true);
  map.removeInteraction(wheelZoom);
  expect(view.getInteracting()).toBe(false);
  // Its idle timer is gone too: an interaction begun elsewhere is not ended by it.
  view.beginInteraction();
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(view.getInteracting()).toBe(true);
  view.endInteraction();
});

test("a removed wheel zoom ignores the map it left", async () => {
  const { map, view, wheelZoom, scroll } = await mount();
  map.removeInteraction(wheelZoom);
  scroll();
  expect(view.getInteracting()).toBe(false);
  expect(view.getResolution()).toBe(1);
});
