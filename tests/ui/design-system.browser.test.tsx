/// <reference types="@vitest/browser-playwright" />
import { useState } from "react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import { Button } from "../../src/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../../src/components/ui/dialog.tsx";
import { TEXT_BUTTON } from "../../src/ui/classes.ts";
import { RegionName } from "../../src/ui/RegionName.tsx";
import { FilterRow } from "../../src/ui/FilterRow.tsx";

const LABEL = "label";
const root = () => getComputedStyle(document.documentElement);
beforeEach(async () => {
  await page.viewport(1280, 800);
});
afterEach(async () => {
  await cdp().send("Emulation.setEmulatedMedia", { features: [] });
  await page.viewport(414, 896);
});

test("the page has the screen colour, the text colour and the atlas family (sections 2.2, 3.1, 3.3)", async () => {
  await render(<p>{LABEL}</p>);
  const body = getComputedStyle(document.body);
  expect([body.backgroundColor, body.color, body.fontVariantNumeric]).toEqual([
    "rgb(4, 4, 4)",
    "rgb(223, 222, 222)",
    "lining-nums",
  ]);
  expect(body.fontFamily.startsWith('"Sofia Sans Condensed Variable"')).toBe(true);
  expect(root().getPropertyValue("--font-w3").trim()).toBe(
    '"Sofia Sans Condensed Variable", "Arial Narrow", sans-serif',
  );
  expect(root().fontSizeAdjust).toBe("cap-height 0.707");
});

test("the type roles have the game's sizes and case, and shrink by 0.8 below 48 rem (sections 2.3, 3.4)", async () => {
  await render(
    <>
      <span data-testid="select" className="w3-type-select">
        {LABEL}
      </span>
      <span data-testid="row" className="w3-type-row">
        {LABEL}
      </span>
      <span data-testid="header" className="w3-type-header">
        {LABEL}
      </span>
    </>,
  );
  const style = (id: string) => getComputedStyle(page.getByTestId(id).element());
  expect([style("select").fontSize, style("select").textTransform]).toEqual(["21px", "uppercase"]);
  expect([style("row").fontSize, style("row").textTransform]).toEqual(["22px", "none"]);
  expect([style("header").fontSize, style("header").textTransform]).toEqual(["24px", "uppercase"]);
  await page.viewport(390, 844);
  await expect.poll(() => style("select").fontSize).toBe("16.8px");
});

test("a text button: panel fill, 24 px #a08968 in upper case, square; #ede0ce under the pointer, #635f5e disabled (section 12)", async () => {
  await render(
    <>
      <Button className={TEXT_BUTTON}>{LABEL}</Button>
      <Button className={TEXT_BUTTON} disabled>
        {LABEL}
      </Button>
    </>,
  );
  const [active, disabled] = page.getByRole("button").elements();
  const style = getComputedStyle(active!);
  expect([
    style.backgroundColor,
    style.color,
    style.fontSize,
    style.textTransform,
    style.borderRadius,
    style.cursor,
  ]).toEqual([
    "rgba(14, 13, 12, 0.9)",
    "rgb(160, 137, 104)",
    "24px",
    "uppercase",
    "0px",
    "pointer",
  ]);
  expect(getComputedStyle(disabled!).color).toBe("rgb(99, 95, 94)");
  await userEvent.hover(active!);
  await expect.poll(() => getComputedStyle(active!).color).toBe("rgb(237, 224, 206)");
});

/** Where a text's baseline is, from its element's top: an empty inline block put on its line. */
function baselineBelowTop(element: Element): number {
  const text = [...element.childNodes].find((node) => node.nodeType === Node.TEXT_NODE);
  if (text === undefined) throw new Error("no text");
  const line = document.createElement("span");
  const mark = document.createElement("span");
  mark.style.display = "inline-block";
  text.replaceWith(line);
  line.append(text, mark);
  return mark.getBoundingClientRect().top - element.getBoundingClientRect().top;
}

test("a text button and the region name have the region box's baseline, 31.51 px down (sections 6.7, 12)", async () => {
  await render(
    <>
      <Button className={TEXT_BUTTON}>{LABEL}</Button>
      <RegionName name="Velen" />
    </>,
  );
  await document.fonts.ready;
  const button = baselineBelowTop(page.getByRole("button").element());
  const heading = baselineBelowTop(page.getByRole("heading").element());
  expect(Math.abs(button - 31.51)).toBeLessThanOrEqual(2);
  expect(Math.abs(heading - button)).toBeLessThanOrEqual(2);
});

test("keyboard focus is a 2 px #ff9900 outline 2 px out (section 10)", async () => {
  await render(<Button className={TEXT_BUTTON}>{LABEL}</Button>);
  await userEvent.tab();
  const style = getComputedStyle(page.getByRole("button").element());
  expect([style.outlineStyle, style.outlineWidth, style.outlineColor, style.outlineOffset]).toEqual(
    ["solid", "2px", "rgb(255, 153, 0)", "2px"],
  );
});

test("the dialog's backdrop is black at 0.9 with no blur (sections 4.2, 6.2)", async () => {
  function Open() {
    const [open, setOpen] = useState(true);
    return (
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false}>
          <DialogTitle>{LABEL}</DialogTitle>
          <DialogDescription>{LABEL}</DialogDescription>
        </DialogContent>
      </Dialog>
    );
  }
  await render(<Open />);
  await expect.element(page.getByRole("dialog")).toBeVisible();
  const backdrop = getComputedStyle(document.querySelector('[data-slot="dialog-backdrop"]')!);
  expect([backdrop.backgroundColor, backdrop.backdropFilter]).toEqual([
    "rgba(0, 0, 0, 0.9)",
    "none",
  ]);
});

test("a selected row shows the map selection pulsing every 1.25 s, and reduced motion stops it (sections 4.6, 8)", async () => {
  await render(
    <div className="w3-sel-map" aria-selected="true" data-testid="row">
      {LABEL}
    </div>,
  );
  const after = () => getComputedStyle(page.getByTestId("row").element(), "::after");
  expect([
    after().visibility,
    after().animationName,
    after().animationDuration,
    after().animationDirection,
  ]).toEqual(["visible", "w3-pulse", "0.625s", "alternate"]);
  await cdp().send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  await expect.poll(() => after().animationDuration).toBe("0s");
});

test("forced colors outlines a shown legend row and distinguishes a hidden label", async () => {
  await cdp().send("Emulation.setEmulatedMedia", {
    features: [{ name: "forced-colors", value: "active" }],
  });
  await render(
    <>
      <FilterRow name="Shown" shown onToggle={() => undefined} />
      <FilterRow name="Hidden" shown={false} onToggle={() => undefined} />
      <span data-testid="system-colors" style={{ color: "GrayText", outlineColor: "Highlight" }} />
    </>,
  );
  const system = getComputedStyle(page.getByTestId("system-colors").element());
  const shown = getComputedStyle(page.getByRole("button", { name: "Shown" }).element());
  const hidden = getComputedStyle(page.getByText("Hidden").element());
  expect([shown.outlineStyle, shown.outlineWidth, shown.outlineColor]).toEqual([
    "solid",
    "2px",
    system.outlineColor,
  ]);
  expect(hidden.color).toBe(system.color);
});

test("the colours that fail WCAG 2.2 are the game's (section 5.3, an owner choice)", () => {
  expect(
    ["--w3-text-filter-off", "--w3-title-failed", "--w3-text-second-line"].map((name) =>
      root().getPropertyValue(name).trim(),
    ),
  ).toEqual(["#bf1f1f", "#9c1509", "#7f7f7f"]);
});
