/// <reference types="@vitest/browser-playwright" />
import { Schema } from "effect";
import { useState, type ReactNode } from "react";
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { UiElementsFile } from "../../src/data/schema.ts";
import { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import "../../src/index.css";
import type { LeftTab } from "../../src/state/preferences.ts";
import { installGameUi } from "../../src/ui/gameUi.tsx";
import { LeftPanel, PanelTabs } from "../../src/ui/MapPanels.tsx";

const band = (ratio: number) => `data/ui/tabSelectedBand.000000000000000${ratio}.svg`;
const FILE = Schema.decodeSync(UiElementsFile)({
  sources: [],
  frames: [],
  symbols: [
    { name: "tabSelectedBand", files: [band(1), band(2), band(3)], width: 122, height: 77 },
  ],
  bitmaps: [],
});
const root = document.documentElement;

afterEach(async () => {
  for (const name of [...root.style]) root.style.removeProperty(name);
  await page.viewport(1920, 1080);
});

function Harness(): ReactNode {
  const [tab, setTab] = useState<LeftTab>("filters");
  const [open, setOpen] = useState(true);
  return (
    <div className="w-112">
      <LeftPanel
        value={tab}
        open={open}
        onChoose={(next) => {
          if (next === tab && open) setOpen(false);
          else {
            setTab(next);
            setOpen(true);
          }
        }}
        filters={<p>filters</p>}
        quests={<p>quests</p>}
        gwent={<p>gwent</p>}
        items={<p>items</p>}
        listClassName=""
        panelClassName=""
      />
    </div>
  );
}

const tabs = () => [...document.querySelectorAll<HTMLElement>('[role="tab"]')];
const boxes = () =>
  tabs().map((tab) => {
    const { x, width } = tab.getBoundingClientRect();
    return [x, width];
  });

test("the left panel's tabs keep fixed boxes as wide as their labels, draw the game's band without a pulse and show no arrow", async () => {
  await i18nReady;
  installGameUi(FILE, root, 1, "/");
  const view = await render(<Harness />);
  const filters = page.getByRole("tab", { name: en.filters.heading });
  const quests = page.getByRole("tab", { name: en.quests.heading });
  await expect.element(filters).toHaveAttribute("aria-expanded", "true");
  // The boxes follow the labels, so they are measured in the game's font, not its fallback.
  await document.fonts.ready;
  const first = boxes();
  // Each tab fits its label, so four tabs leave "Quest journal" whole (docs/ui.md section 6.1).
  for (const label of tabs().map((tab) => tab.querySelector("span"))) {
    expect(label?.scrollWidth, label?.textContent ?? "").toBeLessThanOrEqual(
      label?.clientWidth ?? 0,
    );
  }
  expect(document.querySelector('[role="tab"] svg')).toBeNull();

  const before = getComputedStyle(filters.element(), "::before");
  expect(before.borderImageSource).toBe(`url("${location.origin}/${band(1)}")`);
  for (const tab of tabs()) {
    for (const pseudo of [null, "::before", "::after"]) {
      expect(getComputedStyle(tab, pseudo).animationName).toBe("none");
    }
  }
  expect(getComputedStyle(quests.element(), "::before").borderImageSource).toBe("none");

  await userEvent.click(quests);
  await expect.element(quests).toHaveAttribute("aria-selected", "true");
  expect(boxes()).toEqual(first);
  await userEvent.click(quests);
  await expect.element(quests).toHaveAttribute("aria-expanded", "false");
  expect(boxes()).toEqual(first);
  await view.unmount();
});

// Every label whole in its tab, measured in the game's font.
const fits = () => {
  expect(document.fonts.check('16px "Sofia Sans Condensed Variable"')).toBe(true);
  for (const tab of tabs()) {
    const label = tab.querySelector("span");
    expect(label?.scrollWidth, label?.textContent ?? "").toBeLessThanOrEqual(
      label?.clientWidth ?? 0,
    );
  }
};

test("below 2xl the left panel's row holds all four labels whole at its real width", async () => {
  await i18nReady;
  await page.viewport(1024, 600);
  const view = await render(<Harness />);
  await expect.element(page.getByRole("tab", { name: en.items.browse.heading })).toBeVisible();
  await document.fonts.ready;
  fits();
  await view.unmount();
});

test("on a 360 px phone the sheet's five tabs, Place first, hold their labels whole", async () => {
  await i18nReady;
  await page.viewport(360, 640);
  // The sheet is the screen's width less its padding (docs/ui.md section 9.4).
  const view = await render(
    <div className="w-full px-2.5">
      <PanelTabs
        value="card"
        onValueChange={() => undefined}
        card={<p>card</p>}
        filters={<p>filters</p>}
        quests={<p>quests</p>}
        gwent={<p>gwent</p>}
        items={<p>items</p>}
      />
    </div>,
  );
  await expect.element(page.getByRole("tab", { name: en.layout.card })).toBeVisible();
  expect(tabs()).toHaveLength(5);
  await document.fonts.ready;
  fits();
  await view.unmount();
});
