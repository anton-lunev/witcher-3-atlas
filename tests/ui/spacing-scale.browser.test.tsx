/// <reference types="@vitest/browser-playwright" />
import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { prepare } from "../agent/fixture.ts";
import { fill, quiet, serve } from "../browser.ts";
import { BESTIARY_BROWSER_FILES } from "../monsters/browser-fixture.ts";
import { openApp, restoreUrl } from "../open-app.ts";

// The scale in docs/ui.md §9.6, measured on the real panels to 0.5 px.
const CONTROL = 40;
const INSET = 8;
const TOOLS = 6;
const BLOCK = 10;
const RULE = 4;
const CAP_HEIGHT = 0.707;
const CONTENT = "h2, h3, p.w3-type-counter, ul";

beforeEach(async () => {
  await prepare();
  serve(BESTIARY_BROWSER_FILES);
});
afterEach(() => restoreUrl());

const box = (element: Element) => element.getBoundingClientRect();
const near = (actual: number, expected: number, label: string) =>
  expect(
    Math.abs(actual - expected),
    `${label}: ${actual} px, not ${expected} px`,
  ).toBeLessThanOrEqual(0.5);

const openTab = async (name: string): Promise<HTMLElement> => {
  const tab = page.getByRole("tab", { name });
  await expect.element(tab).toBeVisible();
  if (tab.element().getAttribute("aria-selected") !== "true") await tab.click();
  await expect.element(tab).toHaveAttribute("aria-selected", "true");
  await quiet();
  await document.fonts.ready;
  const panel = document.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden])');
  if (panel === null) throw new Error(`the ${name} panel is not open`);
  // The Items and Bestiary tabs load their lists after the tab opens.
  await expect.poll(() => tops(panel, -Infinity).length).toBeGreaterThan(0);
  await expect.poll(() => toolsOf(panel).length).toBeGreaterThan(1);
  return panel;
};

const tops = (panel: HTMLElement, from: number) =>
  [...panel.querySelectorAll(CONTENT)]
    .map((element) => box(element))
    .filter((bounds) => bounds.height > 0 && bounds.top >= from)
    .map((bounds) => bounds.top);

// A panel's tools are the controls above its first heading, count line or list.
const toolsOf = (panel: HTMLElement): ReadonlyArray<HTMLElement> => {
  const end = Math.min(Infinity, ...tops(panel, -Infinity));
  const tool = ".w3-control-size, .w3-frame-input, [role='radiogroup']";
  return [...panel.querySelectorAll<HTMLElement>(tool)].filter((element) => {
    const bounds = box(element);
    return bounds.height > 0 && bounds.top < end && element.parentElement?.closest(tool) === null;
  });
};

const rowsOf = (controls: ReadonlyArray<HTMLElement>) => {
  const rows = new Map<number, Array<HTMLElement>>();
  for (const control of controls) {
    const top = Math.round(box(control).top);
    rows.set(top, [...(rows.get(top) ?? []), control]);
  }
  return [...rows.entries()]
    .toSorted(([a], [b]) => a - b)
    .map(([, row]) => row.toSorted((a, b) => box(a).left - box(b).left));
};

// How far a label's caps sit from its control's middle; a zero-size inline block marks the
// baseline, and the wrapper keeps it in the text's line box when the control is a flex container.
const capsOffset = (control: HTMLElement): number | undefined => {
  const walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      (node.textContent ?? "").trim() === "" ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_ACCEPT,
  });
  const text = walker.nextNode();
  const parent = text?.parentElement;
  if (text === null || parent === null || parent === undefined) return undefined;
  const wrapper = document.createElement("span");
  const probe = document.createElement("span");
  probe.style.cssText = "display:inline-block;width:0;height:0";
  parent.insertBefore(wrapper, text);
  wrapper.append(probe, text);
  const baseline = box(probe).bottom;
  parent.insertBefore(text, wrapper);
  wrapper.remove();
  const size = Number.parseFloat(getComputedStyle(parent).fontSize);
  const bounds = box(control);
  return baseline - (CAP_HEIGHT * size) / 2 - (bounds.top + bounds.height / 2);
};

// A rule in the Filters tab stands 4 px from the blocks on either side, the room around a header.
const ruledBetween = (panel: HTMLElement, bottom: number, top: number) =>
  [...panel.querySelectorAll(".border-b")].some((rule) => {
    const edge = box(rule).bottom;
    return edge > bottom && edge <= top;
  });

const TABS = [
  en.filters.heading,
  en.quests.heading,
  en.gwent.checklist.heading,
  en.items.browse.tab,
  en.monster.browse.tab,
];

test.each(TABS)(
  "the %s tab's tools are 40 px tall, 8 px in from the panel, 6 px apart with their caps on the middle, and the content one block gap below",
  async (name) => {
    await page.viewport(1440, 900);
    await openApp("/fixture-land");
    const panel = await openTab(name);
    const outer = box(panel);
    const tools = toolsOf(panel);
    expect(tools.length).toBeGreaterThan(1);
    for (const tool of tools) near(box(tool).height, CONTROL, `${tool.textContent} height`);
    near(Math.min(...tools.map((tool) => box(tool).left)) - outer.left, INSET, "left inset");
    near(outer.right - Math.max(...tools.map((tool) => box(tool).right)), INSET, "right inset");
    const rows = rowsOf(tools);
    rows.slice(1).forEach((row, index) => {
      const bottom = Math.max(...(rows[index] ?? []).map((tool) => box(tool).bottom));
      const top = box(row[0] ?? panel).top;
      const gap = ruledBetween(panel, bottom, top) ? 2 * RULE + 1 : TOOLS;
      near(top - bottom, gap, `gap above ${row[0]?.textContent}`);
    });
    for (const row of rows) {
      row.slice(1).forEach((tool, index) => {
        const before = box(row[index] ?? tool).right;
        near(box(tool).left - before, TOOLS, `gap before ${tool.textContent}`);
      });
      for (const tool of row) {
        const offset = capsOffset(tool);
        if (offset !== undefined) near(offset, 0, `${tool.textContent} caps from the middle`);
      }
    }
    const last = Math.max(...tools.map((tool) => box(tool).bottom));
    const next = Math.min(...tops(panel, last));
    near(next - last, ruledBetween(panel, last, next) ? 2 * RULE + 1 : BLOCK, "tools to content");
  },
);

test("every tab's first tool sits one inset below the panel's top", async () => {
  await page.viewport(1440, 900);
  await openApp("/fixture-land");
  for (const name of TABS.slice(1)) {
    const panel = await openTab(name);
    const first = toolsOf(panel)[0];
    expect(first, name).toBeDefined();
    near(box(first ?? panel).top - box(panel).top, INSET, `${name} top inset`);
  }
});

test("a count line stands one block gap under its tools, at one size and colour in every tab", async () => {
  await page.viewport(1440, 900);
  await openApp("/fixture-land");
  const looks = new Set<string>();
  for (const name of [en.gwent.checklist.heading, en.items.browse.tab, en.monster.browse.tab]) {
    const panel = await openTab(name);
    const count = panel.querySelector<HTMLElement>("p.w3-type-counter");
    expect(count, name).not.toBeNull();
    if (count === null) continue;
    const style = getComputedStyle(count);
    looks.add(`${style.fontSize} ${style.fontWeight} ${style.color}`);
    const top = box(count).top;
    const above = toolsOf(panel)
      .map((tool) => box(tool).bottom)
      .filter((bottom) => bottom <= top);
    near(top - Math.max(...above), BLOCK, `${name} tools to count`);
  }
  expect([...looks]).toHaveLength(1);
});

const controlsShown = (root: ParentNode) =>
  [...root.querySelectorAll<HTMLElement>(".w3-control-size")].filter(
    (element) => box(element).height > 0,
  );

const expectControls = (root: ParentNode, surface: string) => {
  const controls = controlsShown(root);
  expect(controls.length, surface).toBeGreaterThan(0);
  for (const control of controls) {
    const label = `${surface}: ${control.textContent}`;
    near(box(control).height, CONTROL, `${label} height`);
    const offset = capsOffset(control);
    if (offset !== undefined) near(offset, 0, `${label} caps from the middle`);
  }
};

test("an item view's controls are 40 px tall with their caps on the middle", async () => {
  await page.viewport(1440, 900);
  await openApp("/fixture-land?item=9000901");
  const heading = fill(en.items.heading, { name: "Fixture Lute Card" });
  await expect.element(page.getByRole("heading", { name: heading })).toBeVisible();
  await quiet();
  await document.fonts.ready;
  expectControls(document, "item view");
});

test.each([
  [en.progress.settings, en.progress.title],
  [en.shortcuts.open, en.shortcuts.heading],
])("the %s dialog's controls are 40 px tall with their caps on the middle", async (open, title) => {
  await page.viewport(1440, 900);
  await openApp("/fixture-land");
  await page.getByRole("button", { name: open }).click();
  const dialog = page.getByRole("dialog", { name: title });
  await expect.element(dialog).toBeVisible();
  await quiet();
  await document.fonts.ready;
  expectControls(dialog.element(), title);
});
