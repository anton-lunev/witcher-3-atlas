import OlMap from "ol/Map";
import MapBrowserEvent from "ol/MapBrowserEvent";
import View from "ol/View";
import { expect, onTestFinished, test, vi } from "vitest";
import { SceneGestures } from "../../src/scene/gestures.ts";

test("a single left drag pans from the press and a click leaves the camera alone", () => {
  const view = new View({ center: [940, 1520], resolution: 1.45 });
  const begin = vi.fn();
  const end = vi.fn();
  const gestures = new SceneGestures({
    shift: ([x, y], [nextX, nextY]) => [x - nextX, nextY - y],
    orbit: vi.fn(),
    step: vi.fn(),
    begin,
    end,
  });
  const map = new OlMap({ view, controls: [], interactions: [gestures] });
  onTestFinished(() => map.dispose());
  const send = (type: string, clientX: number, clientY: number) => {
    const pointer = new PointerEvent(type, { clientX, clientY, button: 0, pointerType: "mouse" });
    const pointers = type === "pointerup" ? [] : [pointer];
    gestures.handleEvent(new MapBrowserEvent(type, map, pointer, false, undefined, pointers));
  };
  send("pointerdown", 100, 80);
  send("pointerup", 100, 80);
  expect(begin).not.toHaveBeenCalled();
  expect(end).not.toHaveBeenCalled();
  send("pointerdown", 100, 80);
  send("pointerdrag", 75, 90);
  expect(view.getCenter()).toEqual([965, 1530]);
  send("pointerup", 75, 90);
  expect(view.getInteracting()).toBe(false);
  expect(begin).toHaveBeenCalledOnce();
  expect(end).toHaveBeenCalledOnce();
});
