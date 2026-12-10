import { Schema } from "effect";
import { Suspense, useState } from "react";
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import "../../src/i18n/i18n.ts";
import { FloorId, WorldPosition } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { FloorPreview } from "../../src/interiors/FloorPreview.tsx";
import { InteriorDialog } from "../../src/interiors/InteriorDialog.tsx";
import { findFloor } from "../../src/interiors/model.ts";
import { fill, quiet } from "../browser.ts";
import { FIXTURE_INTERIORS, index, PICTURELESS_INTERIORS } from "../builders.ts";
import { dialog, floorButton, picture } from "../open-app.ts";

const INDEX = index(FIXTURE_INTERIORS);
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
      position={{ current: { clientX: 100, clientY: 60 } }}
      pinned={pinned}
      onOpen={() => log.push("open")}
    />
  </Suspense>
);
const marks = (): Array<Array<number>> =>
  page
    .getByRole("img", { name: en.interior.entrance })
    .elements()
    .map((mark) => {
      if (!(mark instanceof HTMLElement)) throw new Error("Expected an HTML entrance mark");
      return [Number.parseFloat(mark.style.left), Number.parseFloat(mark.style.top)];
    });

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
  expect(marks()).toEqual([[expect.closeTo((8 / 48) * 100), 50]]);
});

test("focus starts on the pressed floor's button, whether the dialog opens or is rendered open", async () => {
  await render(<Harness first="house.2" />);
  await expect.element(floorButton(2)).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog()).not.toBeInTheDocument();
  await page.getByRole("button", { name: "opener" }).click();
  await expect.element(floorButton(2)).toHaveFocus();
  await expect.element(floorButton(1)).not.toHaveFocus();
});

test("with one floor, focus starts on Close", async () => {
  await render(<Harness first="cave.t" name="Fixture Cave" />);
  await expect
    .element(dialog("Fixture Cave").getByRole("button", { name: en.interior.close }))
    .toHaveFocus();
});

test("an entrance outside the picture is not drawn, and a single floor has no floor buttons", async () => {
  await render(<Harness first="cave.t" name="Fixture Cave" />);
  await expect.element(dialog("Fixture Cave")).toBeVisible();
  await expect.element(picture(1)).toHaveAttribute("height", "320");
  expect(marks()).toEqual([[expect.closeTo((16 / 480) * 100), 50]]);
  await expect
    .element(page.getByRole("group", { name: en.interior.floors }))
    .not.toBeInTheDocument();
});

test("the header row grows to fit a long title on a phone", async () => {
  await page.viewport(390, 844);
  try {
    const name =
      "A narrow stairway descends through the ancient crypt beneath the battlements and then turns towards the old cellars, where the passage continues past the ruined stores to another door under the keep";
    await render(<Harness first="cave.t" name={name} />);
    const title = dialog(name).getByRole("heading", { name });
    await expect.element(title).toBeVisible();
    await document.fonts.ready;
    const heading = title.element();
    const row = heading.parentElement!;
    expect(heading.getBoundingClientRect().height).toBeGreaterThan(64);
    expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      heading.getBoundingClientRect().height,
    );
  } finally {
    await page.viewport(414, 896);
  }
});

test("a floor without a picture shows the missing state", async () => {
  await render(<Harness first="lost.t" />);
  await expect.element(dialog()).toBeVisible();
  const missing = page.getByText(en.interior.missing);
  await expect.element(missing).toBeVisible();
  const description = page.getByText(fill(en.interior.description, { number: 1, total: 1 }));
  const style = getComputedStyle(missing.element());
  expect(style.fontSize).toBe(getComputedStyle(description.element()).fontSize);
  expect(style.color).toBe("rgb(237, 222, 193)");
  await expect.element(picture(1)).not.toBeInTheDocument();
});

test("a plan's floor without a picture names its own quest markers, not another floor's", async () => {
  const pictureless = index(PICTURELESS_INTERIORS);
  const position = Schema.decodeSync(WorldPosition)({ x: 150, y: 150, z: 0 });
  const at = (floorId: string) => ({ floorId: id(floorId), position });
  await render(
    <Suspense fallback={null}>
      <InteriorDialog
        open={findFloor(pictureless, id("attic.2"))}
        index={pictureless}
        baseUrl={BASE}
        name={undefined}
        markers={[
          { ...at("attic.2"), label: "Search the chest" },
          { ...at("attic.2"), label: "Search the chest" },
          { ...at("attic.1"), label: "Talk to the steward" },
        ]}
        onFloorChange={() => {}}
        onClose={() => {}}
      />
    </Suspense>,
  );
  await expect.element(page.getByText(en.interior.missing)).toBeVisible();
  const list = page.getByRole("list", { name: en.interior.markersHeading });
  await expect.element(list).toBeVisible();
  expect(
    list
      .getByRole("listitem")
      .elements()
      .map((item) => item.textContent),
  ).toEqual(["Search the chest"]);
  await expect.element(page.getByText("Talk to the steward")).not.toBeInTheDocument();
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
  document.dispatchEvent(new PointerEvent("pointermove", { clientX: 125, clientY: 75 }));
  await expect.poll(() => [style.left, style.top]).toEqual(["137px", "87px"]);
  document.dispatchEvent(
    new PointerEvent("pointermove", { clientX: innerWidth - 1, clientY: innerHeight - 1 }),
  );
  await expect
    .poll(() => figure.element().getBoundingClientRect().right)
    .toBeCloseTo(innerWidth - 10);
  expect(figure.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight - 10);
  await expect
    .element(page.getByRole("button", { name: en.interior.openPreview }))
    .not.toBeInTheDocument();
});

test("a pinned preview has an Open button, and a floor without a picture says so", async () => {
  await render(preview("lost.t", true));
  await expect.element(page.getByRole("figure", { name: en.interior.preview })).toBeVisible();
  const missing = page.getByText(en.interior.missing);
  await expect.element(missing).toBeVisible();
  const caption = page.getByText(fill(en.interior.description, { number: 1, total: 1 }));
  const missingStyle = getComputedStyle(missing.element());
  expect(missingStyle.fontSize).toBe(getComputedStyle(caption.element()).fontSize);
  expect(missingStyle.color).toBe("rgb(204, 204, 204)");
  const style = getComputedStyle(page.getByRole("figure", { name: en.interior.preview }).element());
  document.dispatchEvent(new PointerEvent("pointermove", { clientX: 125, clientY: 75 }));
  await quiet();
  expect([style.left, style.top]).toEqual(["112px", "72px"]);
  await page.getByRole("button", { name: en.interior.openPreview }).click();
  expect(log).toEqual(["open"]);
});

test("the dialog was compiled by React Compiler", () => {
  expect(InteriorDialog.toString()).toContain("$[");
});
