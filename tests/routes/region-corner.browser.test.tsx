/// <reference types="@vitest/browser-playwright" />
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { parseRegionSearch } from "../../src/state/url.ts";
import { CROSSING, prepare } from "../agent/fixture.ts";
import { atRest, fill, settled, serve } from "../browser.ts";
import { card, counted, openApp, restoreUrl } from "../open-app.ts";
import { Q1 } from "../quests/data.ts";
import { clearSaves, SAVE_FILES, storeSave } from "../saves/save-fixture.ts";

beforeEach(async () => {
  await prepare();
  await clearSaves();
  serve(SAVE_FILES);
});
afterEach(async () => {
  await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false });
  vi.restoreAllMocks();
  restoreUrl();
  await clearSaves();
  await page.viewport(1920, 1080);
});

const cornerButtons = () => ({
  follow: page.getByRole("button", { name: en.save.followPlayer }),
  layers: page.getByRole("button", { name: en.settings.title }),
  mapKey: page.getByRole("button", { name: en.mapKey.heading }),
  shortcuts: page.getByRole("button", { name: en.shortcuts.open }),
  zoomIn: page.getByRole("button", { name: en.overview.zoomIn }),
  zoomOut: page.getByRole("button", { name: en.overview.zoomOut }),
  copyView: page.getByRole("button", { name: en.share.view }),
  overviewToggle: page.getByRole("button", { name: en.overview.show }),
});

test("the corner controls name their keys in tooltips and all stay shown with a card open", async () => {
  await storeSave();
  const { router } = await openApp("/fixture-land?x=100&y=50&res=0.5");
  await expect.element(counted()).toBeVisible();
  const controls = cornerButtons();
  const { zoomIn, zoomOut, shortcuts } = controls;
  await expect.element(controls.follow).toBeVisible();
  await expect
    .element(zoomIn)
    .toHaveAttribute("title", fill(en.shortcuts.withKey, { label: en.overview.zoomIn, key: "+" }));
  await expect
    .element(zoomOut)
    .toHaveAttribute("title", fill(en.shortcuts.withKey, { label: en.overview.zoomOut, key: "-" }));
  await expect
    .element(shortcuts)
    .toHaveAttribute("title", fill(en.shortcuts.withKey, { label: en.shortcuts.open, key: "?" }));
  await router.navigate({
    to: "/$region",
    params: { region: "fixture-land" },
    search: parseRegionSearch({ x: 100, y: 50, res: 0.5, sel: CROSSING }),
    replace: true,
  });
  await expect.element(card()).toBeVisible();
  for (const control of Object.values(controls)) await expect.element(control).toBeVisible();
  // No key-hint strip remains.
  expect(document.querySelector('[data-testid="shortcut-hints"]')).toBeNull();
});

test.each([
  [1440, 900],
  [1366, 768],
  [390, 844],
])(
  "at %i x %i Settings opens in Map and Guide links sections and returns focus on Escape",
  async (width, height) => {
    await page.viewport(width, height);
    await openApp(`/fixture-land?x=100&y=50&res=0.5&sel=${CROSSING}`);
    await expect.element(card()).toBeVisible();
    const { layers } = cornerButtons();
    await expect.element(layers).toHaveAttribute("title", en.settings.title);
    layers.element().focus();
    await userEvent.keyboard("{Enter}");
    const panel = page.getByRole("dialog", { name: en.settings.title });
    const indoor = panel.getByRole("checkbox", { name: en.interior.onMap });
    const names = panel.getByRole("checkbox", { name: en.filters.placeNames });
    await expect.element(indoor).toHaveFocus();
    await expect.element(layers).toHaveAttribute("aria-expanded", "true");
    for (const name of [en.settings.map, en.settings.guides]) {
      await expect.element(panel.getByRole("group", { name })).toBeVisible();
    }
    await expect
      .element(
        panel
          .getByRole("group", { name: en.settings.guides })
          .getByRole("checkbox", { name: fill(en.guides.toggle, { wiki: en.guides.fandom }) }),
      )
      .toBeChecked();
    await userEvent.keyboard("{Tab}");
    await expect.element(names).toHaveFocus();
    await expect.element(names).toBeChecked();
    await userEvent.keyboard(" ");
    await expect.element(names).not.toBeChecked();
    await userEvent.keyboard("{Escape}");
    await expect.element(panel).not.toBeInTheDocument();
    await expect.element(layers).toHaveFocus();
    await expect.element(layers).toHaveAttribute("aria-expanded", "false");
    await expect.element(card()).toBeVisible();
  },
);

test.each([
  [1440, 900],
  [1024, 600],
  [390, 844],
])("at %i x %i Map key opens and returns focus on Escape", async (width, height) => {
  await page.viewport(width, height);
  await openApp(`/fixture-land?x=100&y=50&res=0.5&sel=${CROSSING}`);
  await expect.element(card()).toBeVisible();
  const { mapKey } = cornerButtons();
  await expect.element(mapKey).toHaveAttribute("title", en.mapKey.heading);
  mapKey.element().focus();
  await userEvent.keyboard("{Enter}");
  const panel = page.getByRole("dialog", { name: en.mapKey.heading });
  await expect.element(panel.getByText(en.mapKey.objective)).toBeVisible();
  await expect.element(mapKey).toHaveAttribute("aria-expanded", "true");
  await userEvent.keyboard("{Escape}");
  await expect.element(panel).not.toBeInTheDocument();
  await expect.element(mapKey).toHaveFocus();
  await expect.element(card()).toBeVisible();
});

test("Tab leaves Settings for Map key and an outside press opens the requested dialog", async () => {
  await openApp(`/fixture-land?sel=${CROSSING}`);
  const { layers, mapKey, shortcuts } = cornerButtons();
  const panel = page.getByRole("dialog", { name: en.settings.title });
  const help = page.getByRole("dialog", { name: en.shortcuts.heading });
  await expect.element(card()).toBeVisible();
  await layers.click();
  await userEvent.keyboard("{Tab}{Tab}{Tab}{Tab}");
  await expect.element(panel).not.toBeInTheDocument();
  await expect.element(mapKey).toHaveFocus();
  await layers.click();
  await expect.element(panel).toBeVisible();
  await shortcuts.click();
  await expect.element(panel).not.toBeInTheDocument();
  await expect.element(help).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(shortcuts).toHaveFocus();
  await expect.element(card()).toBeVisible();
});

test.each([
  [390, 844],
  [844, 390],
])(
  "with a touch screen at %i x %i Settings and Map key open beside the tracker and close back to their buttons",
  async (width, height) => {
    await page.viewport(width, height);
    await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await storeSave();
    localStorage.setItem("atlas.overview", "true");
    await openApp(`/fixture-land?quest=${Q1}`);
    const { layers, mapKey, follow } = cornerButtons();
    const tracker = page.getByRole("region", { name: en.quests.tracker });
    const handle = page.getByRole("button", { name: en.layout.handle });
    await expect.element(tracker).toBeVisible();
    await expect.element(follow).toBeVisible();
    if (width < height) {
      await handle.click();
      await expect.element(handle).toHaveAttribute("data-snap-point", "0.5");
      await atRest(layers.element());
    }
    await layers.click();
    const panel = page.getByRole("dialog", { name: en.settings.title });
    await expect.element(panel).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(layers).toHaveFocus();
    await expect.element(tracker).toBeVisible();
    if (width < height) await expect.element(handle).toHaveAttribute("data-snap-point", "0.5");
    await mapKey.click();
    await expect.element(page.getByRole("dialog", { name: en.mapKey.heading })).toBeVisible();
  },
);

test("with a touch screen at 1440 × 900 the Key guide button is gone", async () => {
  await page.viewport(1440, 900);
  await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await openApp("/fixture-land?x=100&y=50&res=0.5");
  const { layers, shortcuts } = cornerButtons();
  await expect.element(layers).toBeVisible();
  await expect.element(shortcuts).not.toBeInTheDocument();
});

test("on a phone a full-height sheet takes the corner column out of sight and the tab order", async () => {
  await page.viewport(390, 844);
  await storeSave();
  await openApp(`/fixture-land?x=0&y=0&res=0.5&quest=${Q1}`);
  const { follow, layers, mapKey, shortcuts, zoomIn, zoomOut, copyView, overviewToggle } =
    cornerButtons();
  const handle = page.getByRole("button", { name: en.layout.handle });
  const tracker = page.getByRole("region", { name: en.quests.tracker });
  await expect.element(tracker).toBeVisible();
  await expect.element(follow).toBeVisible();
  const sheet = handle.element().closest('[role="dialog"]')!;
  await settled();
  const corner = overviewToggle.element().closest("[data-map-cover]")!;
  expect(corner.hasAttribute("inert")).toBe(false);
  const controls = [
    follow,
    layers,
    mapKey,
    shortcuts,
    zoomIn,
    zoomOut,
    copyView,
    overviewToggle,
  ].map((control) => control.element() as HTMLElement);

  await handle.click();
  await expect.poll(() => handle.element().getAttribute("data-snap-point")).toBe("0.5");
  await handle.click();
  await expect.poll(() => handle.element().getAttribute("data-snap-point")).toBe("1");
  await atRest(sheet);
  expect(corner.hasAttribute("inert")).toBe(true);
  await expect.element(tracker).not.toBeInTheDocument();
  for (const control of controls) {
    control.focus();
    expect(document.activeElement, `${control.ariaLabel} took focus`).not.toBe(control);
  }

  handle.element().focus();
  await userEvent.keyboard("?");
  await expect.element(page.getByRole("dialog", { name: en.shortcuts.heading })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(handle).toHaveFocus();
  await expect.element(handle).toHaveAttribute("data-snap-point", "1");
  await handle.click();
  await expect.poll(() => handle.element().getAttribute("data-snap-point")).not.toBe("1");
  await atRest(sheet);
  expect(corner.hasAttribute("inert")).toBe(false);
  await expect.element(tracker).toBeVisible();
  await expect.element(follow).toBeVisible();
});
