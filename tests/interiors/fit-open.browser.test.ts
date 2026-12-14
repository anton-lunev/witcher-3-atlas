import OlMap from "ol/Map";
import View from "ol/View";
import { boundingExtent, containsCoordinate, containsExtent } from "ol/extent";
import { afterEach, expect, test } from "vitest";
import { fitOpen, levelAtLeast } from "../../src/interiors/go-inside.ts";

const host = document.createElement("div");
afterEach(() => host.remove());

// A 400 × 300 px map over 4,000 × 3,000 m of artwork, with places spread towards its top corner,
// as Flaming Rose armour's camps spread over Velen: their middle would put the view past the edge.
function fitPlaces(
  artwork?: [number, number, number, number],
  places: Array<[number, number]> = [
    [2900, 2200],
    [3900, 2950],
  ],
) {
  Object.assign(host.style, { width: "400px", height: "300px" });
  document.body.append(host);
  const map = new OlMap({
    target: host,
    controls: [],
    interactions: [],
    view: new View({ center: [0, 0], resolutions: [8, 4, 2, 1, 0.5], constrainResolution: true }),
  });
  map.updateSize();
  fitOpen(map, boundingExtent(places), (fit) => levelAtLeast(map, Math.max(fit, 1)), {
    animate: false,
    ...(artwork === undefined ? {} : { artwork }),
  });
  const view = map.getView().calculateExtent();
  map.dispose();
  return { view, places };
}

test("a fit with the artwork's bounds keeps every place and shows no empty band past the edge", () => {
  const artwork: [number, number, number, number] = [0, 0, 4000, 3000];
  expect(containsExtent(artwork, fitPlaces().view)).toBe(false);
  const { view, places } = fitPlaces(artwork);
  expect(containsExtent(artwork, view)).toBe(true);
  for (const place of places) expect(containsCoordinate(view, place)).toBe(true);
});

test("a centred source still tries a closer level when the region is smaller than the view", () => {
  const artwork: [number, number, number, number] = [1000, 1000, 1240, 1180];
  const { view } = fitPlaces(artwork, [[1120, 1090]]);
  expect(containsExtent(artwork, view)).toBe(true);
  expect(containsCoordinate(view, [1120, 1090])).toBe(true);
});
