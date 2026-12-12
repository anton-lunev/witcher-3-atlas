// The view stays north-up after each gesture or camera change, including during interaction (§9.5).
import { Schema } from "effect";
import fc from "fast-check";
import DragRotate from "ol/interaction/DragRotate";
import PinchRotate from "ol/interaction/PinchRotate";
import MapBrowserEvent from "ol/MapBrowserEvent";
import type OlMap from "ol/Map";
import { Suspense } from "react";
import { expect, test } from "vitest";
import { render } from "vitest-browser-react";
import { RegionManifest } from "../../src/data/schema.ts";
import "../../src/i18n/i18n.ts";
import { AtlasMap } from "../../src/map/AtlasMap.tsx";
import { cameraOf, parseRegionSearch } from "../../src/state/url.ts";
import { manifestOf, NO_ARTWORK } from "../browser.ts";
import { scenes } from "./map-scene.ts";

// Keep the two fingers opposite one another, so only the angle changes.
function turn(map: OlMap, touch: boolean) {
  const point = (id: number, x: number, y: number) =>
    new PointerEvent("pointermove", {
      clientX: 200 + id * x,
      clientY: 200 + id * y,
      pointerId: id + 2,
      pointerType: touch ? "touch" : "mouse",
      altKey: !touch,
      shiftKey: !touch,
      button: 0,
    });
  const send = (type: string, x: number, y: number) => {
    const one = point(1, x, y);
    const pointers = touch ? [one, point(-1, x, y)] : [one];
    const event = new MapBrowserEvent(
      type,
      map,
      one,
      type === "pointerdrag",
      undefined,
      type === "pointerup" ? [] : pointers,
    );
    for (const interaction of map.getInteractions().getArray().toReversed()) {
      if (!interaction.handleEvent(event)) break;
    }
  };
  send("pointerdown", 40, 0);
  send("pointerdrag", 40, 0);
  send("pointerdrag", 0, 40);
  send("pointerup", 0, 40);
}

test("neither gestures nor incoming state can turn the map", async () => {
  const region = {
    baseUrl: "/data/regions/fixture-land/",
    manifest: Schema.decodeUnknownSync(RegionManifest)(manifestOf("fixture-land", NO_ARTWORK)),
  };
  const camera = { x: 0, y: 0, res: 1, rotation: 1 };
  expect(cameraOf(parseRegionSearch(camera))).toStrictEqual({ x: 0, y: 0, res: 1 });
  let ready: OlMap | undefined;
  const screen = await render(
    <Suspense fallback={null}>
      <div style={{ width: 400, height: 400 }}>
        <AtlasMap
          region={region}
          camera={camera}
          onCameraChange={() => {}}
          onMapReady={(created) => {
            ready = created;
          }}
        />
      </div>
    </Suspense>,
  );
  await expect.poll(() => ready).toBeDefined();
  const map = ready!;
  const view = map.getView();
  map.renderSync();
  try {
    expect(view.getRotation()).toBe(0);
    for (const history of scenes(
      fc.array(fc.constantFrom("drag", "twist", "key", "set", "adjust", "resize"), {
        minLength: 3,
        maxLength: 8,
      }),
      12,
    )) {
      for (const action of history) {
        switch (action) {
          case "drag":
            turn(map, false);
            break;
          case "twist":
            turn(map, true);
            break;
          case "key":
            map.getTargetElement()!.dispatchEvent(
              new KeyboardEvent("keydown", {
                key: "ArrowLeft",
                altKey: true,
                shiftKey: true,
                bubbles: true,
              }),
            );
            break;
          case "set":
            view.setRotation(1);
            break;
          case "adjust":
            view.beginInteraction();
            view.adjustRotation(-0.8);
            expect(view.getRotation()).toBe(0);
            view.endInteraction(0);
            break;
          case "resize":
            map.setSize([400, 400 + history.length]);
            break;
        }
        expect(view.getRotation(), action).toBe(0);
      }
    }
    expect(
      map
        .getInteractions()
        .getArray()
        .some(
          (interaction) => interaction instanceof DragRotate || interaction instanceof PinchRotate,
        ),
    ).toBe(false);
  } finally {
    await screen.unmount();
  }
});
