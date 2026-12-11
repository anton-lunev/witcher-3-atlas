import { afterEach, expect, test } from "vitest";
import { coversOver, LABEL_COVER, MAP_COVER } from "../../src/map/covers.ts";

const stage = document.createElement("div");
afterEach(() => stage.replaceChildren());

const box = (attributes: Record<string, string>, style: string): HTMLElement => {
  const element = document.createElement("div");
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.setAttribute("style", style);
  return element;
};

test("a map cover counts while it floats over the map, a label cover as it is drawn", () => {
  Object.assign(stage.style, { position: "relative", width: "400px", height: "300px" });
  document.body.append(stage);
  const floating = box(
    { "data-map-cover": "left" },
    "position:absolute;left:0;top:0;width:50px;height:50px",
  );
  const inFlow = box({ "data-map-cover": "left" }, "width:50px;height:50px");
  const label = box({ "data-label-cover": "" }, "width:60px;height:20px");
  const outside = box(
    { "data-map-cover": "right" },
    "position:absolute;left:500px;top:0;width:50px;height:50px",
  );
  const empty = box({ "data-label-cover": "" }, "position:absolute;width:0;height:0");
  stage.append(floating, inFlow, label, outside, empty);
  const found = (selector: string) => coversOver(stage, selector).map(({ element }) => element);
  expect(found(MAP_COVER)).toEqual([floating]);
  expect(found(`${MAP_COVER}, ${LABEL_COVER}`)).toEqual([floating, label]);
  stage.remove();
});
