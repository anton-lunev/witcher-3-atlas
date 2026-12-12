/// <reference types="@vitest/browser-playwright" />
import { createRef } from "react";
import { afterEach, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import { Disclosure, DisclosurePanel, DisclosureTrigger } from "../../src/ui/Disclosure.tsx";

afterEach(async () => {
  await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false, maxTouchPoints: 1 });
});

const near = (actual: number, expected: number, label: string) =>
  expect(
    Math.abs(actual - expected),
    `${label}: ${actual} px, not ${expected} px`,
  ).toBeLessThanOrEqual(0.5);

const VARIANTS = ["action", "toolbar", "row", "group", "card"] as const;

const renderAll = () =>
  render(
    <div className="grid w-100 gap-2">
      {VARIANTS.map((variant) => (
        <Disclosure key={variant}>
          <DisclosureTrigger variant={variant}>
            {variant === "card" ? <span className="h-13 w-9" /> : null}
            {variant}
          </DisclosureTrigger>
          <DisclosurePanel>{`${variant} panel`}</DisclosurePanel>
        </Disclosure>
      ))}
    </div>,
  );

const trigger = (name: string) => page.getByRole("button", { name, exact: true }).element();

test("each trigger keeps its height and side insets, and the arrow sits at the end inset", async () => {
  await renderAll();
  const expected = {
    action: { height: 40, start: 10, end: 10, arrow: 11 },
    toolbar: { height: 40, start: 6, end: 6, arrow: 7 },
    row: { height: 40, start: 4, end: 4, arrow: 4 },
    group: { height: 40, start: 48, end: 4, arrow: 4 },
    card: { height: 56, start: 4, end: 4, arrow: 4 },
  } as const;
  for (const variant of VARIANTS) {
    const element = trigger(variant);
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    near(box.height, expected[variant].height, `${variant} height`);
    if (variant === "card" || variant === "row" || variant === "group") {
      near(parseFloat(style.columnGap), 8, `${variant} gap`);
      near(parseFloat(style.paddingBlockStart), 2, `${variant} top`);
      near(parseFloat(style.paddingBlockEnd), 2, `${variant} bottom`);
    }
    near(parseFloat(style.paddingInlineStart), expected[variant].start, `${variant} start`);
    near(parseFloat(style.paddingInlineEnd), expected[variant].end, `${variant} end`);
    const arrow = element.querySelector(":scope > [aria-hidden=true]:last-child");
    if (arrow === null) throw new Error(`${variant} has no arrow`);
    near(
      box.right - arrow.getBoundingClientRect().right,
      expected[variant].arrow,
      `${variant} arrow`,
    );
    expect(style.transitionProperty, variant).toContain("background-color");
  }
});

test("on a touch screen the framed and row triggers grow to 44 px", async () => {
  await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  await renderAll();
  for (const variant of ["action", "toolbar", "row", "group"] as const)
    near(trigger(variant).getBoundingClientRect().height, 44, `${variant} touch height`);
});

test("the trigger names its panel, opens with Enter and Space, and takes a ref", async () => {
  const ref = createRef<HTMLButtonElement>();
  await render(
    <Disclosure>
      <DisclosureTrigger ref={ref}>Details</DisclosureTrigger>
      <DisclosurePanel>Inside</DisclosurePanel>
    </Disclosure>,
  );
  const button = page.getByRole("button", { name: "Details" });
  expect(ref.current).toBe(button.element());
  await expect.element(button).toHaveAttribute("aria-expanded", "false");
  const arrow = button.element().querySelector("svg")!;
  expect(getComputedStyle(arrow).rotate).toBe("none");
  await expect.element(page.getByText("Inside")).not.toBeInTheDocument();
  ref.current?.focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(button).toHaveAttribute("aria-expanded", "true");
  expect(getComputedStyle(arrow).rotate).toBe("90deg");
  const panel = document.getElementById(button.element().getAttribute("aria-controls") ?? "");
  expect(panel?.textContent).toBe("Inside");
  await userEvent.keyboard(" ");
  await expect.element(button).toHaveAttribute("aria-expanded", "false");
  await expect.element(page.getByText("Inside")).not.toBeInTheDocument();
});
