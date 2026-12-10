import OlMap from "ol/Map";
import View from "ol/View";
import { afterEach, expect, test } from "vitest";
import { Schema } from "effect";
import { InteriorId } from "../../src/data/schema.ts";
import { createIndoorOverlay } from "../../src/interiors/overlay.ts";
import { cavePiece, floor, index, rect } from "../builders.ts";

const host = document.createElement("div");
afterEach(() => host.remove());

// A solid picture, so any pixel it covers is painted.
function solidPicture(size: number): string {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#c08040";
  context.fillRect(0, 0, size, size);
  return canvas.toDataURL("image/png");
}

const rendered = (map: OlMap) =>
  new Promise<void>((resolve) => {
    map.once("rendercomplete", () => resolve());
    map.render();
  });

function paintedAtCentre(): boolean {
  return [...host.querySelectorAll("canvas")].some((canvas) => {
    const context = canvas.getContext("2d");
    if (context === null || canvas.width === 0) return false;
    const [, , , alpha] = context.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
    return (alpha ?? 0) > 0;
  });
}

test("a cave bigger than the view is drawn while its centre is far off screen", async () => {
  // 2000 px at 0.125 m per pixel: 250 m wide, centred 120 m east of the view's centre, so it covers
  // the centre while its own centre is 280 px past the view's 50 m half-width.
  const piece = floor("big.t", "fixture_big", { x: 120, y: 0 }, 0, rect(0, -125, 245, 125), 0, 9);
  const cave = index([
    cavePiece("big", { ...piece, image: { path: solidPicture(2000), width: 2000, height: 2000 } }),
  ]);
  const overlay = createIndoorOverlay(cave, "", 0.25);
  overlay.show(new Map([[Schema.decodeSync(InteriorId)("big"), 0]]));
  Object.assign(host.style, { width: "400px", height: "300px" });
  document.body.append(host);
  const map = new OlMap({
    target: host,
    layers: [overlay.layer],
    controls: [],
    interactions: [],
    view: new View({ center: [0, 0], resolution: 0.25 }),
  });
  await expect.poll(async () => (await rendered(map), paintedAtCentre())).toBe(true);
  map.setTarget(undefined);
});
