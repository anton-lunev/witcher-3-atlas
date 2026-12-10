import { Schema } from "effect";
import { Suspense, useState } from "react";
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import "../../src/i18n/i18n.ts";
import { FeatureId, FloorId, InteriorIndex } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { InteriorDialog } from "../../src/interiors/InteriorDialog.tsx";
import { findFloor } from "../../src/interiors/model.ts";
import type { PlanPin } from "../../src/interiors/useIndoorFloor.ts";
import { expectHover, fill } from "../browser.ts";
import { cavePiece, entrance, floor, index, rect } from "../builders.ts";
import { dialog, picture } from "../open-app.ts";

// Two pieces of one cave, side by side, each its own interior as in the game.
const PIECES = [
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
];
const INDEX = index(PIECES);
// The same cave with the extractor's seamless picture of its one level.
const JOINED = Schema.decodeSync(InteriorIndex)({
  region: "fixture-land",
  interiors: PIECES,
  levelImages: [
    {
      interior: "east",
      level: 0,
      image: { path: "plans-0/east-0.webp", width: 448, height: 192 },
      centre: { x: 14, y: 0 },
      metresPerPixel: 0.125,
    },
  ],
});
const BASE = "/data/regions/fixture-land/";
const featureId = Schema.decodeSync(FeatureId);
const pin = (tag: string, label: string, x: number): PlanPin => ({
  featureId: featureId(`fixture-land/Entrance/${tag}`),
  position: { x, y: 0 },
  level: 0,
  label,
  art: undefined,
});
const ENTRANCES = [pin("mouth", "Mouth", -10), pin("back", "Back way", 38)];
const PINS = [pin("chest", "Chest", 0), pin("bones", "Bones", 4), pin("bones2", "Bones", 30)];
const log: Array<string> = [];
afterEach(() => {
  log.length = 0;
});

function Harness(props: { readonly index?: InteriorIndex }) {
  const [open, setOpen] = useState("east.t");
  const shown = props.index ?? INDEX;
  return (
    <Suspense fallback={null}>
      <InteriorDialog
        open={findFloor(shown, Schema.decodeSync(FloorId)(open))}
        baseUrl={BASE}
        name="Fixture Cave"
        index={shown}
        entrances={ENTRANCES}
        pins={PINS}
        onPin={(chosen) => log.push(`pin:${chosen.featureId}`)}
        onFloorChange={setOpen}
        onClose={() => log.push("close")}
      />
    </Suspense>
  );
}

const stage = () => picture(1).element();
const drawn = () =>
  [...stage().querySelectorAll("img[data-current]")].map((image) => image.getAttribute("src"));
const scale = () => new DOMMatrix(getComputedStyle(stage()).transform).a;
const pinButton = (name: string, index?: number) =>
  page.getByRole("button", {
    name:
      index === undefined
        ? fill(en.interior.pinOnLevel, { name, number: 1 })
        : fill(en.interior.pinOnLevelNumbered, { name, index, number: 1 }),
  });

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

test("the extractor's seamless picture replaces the pieces and their fill pass", async () => {
  await render(<Harness index={JOINED} />);
  await expect.poll(drawn).toEqual([`${BASE}plans-0/east-0.webp`]);
  expect(stage().querySelector("filter")).toBeNull();
  const joined = stage().querySelector("img[data-current]")?.getBoundingClientRect();
  const mouth = pinButton("Mouth").element().getBoundingClientRect();
  const back = pinButton("Back way").element().getBoundingClientRect();
  // The picture spans both entrances, 48 m apart across its 56 m width.
  expect(joined).toBeDefined();
  expect(mouth.left).toBeGreaterThan(joined?.left ?? 0);
  expect(back.right).toBeLessThan(joined?.right ?? 0);
});

test("every entrance of the whole cave is a button named after its pin and level", async () => {
  await render(<Harness />);
  await expect.element(pinButton("Back way")).toBeVisible();
  await pinButton("Mouth").click();
  await pinButton("Back way").click();
  expect(log).toEqual(["pin:fixture-land/Entrance/mouth", "pin:fixture-land/Entrance/back"]);
  const west = pinButton("Mouth").element().getBoundingClientRect();
  const east = pinButton("Back way").element().getBoundingClientRect();
  expect(west.left).toBeLessThan(east.left);
  expect(west.top).toBeCloseTo(east.top, 0);
  await expectHover(pinButton("Mouth"));
});

test("the plan lists its places by level, and two of one name get a number", async () => {
  await render(<Harness />);
  const list = page.getByRole("region", { name: en.interior.pinsHeading });
  await expect.element(list).toBeVisible();
  await expect.element(list.getByRole("button")).toHaveLength(3);
  await expect.element(pinButton("Bones", 2)).toHaveTextContent("Bones");
  await pinButton("Chest").click();
  await pinButton("Bones", 2).click();
  expect(log).toEqual(["pin:fixture-land/Entrance/chest", "pin:fixture-land/Entrance/bones2"]);
  await expectHover(pinButton("Chest"));
});

test("the plan zooms with its buttons and keys, pans by dragging, and fits again", async () => {
  await render(<Harness />);
  await expect.poll(scale).toBeGreaterThan(0);
  const fitted = scale();
  const zoomIn = page.getByRole("button", { name: en.interior.zoomIn });
  await expectHover(zoomIn);
  await zoomIn.click();
  await expect.poll(scale).toBeCloseTo(fitted * 1.5);
  await page.getByRole("button", { name: en.interior.zoomOut }).click();
  await expect.poll(scale).toBeCloseTo(fitted);

  const view = page.getByRole("group", { name: en.interior.planView });
  await expect.element(view).toHaveAccessibleDescription(en.interior.planKeys);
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

test("the zoom buttons stop at their limits, and a drag cannot lose the plan", async () => {
  await render(<Harness />);
  await expect.poll(scale).toBeGreaterThan(0);
  const zoomOut = page.getByRole("button", { name: en.interior.zoomOut });
  for (let step = 0; step < 4 && !zoomOut.element().hasAttribute("disabled"); step++) {
    await zoomOut.click();
  }
  await expect.element(zoomOut).toBeDisabled();

  const view = page.getByRole("group", { name: en.interior.planView });
  const box = view.element().getBoundingClientRect();
  const at = (x: number) => ({
    bubbles: true,
    clientX: box.left + x,
    clientY: box.top + 20,
    pointerId: 4,
    button: 0,
  });
  view.element().dispatchEvent(new PointerEvent("pointerdown", at(20)));
  view.element().dispatchEvent(new PointerEvent("pointermove", at(20 + box.width * 3)));
  view.element().dispatchEvent(new PointerEvent("pointerup", at(20 + box.width * 3)));
  await expect
    .poll(() => stage().getBoundingClientRect().left)
    .toBeLessThanOrEqual(box.left + box.width / 2 + 1);
});
