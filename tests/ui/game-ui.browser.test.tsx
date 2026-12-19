/// <reference types="@vitest/browser-playwright" />
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import { GameSymbol, GameUiContext } from "../../src/ui/gameUi.tsx";
import { FILE } from "./game-ui-fixture.ts";

const symbols = (pixelRatio: number) => ({
  symbols: new Map(FILE.symbols.map((symbol) => [symbol.name, symbol])),
  pixelRatio,
});

test("GameSymbol draws a present symbol's file for the ratio and nothing for an absent one", async () => {
  await render(
    <GameUiContext value={symbols(2)}>
      <span data-testid="absent">
        <GameSymbol name="tabIconMap" />
      </span>
      <span data-testid="present">
        <GameSymbol name="pinGlow" />
      </span>
      <span data-testid="raster">
        <GameSymbol name="changeArrow" />
      </span>
    </GameUiContext>,
  );
  expect(page.getByTestId("absent").element().childElementCount).toBe(0);
  const image = page.getByTestId("present").element().querySelector("img")!;
  expect([
    image.getAttribute("alt"),
    image.getAttribute("aria-hidden"),
    image.getAttribute("src"),
  ]).toEqual(["", "true", `/${FILE.symbols[0]!.files[1]}`]);
  const raster = page.getByTestId("raster").element().querySelector("img")!;
  expect(raster.getAttribute("src")).toBe(`/${FILE.symbols[1]!.files[1]}`);
});

test("GameSymbol draws nothing while the elements load", async () => {
  await render(
    <span data-testid="loading">
      <GameSymbol name="pinGlow" />
    </span>,
  );
  expect(page.getByTestId("loading").element().childElementCount).toBe(0);
});
