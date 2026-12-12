import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import type { SearchFile } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { SavePicker } from "../../src/saves/SavePicker.tsx";
import { openRegion, prepare } from "../agent/fixture.ts";
import { fill, serve } from "../browser.ts";
import { BESTIARY_BROWSER_FILES } from "../monsters/browser-fixture.ts";
import { WOLF, WOLVES } from "../monsters/data.ts";
import { field, openApp, restoreUrl } from "../open-app.ts";
import { parse, ratio, textElement, transitionsDone } from "./paint.ts";

const token = (name: string) => {
  const probe = document.createElement("span");
  probe.style.color = `var(--w3-${name})`;
  document.body.append(probe);
  const value = getComputedStyle(probe).color;
  probe.remove();
  return value;
};

// Chromium keeps the pointer position when Vitest replaces the test iframe.
const restControls = async () => {
  await userEvent.hover(document.documentElement, { position: { x: 2, y: 2 } });
  await Promise.all([...document.querySelectorAll(".w3-control")].map(transitionsDone));
};

const assertControl = (surface: Element, label = surface) => {
  const style = getComputedStyle(surface);
  const colour = getComputedStyle(label).color;
  expect(style.backgroundColor).toBe(token("control-fill"));
  expect(style.borderTopColor).toBe(token("control-edge"));
  expect(style.borderTopWidth).toBe("1px");
  expect(colour).toBe(token("control-text"));
  expect(ratio(parse(colour), parse(style.backgroundColor))).toBeGreaterThanOrEqual(4.5);
  // The edge is the panel frame's colour (owner, 2026-12-11); the frame art and label mark the control.
  expect(style.borderTopColor).toBe(token("frame"));
};

const box = (element: Element) => element.getBoundingClientRect();
const near = (actual: number, expected: number) =>
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(0.5);
const labelX = (element: Element, text: string) => {
  const label = textElement(element, text);
  const node = [...label.childNodes].find((child) => child.textContent?.trim() === text)!;
  const range = document.createRange();
  range.selectNode(node);
  return range.getBoundingClientRect().left;
};

beforeEach(async () => {
  await prepare();
  serve(BESTIARY_BROWSER_FILES);
});

afterEach(() => {
  vi.restoreAllMocks();
  restoreUrl();
});

test("map controls and both browsers use the shared fill, edge and label colour", async () => {
  await openRegion("/fixture-land");
  await restControls();
  assertControl(field().element());
  assertControl(page.getByRole("link", { name: en.nav.worldMap }).element());
  assertControl(page.getByRole("button", { name: /choose another region/ }).element());
  assertControl(page.getByRole("button", { name: en.filters.layers }).element());
  assertControl(page.getByRole("button", { name: en.progress.settings }).element());
  assertControl(page.getByRole("button", { name: en.share.view }).element());
  const overview = page.getByRole("button", { name: en.overview.show }).element();
  expect(getComputedStyle(overview).backgroundColor).toBe(token("control-fill"));
  assertControl(
    page.getByRole("tablist", { name: en.layout.choose }).element().closest(".w3-frame")!,
    page.getByRole("tab", { name: en.items.browse.heading }).element(),
  );

  const checkFields = async (
    textName: string,
    levelName: string,
    choices: ReadonlyArray<string>,
  ) => {
    const input = page.getByRole("searchbox", { name: textName, exact: true });
    await expect.element(input).toBeVisible();
    assertControl(input.element().parentElement!, input.element());
    const level = page.getByRole("textbox", { name: levelName, exact: true }).element();
    assertControl(level.closest(".w3-control")!, level);
    for (const choice of choices) {
      const trigger = page.getByRole("combobox", { name: choice, exact: true });
      await expect.element(trigger).toBeVisible();
      assertControl(trigger.element());
    }
  };

  const items = page.getByRole("tab", { name: en.items.browse.heading });
  await items.click();
  await restControls();
  await checkFields(en.items.browse.filter, en.items.browse.levelFrom, [
    en.items.browse.category,
    en.items.browse.quality,
    en.items.browse.expansion,
    en.items.browse.sort,
  ]);
  await page.getByRole("combobox", { name: en.items.browse.category }).click();
  const popup = page.getByRole("listbox");
  await expect.element(popup).toBeVisible();
  assertControl(popup.element());
  await userEvent.keyboard("{Escape}");

  const bestiary = page.getByRole("tab", { name: en.monster.browse.tab });
  await bestiary.click();
  await restControls();
  await checkFields(en.monster.browse.nameFilter, en.monster.browse.levelFrom, [
    en.monster.browse.family,
    en.monster.browse.weakness,
    en.monster.browse.region,
  ]);
});

test("progress file actions, the save picker and an unchecked checkbox use the control palette", async () => {
  await openRegion("/fixture-land");
  await page.getByRole("button", { name: en.progress.settings }).click();
  const dialog = page.getByRole("dialog", { name: en.progress.title });
  await expect.element(dialog).toBeVisible();
  await restControls();
  for (const name of [en.progress.chooseFile, en.save.import]) {
    const button = dialog.getByRole("button", { name });
    await expect.element(button).toBeVisible();
    assertControl(button.element());
  }
  await userEvent.keyboard("{Escape}");
  await render(<SavePicker />);
  const picker = page.getByRole("combobox", { name: en.save.picker, exact: true });
  await expect.element(picker).toBeVisible();
  assertControl(picker.element());
  const checkbox = page.getByRole("checkbox", { name: en.progress.hideFound });
  await expect.element(checkbox).not.toBeChecked();
  assertControl(checkbox.element());
});

test("item and monster region bands share their panel edges and text inset", async () => {
  const searchPath = `/${BESTIARY_BROWSER_FILES["/atlas.json"].search}`;
  const search = (BESTIARY_BROWSER_FILES as Record<string, unknown>)[searchPath] as SearchFile;
  const spot = search.spots.find((each) => each._tag === "Merchant")!;
  serve({
    ...BESTIARY_BROWSER_FILES,
    [searchPath]: {
      ...search,
      spots: [...search.spots, { ...spot, region: 1 }],
      items: search.items.map((item) =>
        item.nameStringId === "9000704"
          ? { ...item, sold: [...item.sold, search.spots.length] }
          : item,
      ),
    },
  });

  const bounds = async (query: string) => {
    const { screen } = await openApp(`/fixture-land?${query}`);
    const heading = page.getByRole("heading", { name: en.monster.view.otherRegions });
    await expect.element(heading).toBeVisible();
    const listSection = heading.element().parentElement!;
    const regionName = "Other Land";
    const row = textElement(listSection, regionName).closest("li")!;
    const label = labelX(row, regionName);
    near(labelX(heading.element(), en.monster.view.otherRegions), box(listSection).left);
    near(label, box(row).left + 8);
    near(box(row).left, box(listSection).left);
    near(box(row).right, box(listSection).right);
    expect(getComputedStyle(row).backgroundColor).toBe(token("list-band"));
    const edges = { left: box(row).left, right: box(row).right, label };
    await screen.unmount();
    return edges;
  };
  const monster = await bounds(`monster=${WOLF}`);
  const item = await bounds("item=9000704");
  near(monster.left, item.left);
  near(monster.right, item.right);
  near(monster.label, item.label);
});

test("weakness bands start at the heading and signs keep the item text inset", async () => {
  await openRegion(`/fixture-land?sel=${WOLVES}`);
  const weaknesses = page.getByRole("region", {
    name: fill(en.monster.weaknessesOf, { name: "Fixture Wolf" }),
    exact: true,
  });
  await expect.element(weaknesses).toBeVisible();
  const weakness = weaknesses.getByRole("heading", { name: en.monster.weaknesses }).element();
  const list = weaknesses.getByRole("list").element();
  const oilRow = list.firstElementChild!;
  const sign = "Igni Sign";
  const signRow = textElement(list, sign).closest("li")!;
  const aard = "Aard";
  const aardRow = textElement(list, aard).closest("li")!;
  near(labelX(weakness, en.monster.weaknesses), box(list).left);
  near(labelX(signRow, sign), box(list).left + 48);
  near(labelX(aardRow, aard), labelX(signRow, sign));
  near(box(oilRow).left, box(weaknesses.element()).left);
  near(box(oilRow).right, box(weaknesses.element()).right);
  expect(getComputedStyle(oilRow).backgroundColor).toBe(token("list-band"));
  near(box(signRow).left, box(oilRow).left);
  near(box(signRow).right, box(oilRow).right);
});

test("search hover and focus use the game state colours", async () => {
  await openRegion("/fixture-land");
  const search = field();
  await search.hover();
  await transitionsDone(search.element());
  expect(getComputedStyle(search.element()).backgroundColor).toBe(token("row-hover"));
  await userEvent.unhover(search);
  await userEvent.keyboard("{Shift}");
  const element = search.element();
  if (element instanceof HTMLElement) element.focus();
  expect(getComputedStyle(search.element()).outlineColor).toBe(token("accent"));
});
