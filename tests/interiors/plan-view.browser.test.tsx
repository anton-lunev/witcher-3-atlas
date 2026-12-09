import { Schema } from "effect";
import { Suspense, useState } from "react";
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import "../../src/i18n/i18n.ts";
import { FloorId } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { InteriorDialog } from "../../src/interiors/InteriorDialog.tsx";
import { findFloor } from "../../src/interiors/model.ts";
import { fill } from "../browser.ts";
import { cavePiece, entrance, floor, index, rect } from "../builders.ts";
import { dialog, picture } from "../open-app.ts";

// Two pieces of one cave, side by side, each its own interior as in the game.
const INDEX = index([
  cavePiece(
    "west",
    floor("west.t", "fixture_cave_1", { x: 0, y: 0 }, 0, rect(-12, -12, 12, 12), -3, 2, [240, 240]),
    [entrance("mouth", "west.t", "inside", 0, { x: -10, y: 0, z: 0 })],
  ),
  cavePiece(
    "east",
    floor("east.t", "fixture_cave_2", { x: 28, y: 0 }, 0, rect(16, -12, 40, 12), 2, 18, [240, 240]),
    [entrance("back", "east.t", "inside", 0, { x: 38, y: 0, z: 10 })],
  ),
]);
const BASE = "/data/regions/fixture-land/";
const log: Array<string> = [];
afterEach(() => {
  log.length = 0;
});

function Harness() {
  const [open, setOpen] = useState("east.t");
  return (
    <Suspense fallback={null}>
      <InteriorDialog
        open={findFloor(INDEX, Schema.decodeSync(FloorId)(open))}
        baseUrl={BASE}
        name="Fixture Cave"
        index={INDEX}
        onEntrance={(entrance) => log.push(`entrance:${entrance.featureId}`)}
        onFloorChange={setOpen}
        onClose={() => log.push("close")}
      />
    </Suspense>
  );
}

const stage = () => picture(1).element();
const drawn = () =>
  [...stage().querySelectorAll("img[data-current]")].map((image) => image.getAttribute("src"));
const scale = () => Number(getComputedStyle(stage()).scale);
const entranceButton = (number: number) =>
  page.getByRole("button", { name: fill(en.interior.entranceAt, { number }) });

test("the dialog joins the cave's pieces into one plan, whichever piece is opened", async () => {
  await render(<Harness />);
  await expect.element(dialog("Fixture Cave")).toBeVisible();
  await expect
    .element(dialog("Fixture Cave"))
    .toHaveAccessibleDescription(fill(en.interior.joined_other, { count: 2 }));
  await expect
    .poll(drawn)
    .toEqual([`${BASE}floors-0/fixture_cave_1.webp`, `${BASE}floors-0/fixture_cave_2.webp`]);
  await expect
    .element(page.getByRole("group", { name: en.interior.floors }))
    .not.toBeInTheDocument();
  await expect
    .element(dialog("Fixture Cave").getByRole("button", { name: en.interior.close }))
    .toHaveFocus();
});

test("every entrance of the whole cave is a button that reports itself", async () => {
  await render(<Harness />);
  await expect.element(entranceButton(2)).toBeVisible();
  await entranceButton(1).click();
  await entranceButton(2).click();
  expect(log).toEqual([
    "entrance:fixture-land/Entrance/back",
    "entrance:fixture-land/Entrance/mouth",
  ]);
  const west = entranceButton(2).element().getBoundingClientRect();
  const east = entranceButton(1).element().getBoundingClientRect();
  expect(west.left).toBeLessThan(east.left);
  expect(west.top).toBeCloseTo(east.top, 0);
});

test("the plan zooms with its buttons and keys, pans by dragging, and fits again", async () => {
  await render(<Harness />);
  await expect.poll(scale).toBeGreaterThan(0);
  const fitted = scale();
  await page.getByRole("button", { name: en.interior.zoomIn }).click();
  await expect.poll(scale).toBeCloseTo(fitted * 1.5);
  await page.getByRole("button", { name: en.interior.zoomOut }).click();
  await expect.poll(scale).toBeCloseTo(fitted);

  const view = page.getByRole("group", { name: en.interior.planView });
  view.element().focus();
  await userEvent.keyboard("+");
  await expect.poll(scale).toBeCloseTo(fitted * 1.5);
  const left = stage().getBoundingClientRect().left;
  await userEvent.keyboard("{ArrowLeft}");
  await expect.poll(() => stage().getBoundingClientRect().left).toBeCloseTo(left + 48, 0);

  const box = view.element().getBoundingClientRect();
  const at = (x: number) => ({
    bubbles: true,
    clientX: box.left + x,
    clientY: box.top + 20,
    pointerId: 3,
    button: 0,
  });
  const before = stage().getBoundingClientRect().left;
  view.element().dispatchEvent(new PointerEvent("pointerdown", at(20)));
  view.element().dispatchEvent(new PointerEvent("pointermove", at(80)));
  view.element().dispatchEvent(new PointerEvent("pointerup", at(80)));
  await expect.poll(() => stage().getBoundingClientRect().left).toBeCloseTo(before + 60, 0);

  await page.getByRole("button", { name: en.interior.zoomFit }).click();
  await expect.poll(scale).toBeCloseTo(fitted);
});
