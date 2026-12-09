/// <reference types="@vitest/browser-playwright" />
import { Schema } from "effect";
import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import { UiElementsFile } from "../../src/data/schema.ts";
import {
  GameSymbol,
  GameUiContext,
  frameProperty,
  installGameUi,
  layersSvg,
  loadGameUi,
  symbolImages,
} from "../../src/ui/gameUi.tsx";
import { PIXEL } from "../browser.ts";

// The extraction fixture's two layers (tools/fixtures/ui-elements.ts), in twips.
const RING = "M-100 -100L100 -100L100 100L-100 100L-100 -100ZM40 -40L-40 -40L-40 40L40 40L40 -40Z";
const SQUARE = "M-50 -50L50 -50L50 50L-50 50L-50 -50Z";
const IMAGE = "data/ui-bitmap.0123456789abcdef.png";
const VIGNETTE = "data/ui-bitmap.fedcba9876543210.png";
const FILE = Schema.decodeSync(UiElementsFile)({
  sources: [],
  frames: [
    {
      name: "frameSelectMap",
      viewBox: [-100, -100, 200, 200],
      slice: 9,
      fill: false,
      layers: [{ _tag: "Fill", d: RING, paint: { colour: "#ffffff", role: "glyph" } }],
    },
  ],
  symbols: [
    {
      name: "pinGlow",
      viewBox: [-100, -100, 200, 200],
      layers: [
        { _tag: "Fill", d: SQUARE, paint: { colour: "#0e0d0c", alpha: 0.898 } },
        { _tag: "Fill", d: RING, paint: { colour: "#ffffff", role: "glyph" } },
      ],
    },
    {
      name: "changeArrow",
      viewBox: [0, -260, 580, 520],
      layers: [
        {
          _tag: "Image",
          href: IMAGE,
          width: 29,
          height: 26,
          matrix: [20, 0, 0, 20, 0, -260],
          clip: "M0 -260L580 -260L580 260L0 260L0 -260Z",
          smooth: true,
        },
      ],
    },
  ],
  bitmaps: [{ name: "vignette", href: VIGNETTE, width: 512, height: 256 }],
});
const pixel = async (): Promise<Blob> => (await fetch(PIXEL)).blob();
const svgOf = (text: string) => new DOMParser().parseFromString(text, "image/svg+xml");
const root = document.documentElement;

afterEach(() => {
  for (const name of [...root.style]) root.style.removeProperty(name);
});

test("layersSvg draws the layers in stage pixels with the game's colours", async () => {
  const ui = await loadGameUi(FILE, "/", pixel);
  const svg = svgOf(layersSvg(FILE.symbols[0]!.layers, [-100, -100, 200, 200], ui.images, 0.5));
  expect(svg.documentElement.getAttribute("viewBox")).toBe("-5 -5 10 10");
  const paths = [...svg.querySelectorAll("path")];
  expect(
    paths.map((path) => [
      path.getAttribute("d"),
      path.getAttribute("fill-rule"),
      path.getAttribute("fill"),
      path.getAttribute("fill-opacity"),
    ]),
  ).toEqual([
    [SQUARE, "evenodd", "#0e0d0c", "0.898"],
    [RING, "evenodd", "#ffffff", null],
  ]);
});

test("a symbol's image stretches to a box of another shape; a frame's keeps its shape", async () => {
  const ui = await loadGameUi(FILE, "/", pixel);
  const aspect = (src: string): string | null =>
    svgOf(decodeURIComponent(src.slice(src.indexOf(",") + 1))).documentElement.getAttribute(
      "preserveAspectRatio",
    );
  expect(aspect(symbolImages(ui, 1).get("pinGlow")!.src)).toBe("none");
  const frame = layersSvg(FILE.frames[0]!.layers, FILE.frames[0]!.viewBox, ui.images, 1);
  expect(svgOf(frame).documentElement.getAttribute("preserveAspectRatio")).toBeNull();
});

test("loadGameUi reads each PNG of a frame or symbol as a data URL, and no bitmap", async () => {
  const requested: Array<string> = [];
  const ui = await loadGameUi(FILE, "/base/", async (url) => {
    requested.push(url);
    return pixel();
  });
  expect(requested).toEqual([`/base/${IMAGE}`]);
  expect([...ui.images.keys()]).toEqual([IMAGE]);
  expect(ui.images.get(IMAGE)?.startsWith("data:image/png;base64,")).toBe(true);
  const image = svgOf(
    layersSvg(FILE.symbols[1]!.layers, [0, -260, 580, 520], ui.images, 1),
  ).querySelector("image");
  expect(image?.getAttribute("href")).toBe(ui.images.get(IMAGE));
});

test("installGameUi sets each frame's image and slice and each bitmap's address on the root", async () => {
  expect(frameProperty("frameSelectMap")).toBe("--w3-frame-select-map");
  expect(frameProperty("frameMap")).toBe("--w3-frame-map");
  installGameUi(await loadGameUi(FILE, "/", pixel), root, 2, "/base/");
  const style = getComputedStyle(root);
  expect(
    style.getPropertyValue("--w3-frame-select-map").startsWith('url("data:image/svg+xml,'),
  ).toBe(true);
  expect(style.getPropertyValue("--w3-frame-select-map-slice")).toBe("9");
  expect(style.getPropertyValue("--w3-bitmap-vignette")).toBe(`url("/base/${VIGNETTE}")`);
});

test("a selected row draws the installed frame with its slice", async () => {
  installGameUi(await loadGameUi(FILE, "/", pixel), root, 1, "/");
  await render(
    <div data-testid="row" className="w3-sel-map h-[35.84px] w-[348.3px]" aria-selected="true" />,
  );
  const after = getComputedStyle(page.getByTestId("row").element(), "::after");
  expect(after.borderImageSource.startsWith('url("data:image/svg+xml,')).toBe(true);
  expect(after.borderImageSlice).toBe("9");
});

test("GameSymbol draws a present symbol at its size and nothing for an absent one", async () => {
  const ui = await loadGameUi(FILE, "/", pixel);
  await render(
    <GameUiContext value={symbolImages(ui, 1)}>
      <span data-testid="absent">
        <GameSymbol name="tabIconMap" />
      </span>
      <span data-testid="present">
        <GameSymbol name="pinGlow" />
      </span>
      <span data-testid="scaled">
        <GameSymbol name="pinGlow" scale={2} />
      </span>
    </GameUiContext>,
  );
  expect(page.getByTestId("absent").element().childElementCount).toBe(0);
  const image = page.getByTestId("present").element().querySelector("img");
  expect([
    image?.getAttribute("alt"),
    image?.getAttribute("aria-hidden"),
    image?.width,
    image?.height,
    image?.src.startsWith("data:image/svg+xml,"),
    image?.className,
  ]).toEqual(["", "true", 10, 10, true, "block max-w-none"]);
  const scaled = page.getByTestId("scaled").element().querySelector("img");
  expect([scaled?.width, scaled?.height]).toEqual([20, 20]);
});

test("GameSymbol draws nothing while the elements load", async () => {
  await render(
    <span data-testid="loading">
      <GameSymbol name="pinGlow" />
    </span>,
  );
  expect(page.getByTestId("loading").element().childElementCount).toBe(0);
});
