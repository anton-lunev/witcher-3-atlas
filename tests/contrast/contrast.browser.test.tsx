import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { Button } from "../../src/components/ui/button.tsx";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import "../../src/index.css";
import { DOOR, openRegion, prepare } from "../agent/fixture.ts";
import { fill } from "../browser.ts";
import { card, field, levelButton, pinFilter, restoreUrl } from "../open-app.ts";
import { Q1 } from "../quests/data.ts";
import {
  composite,
  hex,
  TRANSPARENT,
  token,
  layersOf,
  parse,
  ratio,
  textElement,
  textRequirement,
  transitionsDone,
  type Colour,
} from "./paint.ts";

// docs/ui.md section 5.2: what lies under the map's translucent panels, darkest and lightest.
const BASES = [hex("#000000"), hex("#c9b48a")] as const;
beforeEach(prepare);
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(414, 896);
});

const lowestRatio = (paint: (base: Colour) => readonly [Colour, Colour]) =>
  Math.min(...BASES.map((base) => ratio(...paint(base))));

const expectText = (pair: string, element: Element, colour = getComputedStyle(element).color) => {
  const layers = layersOf(element);
  const lowest = lowestRatio((base) => [
    composite(layers, parse(colour), base),
    composite(layers, TRANSPARENT, base),
  ]);
  if (element.matches(":disabled")) {
    // Disabled text is exempt from WCAG AA, see docs/ui.md §5.2.
    expect.soft(Math.abs(lowest - 3.08), pair).toBeLessThanOrEqual(0.05);
  } else {
    expect.soft(lowest, pair).toBeGreaterThanOrEqual(textRequirement(element));
  }
};

const focus = async (element: Element) => {
  await userEvent.keyboard("{Shift}");
  if (element instanceof HTMLElement) element.focus();
  expect(element.matches(":focus-visible")).toBe(true);
  const style = getComputedStyle(element);
  expect(style.outlineStyle).toBe("solid");
  return style;
};

const expectFocusOutline = async (element: Element) => {
  const outline = parse((await focus(element)).outlineColor);
  const layers = layersOf(element);
  const around = layers.slice(1);
  // The outline sits outside the fill but still takes the button's opacity.
  const under = [{ ...layers[0]!, fill: TRANSPARENT }, ...around];
  for (const [name, surface] of [
    ["fill", layers],
    ["surroundings", around],
  ] as const) {
    const contrast = lowestRatio((base) => [
      composite(under, outline, base),
      composite(surface, TRANSPARENT, base),
    ]);
    expect.soft(contrast, `focus outline against ${name}`).toBeGreaterThanOrEqual(3);
  }
};

const REGION = "/fixture-land?x=-100&y=-150&res=0.5";
const goInsideButton = () => card().getByRole("button", { name: en.feature.goInside });

test("a text button at rest, under the pointer, focused and pressed", async () => {
  await openRegion(`${REGION}&sel=${DOOR}`);
  const button = goInsideButton().element();
  const label = textElement(button, en.feature.goInside);
  expect(button.matches(":hover, :focus, :active")).toBe(false);
  expectText("text button label, rest", label);

  await goInsideButton().hover();
  expect(button.matches(":hover")).toBe(true);
  expectText("text button label, pointer over", label);
  await userEvent.unhover(goInsideButton());
  expect(button.matches(":hover")).toBe(false);

  await expectFocusOutline(button);
  expectText("text button label, focused", label);

  await userEvent.keyboard("{Space>}");
  expect(button.matches(":active")).toBe(true);
  expectText("text button label, pressed", label);
  await userEvent.keyboard("{/Space}");
});

test.each([
  [en.quests.startCard, `start=${Q1}`],
  [en.feature.card, `sel=${DOOR}`],
])(
  "the close button on %s has a visible focus outline against its fill and header",
  async (name, query) => {
    await openRegion(`${REGION}&${query}`);
    const close = page
      .getByRole("region", { name })
      .getByRole("button", { name: en.feature.close });
    await expectFocusOutline(close.element());
  },
);

test("the shortcut opener's focus outline, which lies on the map", async () => {
  await openRegion(REGION);
  const opener = page.getByRole("button", { name: en.shortcuts.open }).element();
  const style = await focus(opener);
  expect(style.boxShadow).toBe("rgb(0, 0, 0) 0px 0px 0px 2px");
  expect(ratio(parse(style.outlineColor), hex("#000000"))).toBeGreaterThanOrEqual(3);
});

test("the level picker's pressed and resting floor numbers", async () => {
  await openRegion(`${REGION}&sel=${DOOR}&floor=house.1`);
  const ground = levelButton(fill(en.interior.levelGround, { number: 1 }));
  const upstairs = levelButton(fill(en.interior.levelAbove, { number: 2 }));
  await expect.element(ground).toHaveAttribute("aria-pressed", "true");
  expectText("level button number, aria-pressed", textElement(ground.element(), "1"));
  expectText("level button number, at rest", textElement(upstairs.element(), "2"));
});

test("a disabled text button", async () => {
  await render(<Button disabled>{en.feature.close}</Button>);
  const button = page.getByRole("button", { name: en.feature.close });
  await expect.element(button).toBeDisabled();
  const element = button.element();
  expectText("text button label, disabled", element);
  const fill = () => getComputedStyle(element).backgroundColor;
  const rest = fill();
  // Let the pointer reach the disabled button to exercise its own :hover rule.
  element.style.pointerEvents = "auto";
  await button.hover();
  expect(element.matches(":hover")).toBe(true);
  await transitionsDone(element);
  expect(fill()).toBe(rest);
});

test("a shown and a hidden legend row", async () => {
  await openRegion(REGION);
  const exploration = pinFilter("Entrance", "Entrance");
  const label = () => textElement(exploration.element(), "Entrance");
  expectText("legend label, shown row", label());
  await exploration.click();
  await expect.element(exploration).toHaveAttribute("aria-pressed", "false");
  expectText("legend label, hidden row", label());
});

test("the search text and its placeholder", async () => {
  await openRegion(REGION);
  const input = field().element();
  expectText("search placeholder", input, getComputedStyle(input, "::placeholder").color);
  await field().fill("zzz");
  expectText("search text", input);
});

test("the tracker's rows, the greyed and the highlighted objective", async () => {
  await openRegion(`/fixture-land?quest=${Q1}`);
  const tracker = page.getByRole("region", { name: en.quests.tracker });
  await expect.element(tracker).toBeVisible();
  const objective = "Read the notice at the crossing.";
  expectText("tracker objective, greyed", textElement(tracker.element(), objective));
  await tracker.getByRole("button", { name: objective }).click();
  await expect
    .element(tracker.getByRole("button", { name: objective }))
    .toHaveAttribute("aria-current", "true");
  expectText("tracker objective, highlighted", textElement(tracker.element(), objective));
});

// The title is painted over the game's header bitmap, which computed styles cannot see and the
// fixture does not have: docs/ui.md section 5.3 lists it as not measurable from CSS.
test.todo("the dialog title against the header bitmap under it");

test("an unchecked checkbox's edge is the panel frame colour", async () => {
  await openRegion(REGION);
  await page.getByRole("button", { name: en.shortcuts.open }).click();
  await expect.element(page.getByRole("dialog", { name: en.shortcuts.heading })).toBeVisible();

  const box = page.getByRole("checkbox", { name: en.shortcuts.singleKeys });
  await expect.element(box).toBeChecked();
  await box.click();
  await expect.element(box).not.toBeChecked();
  await transitionsDone(box.element());
  expect(getComputedStyle(box.element()).borderTopColor).toBe(token("frame"));
});
