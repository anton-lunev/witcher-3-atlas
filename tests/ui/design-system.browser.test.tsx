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
import { ActionRow } from "../../src/ui/ActionRow.tsx";
import { CheckControl } from "../../src/ui/CheckControl.tsx";
import { SECTION_HEADING, SUB_COUNTER, SUB_TEXT } from "../../src/ui/classes.ts";
import { GameUiContext } from "../../src/ui/gameUi.tsx";
import { RegionName } from "../../src/ui/RegionName.tsx";
import { FilterRow } from "../../src/ui/FilterRow.tsx";
import { TypeMark } from "../../src/ui/TypeMark.tsx";
import { gameSymbols } from "../browser.ts";
import { transitionsDone } from "../contrast/paint.ts";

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
    "rgb(0, 0, 0)",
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

test("section headings and sub counters scale together, plain sub text inherits its size", async () => {
  await render(
    <div className="w3-type-row">
      <h3 data-testid="section" className={SECTION_HEADING}>
        {LABEL}
      </h3>
      <span data-testid="sub" className={SUB_TEXT}>
        {LABEL}
      </span>
      <span data-testid="counter" className={SUB_COUNTER}>
        {LABEL}
      </span>
    </div>,
  );
  const role = (id: string) => {
    const style = getComputedStyle(page.getByTestId(id).element());
    return [style.fontSize, style.color];
  };
  for (const [width, counter, row] of [
    [1440, "20px", "22px"],
    [390, "16px", "17.6px"],
  ] as const) {
    await page.viewport(width, 844);
    expect(role("section")).toEqual([counter, "rgb(255, 255, 255)"]);
    expect(role("sub")).toEqual([row, "rgb(157, 155, 153)"]);
    expect(role("counter")).toEqual([counter, "rgb(157, 155, 153)"]);
  }
});

test.each([
  ["quest", "14px", "2px", "normal"],
  ["level", "15px", "3px", "2px"],
] as const)(
  "the %s mark keeps its type, insets and gap inside the 18 px frame",
  async (size, font, inset, gap) => {
    await render(<TypeMark size={size}>{LABEL}</TypeMark>);
    const mark = getComputedStyle(page.getByText(LABEL).element());
    expect([mark.height, mark.fontSize, mark.paddingInline, mark.columnGap]).toEqual([
      "18px",
      font,
      inset,
      gap,
    ]);
    if (size === "quest") expect(mark.minWidth).toBe("18px");
  },
);

test("a text button: solid panel fill, the 20 px sentence-case control label, square, 40 px tall; #ede0ce under the pointer, #635f5e disabled (sections 9.6, 12)", async () => {
  await render(
    <>
      <Button>{LABEL}</Button>
      <Button disabled>{LABEL}</Button>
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
  ]).toEqual(["rgb(14, 13, 12)", "rgb(235, 227, 217)", "20px", "none", "0px", "pointer"]);
  expect(active!.getBoundingClientRect().height).toBe(40);
  expect([style.flexShrink, style.gap]).toEqual(["0", "6px"]);
  expect(getComputedStyle(disabled!).color).toBe("rgb(99, 95, 94)");
  await userEvent.hover(active!);
  await expect.poll(() => getComputedStyle(active!).color).toBe("rgb(237, 224, 206)");
});

test.each(["frame", "action", "guide", "toolbar", "header", "tile", "corner"] as const)(
  "a disabled %s button stays under the pointer for its title",
  async (variant) => {
    await render(
      <Button variant={variant} disabled title={LABEL}>
        {LABEL}
      </Button>,
    );
    const button = page.getByRole("button").element();
    expect(getComputedStyle(button).pointerEvents).toBe("auto");
    const { x, y, width, height } = button.getBoundingClientRect();
    expect(document.elementFromPoint(x + width / 2, y + height / 2)).toBe(button);
  },
);

test.each([
  ["header", 44, "rgba(0, 0, 0, 0)", "none"],
  ["tile", 48, "rgb(14, 13, 12)", '""'],
  ["corner", 40, "rgb(14, 13, 12)", "none"],
] as const)(
  "a %s icon button is %i px square with its icon in the middle; only the tile is framed (sections 6.8, 9.6)",
  async (variant, size, fill, frame) => {
    await render(
      <Button variant={variant} aria-label={LABEL}>
        <svg data-testid="icon" className="size-5" />
      </Button>,
    );
    const button = page.getByRole("button").element();
    const box = button.getBoundingClientRect();
    const icon = page.getByTestId("icon").element().getBoundingClientRect();
    expect([box.width, box.height]).toEqual([size, size]);
    expect([icon.left - box.left, icon.top - box.top]).toEqual([(size - 20) / 2, (size - 20) / 2]);
    expect(getComputedStyle(button).backgroundColor).toBe(fill);
    expect(getComputedStyle(button, "::before").content).toBe(frame);
  },
);

// Box start and box-to-label gap from the label's outer edge; legend, dialog and dense keep their own (docs/ui.md §9.6).
test.each([
  ["tool", "default", 11, 8, 40],
  ["legend", "default", 8, 2, 40],
  ["layer", "default", 10, 8, 40],
  ["dialog", "default", 11, 11, 40],
  ["action", "default", 11, 8, 40],
  ["action", "compact", 9, 8, 40],
  ["dense", "default", 6, null, 35],
] as const)(
  "a %s %s check control puts its box %i px in and its label %s px after it, %i px tall",
  async (variant, size, start, gap, height) => {
    await render(
      <CheckControl
        variant={variant}
        size={size}
        label={LABEL}
        {...(gap === null ? {} : { text: LABEL })}
        checked={false}
        onChange={() => undefined}
      />,
    );
    const control = page.getByRole("checkbox").element().closest("label");
    const box = control?.querySelector("span:has(> [role=checkbox])");
    if (control === null || control === undefined || box === null || box === undefined)
      throw new Error("no check control");
    const outer = control.getBoundingClientRect();
    const inner = box.getBoundingClientRect();
    expect(Math.abs(inner.left - outer.left - start)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(outer.height - height)).toBeLessThanOrEqual(0.5);
    if (gap === null) return;
    const range = document.createRange();
    range.selectNodeContents(page.getByText(LABEL).element());
    expect(Math.abs(range.getBoundingClientRect().left - inner.right - gap)).toBeLessThanOrEqual(
      0.5,
    );
  },
);

test.each(["tool", "legend", "dialog", "action", "dense"] as const)(
  "forced colours hide a focused %s check control's frame for the box's own outline",
  async (variant) => {
    await render(
      <GameUiContext value={gameSymbols({ checkOn: [12, 12], checkOff: [16, 16] })}>
        <CheckControl
          variant={variant}
          label={LABEL}
          text={variant === "dense" ? undefined : LABEL}
          checked={false}
          onChange={() => undefined}
        />
      </GameUiContext>,
    );
    await userEvent.tab();
    const box = page.getByRole("checkbox", { name: LABEL }).element();
    expect(box).toHaveFocus();
    const control = box.closest("label");
    if (control === null) throw new Error("no check control");
    expect(getComputedStyle(control, "::after").visibility).toBe("visible");
    expect(getComputedStyle(box).outlineStyle).toBe("none");
    await cdp().send("Emulation.setEmulatedMedia", {
      features: [{ name: "forced-colors", value: "active" }],
    });
    expect(getComputedStyle(control, "::after").visibility).toBe("hidden");
    const style = getComputedStyle(box);
    expect([style.outlineStyle, style.outlineWidth, style.outlineOffset]).toEqual([
      "solid",
      "2px",
      "2px",
    ]);
  },
);

test("a selectable header icon fills the row and brightens for the current card", async () => {
  await render(
    <div className="flex h-16">
      <Button variant="header" iconStyle="selectable" aria-label={LABEL} />
      <Button
        variant="header"
        iconStyle="selectable"
        aria-current="true"
        aria-label={`current ${LABEL}`}
      />
    </div>,
  );
  const [idle, current] = page.getByRole("button").elements();
  expect(idle!.getBoundingClientRect()).toMatchObject({ width: 44, height: 64 });
  expect(getComputedStyle(idle!).color).toBe("rgb(160, 137, 104)");
  expect(getComputedStyle(current!).color).toBe("rgb(237, 224, 206)");
});

test("a focusable disabled button keeps its disabled colours on hover", async () => {
  await render(
    <Button disabled focusableWhenDisabled>
      {LABEL}
    </Button>,
  );
  const held = page.getByRole("button").element();
  expect(held.getAttribute("aria-disabled")).toBe("true");
  await userEvent.tab();
  expect(held).toHaveFocus();
  await userEvent.hover(held);
  await transitionsDone(held);
  const style = getComputedStyle(held);
  expect([style.color, style.backgroundColor, style.cursor]).toEqual([
    "rgb(99, 95, 94)",
    "rgb(14, 13, 12)",
    "default",
  ]);
});

test.each(["card", "view", "dialog"] as const)(
  "a %s row stretches a single-line action beside a two-line action (section 9.6)",
  async (placement) => {
    await render(
      <ActionRow placement={placement}>
        <Button>{LABEL}</Button>
        <Button>
          <span>
            {LABEL}
            <br />
            {LABEL}
          </span>
        </Button>
      </ActionRow>,
    );
    const [short, tall] = page
      .getByRole("button")
      .elements()
      .map((button) => button.getBoundingClientRect());
    expect(tall!.height).toBeGreaterThan(40);
    expect(short!.height).toBeCloseTo(tall!.height, 0);
    expect(tall!.left - short!.right).toBeCloseTo(10, 0);
  },
);

test("an action fills its column with its label at the start (section 9.6)", async () => {
  await render(
    <div className="grid w-80 justify-items-start">
      <Button variant="action">{LABEL}</Button>
    </div>,
  );
  const action = page.getByRole("button").element();
  const style = getComputedStyle(action);
  expect([style.justifyContent, style.textAlign, style.paddingInlineStart]).toEqual([
    "normal",
    "start",
    "10px",
  ]);
  expect(action.getBoundingClientRect()).toMatchObject({ width: 320, height: 40 });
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

test("the region name keeps the region box's baseline, 31.51 px down; a text button has its caps on its middle (sections 6.7, 9.6)", async () => {
  await render(
    <>
      <Button>{LABEL}</Button>
      <RegionName name="Velen" />
    </>,
  );
  await document.fonts.ready;
  const button = baselineBelowTop(page.getByRole("button").element());
  const heading = baselineBelowTop(page.getByRole("heading").element());
  expect(Math.abs(heading - 31.51)).toBeLessThanOrEqual(2);
  // Cap height 0.707 of the 20 px label (docs/ui.md §3.3): the caps' middle 20 px down the 40 px box.
  expect(Math.abs(button - 0.707 * 20 * 0.5 - 20)).toBeLessThanOrEqual(0.5);
});

test("forced colours keep the keyboard outline outside the frame of a focusable disabled button", async () => {
  await cdp().send("Emulation.setEmulatedMedia", {
    features: [{ name: "forced-colors", value: "active" }],
  });
  await render(
    <Button disabled focusableWhenDisabled>
      {LABEL}
    </Button>,
  );
  await userEvent.tab();
  const style = getComputedStyle(page.getByRole("button").element());
  expect([style.outlineStyle, style.outlineWidth, style.outlineOffset]).toEqual([
    "solid",
    "2px",
    "2px",
  ]);
});

test("keyboard focus is a 2 px #ff9900 outline 2 px out (section 10)", async () => {
  await render(<Button>{LABEL}</Button>);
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

test("a selected row shows the map selection frame steadily, without a pulse (owner, 2026-12-11)", async () => {
  await render(
    <div className="w3-sel-map" aria-selected="true" data-testid="row">
      {LABEL}
    </div>,
  );
  const after = getComputedStyle(page.getByTestId("row").element(), "::after");
  expect([after.visibility, after.animationName, after.opacity]).toEqual(["visible", "none", "1"]);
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
    ["--w3-title-failed", "--w3-text-second-line"].map((name) =>
      root().getPropertyValue(name).trim(),
    ),
  ).toEqual(["#9c1509", "#7f7f7f"]);
});
