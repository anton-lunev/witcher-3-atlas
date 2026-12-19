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

test("the left panel's tabs show no arrow, and choosing the open tab again folds the panel", async () => {
  await i18nReady;
  installGameUi(FILE, root, 1, "/");
  const view = await render(<Harness />);
  const filters = page.getByRole("tab", { name: en.filters.heading });
  const quests = page.getByRole("tab", { name: en.quests.heading });
  await expect.element(filters).toHaveAttribute("aria-expanded", "true");
  expect(document.querySelector('[role="tab"] svg')).toBeNull();
  await userEvent.click(quests);
  await expect.element(quests).toHaveAttribute("aria-selected", "true");
  await userEvent.click(quests);
  await expect.element(quests).toHaveAttribute("aria-expanded", "false");
  await view.unmount();
});

test("on a 360 px phone the sheet has five tabs, Place first", async () => {
  await i18nReady;
  await page.viewport(360, 640);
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
  expect(tabs()[0]).toHaveAccessibleName(en.layout.card);
  await view.unmount();
});

test.each([320, 390, 1024, 1440])(
  "End, ArrowLeft and Home move the focus across every tab at %i px",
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
    const all = tabs();
    expect(all).toHaveLength(phone ? 7 : 6);
    expect(all[phone ? 1 : 0]!.textContent).toBe(width === 320 ? en.filters.heading : longLabel);
    all[0]!.focus();
    for (const [key, target] of [
      ["End", all.at(-1)!],
      ["ArrowLeft", all.at(-2)!],
      ["Home", all[0]!],
    ] as const) {
      await userEvent.keyboard("{" + key + "}");
      await expect.element(target).toHaveFocus();
    }
  },
);
