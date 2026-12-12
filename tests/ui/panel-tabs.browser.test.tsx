/// <reference types="@vitest/browser-playwright" />
import { Schema } from "effect";
import { useState, type ReactNode } from "react";
import { afterEach, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { UiElementsFile } from "../../src/data/schema.ts";
import i18n, { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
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
  await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await i18n.changeLanguage("en");
  i18n.removeResourceBundle("ru-XX", "ui");
  for (const name of [...root.style]) root.style.removeProperty(name);
  await page.viewport(1920, 1080);
});

function Harness({ all = false }: { readonly all?: boolean }): ReactNode {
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
        bestiary={all ? "bestiary" : undefined}
        guide={all ? "guide" : undefined}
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

test.each([320, 390, 1024, 1440])(
  "focus reveals the whole tab inside its frame at %i px",
  async (width) => {
    await i18nReady;
    await page.viewport(width, 844);
    const phone = width < 1024;
    if (phone) await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true });
    const longLabel = "Фильтры фикстуры";
    if (width !== 320) {
      i18n.addResourceBundle("ru-XX", "ui", {
        ...ru,
        filters: { ...ru.filters, heading: longLabel },
      });
      await i18n.changeLanguage("ru-XX");
    }
    await render(
      phone ? (
        <div className="flex w-full px-2.5">
          <PanelTabs
            value="filters"
            onValueChange={() => undefined}
            card="card"
            filters="filters"
            quests="quests"
            items="items"
            gwent="gwent"
            bestiary="bestiary"
            guide="guide"
          />
        </div>
      ) : (
        <Harness all />
      ),
    );
    await document.fonts.ready;
    const list = page.getByRole("tablist").element();
    const frame = list.getBoundingClientRect();
    const all = tabs();
    expect(all).toHaveLength(phone ? 7 : 6);
    expect(all[phone ? 1 : 0]!.textContent).toBe(width === 320 ? en.filters.heading : longLabel);
    expect(frame.right).toBeLessThanOrEqual(width + 0.5);
    for (const tab of all) {
      const range = document.createRange();
      range.selectNodeContents(tab.firstElementChild!);
      const text = range.getBoundingClientRect();
      const band = tab.getBoundingClientRect();
      expect
        .soft(
          Math.max(
            band.top - text.top,
            text.bottom - band.bottom,
            band.left - text.left,
            text.right - band.right,
          ),
          tab.textContent,
        )
        .toBeLessThanOrEqual(0.5);
    }
    const expectInFrame = (target: HTMLElement) => {
      const rect = target.getBoundingClientRect();
      const outline = 4;
      expect(rect.left - outline).toBeGreaterThanOrEqual(frame.left - 0.5);
      expect(rect.right + outline).toBeLessThanOrEqual(frame.right + 0.5);
      expect(Math.abs(list.getBoundingClientRect().left - frame.left)).toBeLessThanOrEqual(0.5);
    };
    all.at(-1)!.focus({ preventScroll: true });
    expectInFrame(all.at(-1)!);
    all[0]!.focus({ preventScroll: true });
    expectInFrame(all[0]!);
    for (const [key, target] of [
      ["End", all.at(-1)!],
      ["ArrowLeft", all.at(-2)!],
      ["Home", all[0]!],
    ] as const) {
      await userEvent.keyboard("{" + key + "}");
      await expect.element(target).toHaveFocus();
      expectInFrame(target);
    }
  },
);
