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
  artFile,
  frameProperty,
  installGameUi,
} from "../../src/ui/gameUi.tsx";

const frameFile = (ratio: number) => `data/ui/frameSelectMap-${ratio}.0123456789abcdef.svg`;
const FILE = Schema.decodeSync(UiElementsFile)({
  sources: [],
  frames: [
    {
      name: "frameSelectMap",
      files: [frameFile(1), frameFile(2), frameFile(3)],
      width: 10,
      height: 10,
      slice: 9,
      fill: false,
    },
  ],
  symbols: [
    {
      name: "pinGlow",
      files: [
        "data/ui/pinGlow.0000000000000001.svg",
        "data/ui/pinGlow.0000000000000002.svg",
        "data/ui/pinGlow.0000000000000003.svg",
      ],
      width: 10,
      height: 10,
    },
    {
      name: "changeArrow",
      files: [
        "data/ui/changeArrow.0000000000000001.webp",
        "data/ui/changeArrow.0000000000000002.webp",
        "data/ui/changeArrow.0000000000000003.webp",
      ],
      width: 29,
      height: 26,
    },
  ],
  bitmaps: [
    { name: "vignette", file: "data/ui/vignette.fedcba9876543210.webp", width: 512, height: 256 },
  ],
});
const root = document.documentElement;
const symbols = (pixelRatio: number) => ({
  symbols: new Map(FILE.symbols.map((symbol) => [symbol.name, symbol])),
  pixelRatio,
});

afterEach(() => {
  for (const name of [...root.style]) root.style.removeProperty(name);
});

test("a picture's file is the one for the device pixel ratio, rounded down and kept within 1 to 3", () => {
  const files = FILE.symbols[0]!.files;
  expect([0.5, 1, 1.25, 1.5, 2, 2.75, 3, 4].map((ratio) => artFile(files, ratio))).toEqual([
    files[0],
    files[0],
    files[0],
    files[0],
    files[1],
    files[1],
    files[2],
    files[2],
  ]);
});

test("installGameUi sets each frame's file for the ratio and its slice, each bitmap's file and each symbol's file, on the root", () => {
  expect(frameProperty("frameSelectMap")).toBe("--w3-frame-select-map");
  expect(frameProperty("frameMap")).toBe("--w3-frame-map");
  installGameUi(FILE, root, 2, "/base/");
  const style = getComputedStyle(root);
  expect([
    style.getPropertyValue("--w3-frame-select-map"),
    style.getPropertyValue("--w3-frame-select-map-slice"),
    style.getPropertyValue("--w3-bitmap-vignette"),
    style.getPropertyValue("--w3-symbol-change-arrow"),
  ]).toEqual([
    `url("/base/${frameFile(2)}")`,
    "9",
    `url("/base/${FILE.bitmaps[0]!.file}")`,
    `url("/base/${FILE.symbols[1]!.files[1]}")`,
  ]);
});

test("a selected row draws the installed frame with its slice", async () => {
  installGameUi(FILE, root, 1, "/");
  await render(
    <div data-testid="row" className="w3-sel-map h-[35.84px] w-[348.3px]" aria-selected="true" />,
  );
  const after = getComputedStyle(page.getByTestId("row").element(), "::after");
  expect([after.borderImageSource, after.borderImageSlice]).toEqual([
    `url("${location.origin}/${frameFile(1)}")`,
    "9",
  ]);
});

test("GameSymbol draws a present symbol's file at its size and nothing for an absent one", async () => {
  await render(
    <GameUiContext value={symbols(2)}>
      <span data-testid="absent">
        <GameSymbol name="tabIconMap" />
      </span>
      <span data-testid="present">
        <GameSymbol name="pinGlow" />
      </span>
      <span data-testid="scaled">
        <GameSymbol name="pinGlow" scale={2} />
      </span>
      <span data-testid="raster">
        <GameSymbol name="changeArrow" />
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
    image?.getAttribute("src"),
    image?.className,
  ]).toEqual([
    "",
    "true",
    10,
    10,
    `/${FILE.symbols[0]!.files[1]}`,
    "block max-w-none will-change-transform",
  ]);
  const scaled = page.getByTestId("scaled").element().querySelector("img");
  expect([scaled?.width, scaled?.height]).toEqual([20, 20]);
  // Only an SVG gets a layer of its own: a raster is drawn the same across a tile's seam.
  const raster = page.getByTestId("raster").element().querySelector("img");
  expect([raster?.getAttribute("src"), raster?.className]).toEqual([
    `/${FILE.symbols[1]!.files[1]}`,
    "block max-w-none",
  ]);
});

test("GameSymbol draws nothing while the elements load", async () => {
  await render(
    <span data-testid="loading">
      <GameSymbol name="pinGlow" />
    </span>,
  );
  expect(page.getByTestId("loading").element().childElementCount).toBe(0);
});
