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
  frameSvg,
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
    {
      name: "legendArrowLeft",
      viewBox: [0, 0, 495, 519],
      layers: [{ _tag: "Fill", d: SQUARE, paint: { colour: "#ffffff", role: "glyph" } }],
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

test("frameSvg draws the layers in stage pixels with the game's colours", async () => {
  const ui = await loadGameUi(FILE, "/", pixel);
  const frame = { ...FILE.frames[0]!, slice: 2, layers: FILE.symbols[0]!.layers };
  const svg = svgOf(frameSvg(frame, ui.images, 0.5));
  expect(svg.documentElement.getAttribute("viewBox")).toBe("0 0 10 10");
  const paths = [...svg.querySelectorAll("#frame path")];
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

test("a frame's image is nine-sliced to whole px with its slice", async () => {
  // 300.05 × 49.45 px: Chromium resamples a border image of a fractional size, moving its lines.
  const frame = { ...FILE.frames[0]!, viewBox: [0, 0, 6001, 989] as const };
  installGameUi({ ...(await loadGameUi(FILE, "/", pixel)), frames: [frame] }, root, 1, "/");
  const value = getComputedStyle(root).getPropertyValue("--w3-frame-select-map");
  const svg = svgOf(decodeURIComponent(value.slice(value.indexOf(",") + 1, -2))).documentElement;
  expect(["viewBox", "width", "height"].map((name) => svg.getAttribute(name))).toEqual([
    "0 0 300 49",
    "300",
    "49",
  ]);
  const cells = [...svg.querySelectorAll(":scope > svg")].map((cell) =>
    ["x", "y", "width", "height"].map((name) => Number(cell.getAttribute(name))),
  );
  expect(cells).toEqual([
    [0, 0, 9, 9],
    [0, 9, 9, 31],
    [0, 40, 9, 9],
    [9, 0, 282, 9],
    [9, 9, 282, 31],
    [9, 40, 282, 9],
    [291, 0, 9, 9],
    [291, 9, 9, 31],
    [291, 40, 9, 9],
  ]);
  // The bottom right cell shows the drawing's own bottom right corner, unscaled.
  expect(svg.querySelectorAll("use")[8]?.getAttribute("transform")).toBe(
    "matrix(1 0 0 1 -291.05 -40.45)",
  );
});

test("loadGameUi fetches each PNG once: a symbol's decoded, a frame's as a data URL", async () => {
  const symbolOnly = await loadGameUi(FILE, "/base/", pixel);
  expect([...symbolOnly.pictures.keys()]).toEqual([IMAGE]);
  expect([...symbolOnly.images.keys()]).toEqual([]);
  const frame = {
    ...FILE.frames[0]!,
    viewBox: [0, -260, 580, 520] as const,
    layers: FILE.symbols[1]!.layers,
  };
  const requested: Array<string> = [];
  const ui = await loadGameUi({ ...FILE, frames: [frame] }, "/base/", async (url) => {
    requested.push(url);
    return pixel();
  });
  expect(requested).toEqual([`/base/${IMAGE}`]);
  expect([...ui.pictures.keys()]).toEqual([IMAGE]);
  expect(ui.images.get(IMAGE)?.startsWith("data:image/png;base64,")).toBe(true);
  const image = svgOf(frameSvg(frame, ui.images, 1)).querySelector("image");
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
    image?.src.startsWith("data:image/png;base64,"),
    image?.className,
  ]).toEqual(["", "true", 10, 10, true, "block max-w-none"]);
  const scaled = page.getByTestId("scaled").element().querySelector("img");
  expect([scaled?.width, scaled?.height]).toEqual([20, 20]);
});

test("a symbol of a fractional size is drawn on whole CSS px, at the device pixel ratio", async () => {
  // 24.75 × 25.95 px: Chromium would paint an image of that size at 25 × 26 px, stretching it.
  const ui = await loadGameUi(FILE, "/", pixel);
  const sizes = await Promise.all(
    [1, 2].map(async (ratio) => {
      const image = symbolImages(ui, ratio).get("legendArrowLeft")!;
      const picture = new Image();
      picture.src = image.src;
      await picture.decode();
      return [image.width, image.height, picture.naturalWidth, picture.naturalHeight];
    }),
  );
  expect(sizes).toEqual([
    [25, 26, 25, 26],
    [25, 26, 50, 52],
  ]);
});

test("a symbol with a bitmap is sampled bilinearly without mipmaps, as the game samples its one-mip textures", async () => {
  // A 4 × 4 texture, white in its middle 2 × 2, drawn into one device pixel: a bilinear sample at
  // its centre is white; a mipmapped one, as Chromium draws an SVG image, averages it to a grey.
  const texture = document.createElement("canvas");
  texture.width = 4;
  texture.height = 4;
  const paint = texture.getContext("2d");
  paint!.fillStyle = "#000000";
  paint!.fillRect(0, 0, 4, 4);
  paint!.fillStyle = "#ffffff";
  paint!.fillRect(1, 1, 2, 2);
  const blob = await new Promise<Blob | null>((resolve) => texture.toBlob(resolve));
  const file = Schema.decodeSync(UiElementsFile)({
    sources: [],
    frames: [],
    symbols: [
      {
        name: "trackerPinObjective",
        viewBox: [0, 0, 20, 20],
        layers: [
          {
            _tag: "Image",
            href: IMAGE,
            width: 4,
            height: 4,
            matrix: [5, 0, 0, 5, 0, 0],
            clip: "M0 0L20 0L20 20L0 20L0 0Z",
            smooth: true,
          },
        ],
      },
    ],
    bitmaps: [],
  });
  const ui = await loadGameUi(file, "/", async () => blob!);
  const picture = new Image();
  picture.src = symbolImages(ui, 1).get("trackerPinObjective")!.src;
  await picture.decode();
  const probe = document.createElement("canvas").getContext("2d");
  probe!.drawImage(picture, 0, 0);
  expect([
    picture.naturalWidth,
    picture.naturalHeight,
    ...probe!.getImageData(0, 0, 1, 1).data,
  ]).toEqual([1, 1, 255, 255, 255, 255]);
});

test("GameSymbol draws nothing while the elements load", async () => {
  await render(
    <span data-testid="loading">
      <GameSymbol name="pinGlow" />
    </span>,
  );
  expect(page.getByTestId("loading").element().childElementCount).toBe(0);
});
