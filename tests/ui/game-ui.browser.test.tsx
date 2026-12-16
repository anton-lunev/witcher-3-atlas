/// <reference types="@vitest/browser-playwright" />
import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import { GameSymbol, GameUiContext, installGameUi } from "../../src/ui/gameUi.tsx";
import { FILE, frameFile } from "./game-ui-fixture.ts";

const root = document.documentElement;
const symbols = (pixelRatio: number) => ({
  symbols: new Map(FILE.symbols.map((symbol) => [symbol.name, symbol])),
  pixelRatio,
});

afterEach(() => {
  for (const name of [...root.style]) root.style.removeProperty(name);
});

test("installGameUi sets each frame's file for the ratio and its slice, each bitmap's file and each symbol's file, on the root", () => {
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
  const image = page.getByTestId("present").element().querySelector("img")!;
  const svgStyle = getComputedStyle(image);
  expect([
    image.getAttribute("alt"),
    image.getAttribute("aria-hidden"),
    image.width,
    image.height,
    image.getAttribute("src"),
    svgStyle.display,
    svgStyle.maxWidth,
    svgStyle.willChange,
  ]).toEqual(["", "true", 10, 10, `/${FILE.symbols[0]!.files[1]}`, "block", "none", "transform"]);
  const scaled = page.getByTestId("scaled").element().querySelector("img");
  expect([scaled?.width, scaled?.height]).toEqual([20, 20]);
  // Only an SVG gets a layer of its own: a raster is drawn the same across a tile's seam.
  const raster = page.getByTestId("raster").element().querySelector("img")!;
  const rasterStyle = getComputedStyle(raster);
  expect([
    raster.getAttribute("src"),
    rasterStyle.display,
    rasterStyle.maxWidth,
    rasterStyle.willChange,
  ]).toEqual([`/${FILE.symbols[1]!.files[1]}`, "block", "none", "auto"]);
});

test("GameSymbol draws nothing while the elements load", async () => {
  await render(
    <span data-testid="loading">
      <GameSymbol name="pinGlow" />
    </span>,
  );
  expect(page.getByTestId("loading").element().childElementCount).toBe(0);
});
