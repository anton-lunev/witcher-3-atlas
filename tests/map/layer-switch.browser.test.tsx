import { Schema } from "effect";
import { Suspense } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { RegionManifest } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import "../../src/index.css";
import { LayerSwitch } from "../../src/map/LayerSwitch.tsx";
import { GameUiContext } from "../../src/ui/gameUi.tsx";
import { fill, layerOf, manifestOf, PIXEL } from "../browser.ts";
import "../../src/i18n/i18n.ts";

const MANIFEST = Schema.decodeUnknownSync(RegionManifest)(
  manifestOf("fixture-land", [layerOf("regional"), layerOf("outdoor")]),
);
const OUTDOOR_UNAVAILABLE = Schema.decodeUnknownSync(RegionManifest)(
  manifestOf("fixture-land", [
    layerOf("regional"),
    { _tag: "Unavailable", kind: "outdoor", reason: "not-extracted" },
  ]),
);
afterEach(async () => {
  await page.viewport(414, 896);
});
const group = () => page.getByRole("group", { name: en.map.layerSwitch });
const previous = () => page.getByRole("button", { name: en.map.layerPrevious });
const next = () => page.getByRole("button", { name: en.map.layerNext });

test("two switches on one page are two groups, each with its own value", async () => {
  await render(
    <Suspense fallback={null}>
      <LayerSwitch manifest={MANIFEST} value="regional" onChange={() => {}} />
      <LayerSwitch manifest={MANIFEST} value="outdoor" onChange={() => {}} />
    </Suspense>,
  );
  await expect.element(group().nth(0).getByRole("status")).toHaveTextContent(en.map.layer.regional);
  await expect.element(group().nth(1).getByRole("status")).toHaveTextContent(en.map.layer.outdoor);
});

test("the arrows step to the other available layer and are disabled when there is none", async () => {
  const onChange = vi.fn();
  const screen = await render(
    <Suspense fallback={null}>
      <LayerSwitch manifest={MANIFEST} value="regional" onChange={onChange} />
    </Suspense>,
  );
  await next().click();
  await previous().click();
  for (const arrow of [next(), previous()]) {
    expect(arrow.element().hasAttribute("aria-disabled")).toBe(false);
    expect(arrow.element().hasAttribute("aria-pressed")).toBe(false);
  }
  expect(onChange.mock.calls).toEqual([["outdoor"], ["outdoor"]]);
  await screen.rerender(
    <Suspense fallback={null}>
      <LayerSwitch manifest={OUTDOOR_UNAVAILABLE} value="regional" onChange={onChange} />
    </Suspense>,
  );
  await expect.element(previous()).toBeDisabled();
  await expect.element(next()).toBeDisabled();
  await expect
    .element(group())
    .toHaveAccessibleDescription(fill(en.map.layer.unavailable, { name: en.map.layer.outdoor }));
});

test("the value is 21 px #ebe3d9 in upper case (section 6.6)", async () => {
  await page.viewport(1280, 800);
  await render(
    <Suspense fallback={null}>
      <LayerSwitch manifest={MANIFEST} value="regional" onChange={() => {}} />
    </Suspense>,
  );
  await expect.element(group().getByRole("status")).toHaveTextContent(en.map.layer.regional);
  const style = getComputedStyle(group().getByRole("status").element());
  expect([style.fontSize, style.color, style.textTransform]).toEqual([
    "21px",
    "rgb(235, 227, 217)",
    "uppercase",
  ]);
});

test("the arrow buttons keep the game-sized targets and anchor their art at the top left (section 6.6)", async () => {
  // The symbols as `symbolImages` gives them: 35.4 x 33.3 px drawn in 36 x 34 px images.
  const arrow = { src: PIXEL, width: 36, height: 34 };
  const symbols = new Map([
    ["mapCategoryArrowLeft", arrow],
    ["mapCategoryArrowRight", arrow],
  ]);
  await render(
    <GameUiContext value={symbols}>
      <LayerSwitch manifest={MANIFEST} value="regional" onChange={() => {}} />
    </GameUiContext>,
  );
  for (const button of [previous(), next()]) {
    const box = button.element().getBoundingClientRect();
    const image = button.element().querySelector("img")?.getBoundingClientRect();
    expect(Math.abs(box.width - 35.35)).toBeLessThanOrEqual(2);
    expect(Math.abs(box.height - 33.25)).toBeLessThanOrEqual(2);
    expect([image?.left, image?.top]).toEqual([box.left, box.top]);
  }
});
