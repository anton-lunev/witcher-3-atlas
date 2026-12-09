import { Schema } from "effect";
import { Suspense, useState } from "react";
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import "../../src/i18n/i18n.ts";
import { FloorId } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { FloorPreview } from "../../src/interiors/FloorPreview.tsx";
import { InteriorDialog } from "../../src/interiors/InteriorDialog.tsx";
import { findFloor } from "../../src/interiors/model.ts";
import { fill } from "../browser.ts";
import { entrance, floor, index, interior, rect } from "../builders.ts";
import { dialog, floorButton, picture } from "../open-app.ts";

const INDEX = index([
  interior(
    "cave",
    [
      floor(
        "cave.t",
        "fixture_cave",
        { x: -80, y: -100 },
        0,
        rect(-110, -120, -50, -80),
        -5,
        5,
        [480, 320],
      ),
    ],
    [
      entrance("fixture_cave_back", "cave.t", "nearest", 10, { x: -80, y: -74, z: 13 }),
      entrance("fixture_cave_mouth", "cave.t", "inside", 0, { x: -108, y: -100, z: 0 }),
    ],
  ),
  interior(
    "house",
    [
      floor(
        "house.1",
        "fixture_house_1",
        { x: -100, y: -150 },
        90,
        rect(-103, -153, -97, -147),
        20,
        22.75,
        [48, 48],
      ),
      floor(
        "house.2",
        "fixture_house_2",
        { x: -100, y: -150 },
        90,
        rect(-104, -154, -96, -146),
        23,
        26,
        [64, 64],
      ),
    ],
    [entrance("fixture_house_door", "house.1", "inside", 0, { x: -100, y: -152, z: 21 })],
  ),
  interior(
    "lost",
    [
      floor(
        "lost.t",
        "fixture_missing",
        { x: -180, y: -180 },
        0,
        rect(-190, -190, -170, -170),
        0,
        4,
      ),
    ],
    [],
  ),
]);
const BASE = "/data/regions/fixture-land/";
const id = (text: string): FloorId => Schema.decodeSync(FloorId)(text);
const log: Array<string> = [];
afterEach(() => {
  log.length = 0;
});

function Harness({ first, name }: { first: string | undefined; name?: string }) {
  const [open, setOpen] = useState(first);
  return (
    <Suspense fallback={null}>
      <button onClick={() => setOpen("house.2")}>opener</button>
      <InteriorDialog
        open={open === undefined ? undefined : findFloor(INDEX, id(open))}
        baseUrl={BASE}
        name={name}
        onFloorChange={(next) => {
          log.push(`floor:${next}`);
          setOpen(next);
        }}
        onClose={() => {
          log.push("close");
          setOpen(undefined);
        }}
      />
    </Suspense>
  );
}
const preview = (floorId: string, pinned: boolean) => (
  <Suspense fallback={null}>
    <FloorPreview
      found={findFloor(INDEX, id(floorId))!}
      baseUrl={BASE}
      clientX={100}
      clientY={60}
      pinned={pinned}
      onOpen={() => log.push("open")}
    />
  </Suspense>
);
const marks = (): Array<Array<string | null>> =>
  page
    .getByRole("img", { name: en.interior.entrance })
    .elements()
    .map((mark) => [mark.getAttribute("data-u"), mark.getAttribute("data-v")]);

test("closed, no dialog is rendered", async () => {
  await render(<Harness first={undefined} />);
  await expect.element(page.getByRole("button", { name: "opener" })).toBeVisible();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
});

test("the dialog shows the floor it is given, not the first one", async () => {
  await render(<Harness first="house.2" />);
  await expect.element(dialog()).toBeVisible();
  await expect
    .element(dialog())
    .toHaveAccessibleDescription(fill(en.interior.description, { number: 2, total: 2 }));
  await expect.element(page.getByRole("group", { name: en.interior.floors })).toBeVisible();
  await expect.element(floorButton(2)).toHaveAttribute("aria-pressed", "true");
  await expect.element(floorButton(1)).toHaveAttribute("aria-pressed", "false");
  await expect
    .element(picture(2))
    .toHaveAttribute("src", "/data/regions/fixture-land/floors-0/fixture_house_2.webp");
  await expect.element(picture(2)).toHaveAttribute("width", "64");
  expect(marks()).toEqual([]);
});

test("choosing another floor reports it and shows that floor with its entrance", async () => {
  await render(<Harness first="house.2" />);
  await floorButton(1).click();
  expect(log).toEqual(["floor:house.1"]);
  await expect
    .element(picture(1))
    .toHaveAttribute("src", "/data/regions/fixture-land/floors-0/fixture_house_1.webp");
  await expect.element(floorButton(1)).toHaveAttribute("aria-pressed", "true");
  await expect.element(picture(2)).not.toBeInTheDocument();
  expect(marks()).toEqual([["8", "24"]]);
});

test("an entrance outside the picture is not drawn, and a single floor has no floor buttons", async () => {
  await render(<Harness first="cave.t" name="Fixture Cave" />);
  await expect.element(dialog("Fixture Cave")).toBeVisible();
  await expect.element(picture(1)).toHaveAttribute("height", "320");
  expect(marks()).toEqual([["16", "160"]]);
  await expect
    .element(page.getByRole("group", { name: en.interior.floors }))
    .not.toBeInTheDocument();
});

test("a floor without a picture shows the missing state", async () => {
  await render(<Harness first="lost.t" />);
  await expect.element(dialog()).toBeVisible();
  await expect.element(page.getByText(en.interior.missing)).toBeVisible();
  await expect.element(picture(1)).not.toBeInTheDocument();
});

test("Escape closes the dialog and returns focus to where it was, and so does Close", async () => {
  await render(<Harness first={undefined} />);
  const opener = page.getByRole("button", { name: "opener" });
  await opener.click();
  await expect.element(dialog()).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(log).toEqual(["close"]);
  await expect.element(opener).toHaveFocus();
  await opener.click();
  await page.getByRole("button", { name: en.interior.close }).click();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(log).toEqual(["close", "close"]);
  await expect.element(opener).toHaveFocus();
});

test("a hover preview shows the floor beside the pointer and lets the pointer through", async () => {
  await render(preview("house.2", false));
  const figure = page.getByRole("figure", { name: en.interior.preview });
  await expect.element(figure).toBeVisible();
  await expect
    .element(picture(2))
    .toHaveAttribute("src", "/data/regions/fixture-land/floors-0/fixture_house_2.webp");
  await expect
    .element(page.getByText(fill(en.interior.description, { number: 2, total: 2 })))
    .toBeVisible();
  const style = getComputedStyle(figure.element());
  expect([style.position, style.left, style.top, style.pointerEvents]).toEqual([
    "fixed",
    "112px",
    "72px",
    "none",
  ]);
  await expect.element(page.getByRole("button", { name: en.feature.open })).not.toBeInTheDocument();
});

test("a pinned preview has an Open button, and a floor without a picture says so", async () => {
  await render(preview("lost.t", true));
  await expect.element(page.getByRole("figure", { name: en.interior.preview })).toBeVisible();
  await expect.element(page.getByText(en.interior.missing)).toBeVisible();
  await page.getByRole("button", { name: en.feature.open }).click();
  expect(log).toEqual(["open"]);
});

test("the dialog was compiled by React Compiler", () => {
  expect(InteriorDialog.toString()).toContain("$[");
});
