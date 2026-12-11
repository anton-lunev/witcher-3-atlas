import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { Button } from "../../src/components/ui/button.tsx";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import "../../src/index.css";
import { TEXT_BUTTON } from "../../src/ui/classes.ts";
import { DOOR, openRegion, prepare } from "../agent/fixture.ts";
import { fill } from "../browser.ts";
import { card, field, levelButton, pinFilter, restoreUrl } from "../open-app.ts";
import { Q1 } from "../quests/data.ts";
import {
  composite,
  hex,
  layerOf,
  layersOf,
  parse,
  ratio,
  textElement,
  textRequirement,
  transitionsDone,
  type Colour,
  type Layer,
} from "./paint.ts";

// docs/ui.md section 5.2: what lies under the map's translucent panels, darkest and lightest.
const BASES = [hex("#000000"), hex("#c9b48a")] as const;
const HINT_BASES = [hex("#000000"), hex("#ffffff")] as const;
const NOTHING: Colour = { r: 0, g: 0, b: 0, a: 0 };

// Pairs that miss their requirement and are recorded instead, as the lower of the two ratios:
// docs/ui.md section 5.3, and the disabled label, which WCAG exempts (section 5.2).
const KNOWN: Readonly<Record<string, number>> = {
  "text button label, disabled": 2.63,
  "checkbox edge, not checked": 2.24,
  "focus outline over the map": 1.06,
};

beforeEach(prepare);
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(414, 896);
});

// A dialog lies over its backdrop, which lies over the page.
const belowOf = (element: Element): Array<Layer> => {
  const backdrop = document.querySelector('[data-slot="dialog-backdrop"]');
  return element.closest('[role="dialog"]') === null || backdrop === null
    ? []
    : [layerOf(backdrop)];
};

const expectPair = (
  pair: string,
  required: number,
  paint: (base: Colour) => readonly [Colour, Colour],
  bases: ReadonlyArray<Colour> = BASES,
): void => {
  const lowest = Math.min(...bases.map((base) => ratio(...paint(base))));
  const known = KNOWN[pair];
  if (known === undefined) expect.soft(lowest, pair).toBeGreaterThanOrEqual(required);
  else expect.soft(Math.abs(lowest - known), `${pair}: ${lowest}`).toBeLessThanOrEqual(0.05);
};

const expectText = (
  pair: string,
  element: Element,
  colour = getComputedStyle(element).color,
  bases: ReadonlyArray<Colour> = BASES,
) => {
  const layers = layersOf(element);
  const below = belowOf(element);
  expectPair(
    pair,
    textRequirement(element),
    (base) => [
      composite(layers, parse(colour), base, below),
      composite(layers, NOTHING, base, below),
    ],
    bases,
  );
};

// A border, or an outline outside the element, against the element's fill or the surface around it.
const expectEdge = (
  pair: string,
  element: Element,
  edge: string,
  options: {
    readonly outline?: boolean;
    readonly against: "fill" | "around";
    readonly skipOwnOpacity?: boolean;
  },
) => {
  const below = belowOf(element);
  const skipOwnOpacity = options.skipOwnOpacity === true;
  const own = layersOf(element, { skipOwnOpacity });
  const under = options.outline === true ? layersOf(element, { skipOwnFill: true }) : own;
  const next = options.against === "fill" ? own : own.slice(1);
  expectPair(pair, 3, (base) => [
    composite(under, parse(edge), base, below),
    composite(next, NOTHING, base, below),
  ]);
};

const goInsideButton = () => card().getByRole("button", { name: en.feature.goInside });

test("a text button at rest, under the pointer, focused and pressed", async () => {
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}`);
  const button = goInsideButton().element();
  const label = textElement(button, en.feature.goInside);
  expect(button.matches(":hover, :focus, :active")).toBe(false);
  expectText("text button label, rest", label);

  await goInsideButton().hover();
  expect(button.matches(":hover")).toBe(true);
  expectText("text button label, pointer over", label);
  await userEvent.unhover(goInsideButton());
  expect(button.matches(":hover")).toBe(false);

  await userEvent.keyboard("{Shift}");
  if (button instanceof HTMLElement) button.focus();
  expect(button.matches(":focus-visible")).toBe(true);
  expectText("text button label, focused", label);
  const outline = getComputedStyle(button).outlineColor;
  expectEdge("focus outline against the button's fill", button, outline, {
    outline: true,
    against: "fill",
  });
  expectEdge("focus outline against the surface around it", button, outline, {
    outline: true,
    against: "around",
  });

  await userEvent.keyboard("{Space>}");
  expect(button.matches(":active")).toBe(true);
  expectText("text button label, pressed", label);
  await userEvent.keyboard("{/Space}");
});

test("the quest-start card's text Close button at rest, under the pointer and focused", async () => {
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&start=${Q1}`);
  const startCard = page.getByRole("region", { name: en.quests.startCard });
  const close = startCard.getByRole("button", { name: en.feature.close });
  const button = close.element();
  const label = textElement(button, en.feature.close);
  expect(button.matches(":hover, :focus, :active")).toBe(false);
  expectText("start card Close label, rest", label);
  await close.hover();
  expectText("start card Close label, pointer over", label);
  await userEvent.unhover(close);
  await userEvent.keyboard("{Shift}");
  if (button instanceof HTMLElement) button.focus();
  expect(button.matches(":focus-visible")).toBe(true);
  expectText("start card Close label, focused", label);
  expectEdge("start card Close focus outline", button, getComputedStyle(button).outlineColor, {
    outline: true,
    against: "fill",
  });
});

test("the card's X: its focus outline on the title band, and its mark at rest and under the pointer", async () => {
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}`);
  const x = card().getByRole("button", { name: en.feature.close });
  const button = x.element();
  await userEvent.keyboard("{Shift}");
  if (button instanceof HTMLElement) button.focus();
  expect(button.matches(":focus-visible")).toBe(true);
  expect(getComputedStyle(button).outlineStyle).toBe("solid");
  expectEdge(
    "the X's focus outline against its fill",
    button,
    getComputedStyle(button).outlineColor,
    {
      outline: true,
      against: "fill",
    },
  );
  expectEdge(
    "the X's focus outline against the title band",
    button,
    getComputedStyle(button).outlineColor,
    {
      outline: true,
      against: "around",
    },
  );
});

test("the shortcut opener's focus outline, which lies on the map", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  const opener = page.getByRole("button", { name: en.shortcuts.open }).element();
  await userEvent.keyboard("{Shift}");
  if (opener instanceof HTMLElement) opener.focus();
  expect(opener.matches(":focus-visible")).toBe(true);
  expect(getComputedStyle(opener).outlineStyle).toBe("solid");
  expectEdge("focus outline over the map", opener, getComputedStyle(opener).outlineColor, {
    outline: true,
    against: "around",
  });
});

test("the level picker's pressed and resting floor numbers", async () => {
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}&floor=house.1`);
  const ground = levelButton(fill(en.interior.levelGround, { number: 1 }));
  const upstairs = levelButton(fill(en.interior.levelAbove, { number: 2 }));
  await expect.element(ground).toHaveAttribute("aria-pressed", "true");
  expectText("level button number, aria-pressed", textElement(ground.element(), "1"));
  expectText("level button number, at rest", textElement(upstairs.element(), "2"));
});

test("a disabled text button", async () => {
  await render(
    <Button className={TEXT_BUTTON} disabled>
      {en.feature.close}
    </Button>,
  );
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
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  const exploration = pinFilter("Entrance", "Entrance");
  const label = () => textElement(exploration.element(), "Entrance");
  expectText("legend label, shown row", label());
  await exploration.click();
  await expect.element(exploration).toHaveAttribute("aria-pressed", "false");
  expectText("legend label, hidden row", label());
});

test("the search text and its placeholder", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  const input = field().element();
  expectText("search placeholder", input, getComputedStyle(input, "::placeholder").color);
  await field().fill("zzz");
  expectText("search text", input);
});

test("the map hint labels stay readable over black and white tiles", async () => {
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}`);
  const hints = page.getByTestId("shortcut-hints");
  await expect.element(hints).toBeVisible();
  const { search, close, help, quests } = en.shortcuts.hints;
  for (const label of [search, close, help, quests]) {
    const text = hints.getByText(label, { exact: true }).element();
    expectText(`map hint: ${label}`, text, undefined, HINT_BASES);
  }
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

test("the checkbox's edge, checked and not", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  await page.getByRole("button", { name: en.shortcuts.open }).click();
  await expect.element(page.getByRole("dialog", { name: en.shortcuts.heading })).toBeVisible();

  const box = page.getByRole("checkbox", { name: en.shortcuts.singleKeys });
  await expect.element(box).toBeChecked();
  // Measured as it shows while the game's check art loads: the art covers it afterwards.
  const edge = () => getComputedStyle(box.element()).borderTopColor;
  expectEdge("checkbox edge, checked", box.element(), edge(), {
    against: "around",
    skipOwnOpacity: true,
  });
  await box.click();
  await expect.element(box).not.toBeChecked();
  await transitionsDone(box.element());
  expectEdge("checkbox edge, not checked", box.element(), edge(), {
    against: "around",
    skipOwnOpacity: true,
  });
});
