/// <reference types="@vitest/browser-playwright" />
// Measured alignment of the bottom-right corner column, overview inset, Shortcuts button,
// phone sheet riding, and World view attribution clearance (docs/ui.md §§6.16, 6.19, 9.2, 9.4).
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { parseRegionSearch } from "../../src/state/url.ts";
import { CROSSING, prepare } from "../agent/fixture.ts";
import { atRest, fill, settled, serve } from "../browser.ts";
import { card, counted, openApp, restoreUrl } from "../open-app.ts";
import { Q1 } from "../quests/data.ts";
import { clearSaves, SAVE_FILES, storeSave } from "../saves/save-fixture.ts";

const TOLERANCE = 0.5;
const expectClose = (actual: number, expected: number, label: string): void => {
  expect(Math.abs(actual - expected), `${label}: ${actual} vs ${expected}`).toBeLessThanOrEqual(
    TOLERANCE,
  );
};
const box = (element: Element): DOMRect => element.getBoundingClientRect();
const intersects = (a: DOMRect, b: DOMRect): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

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
  layers: page.getByRole("button", { name: en.filters.layers }),
  shortcuts: page.getByRole("button", { name: en.shortcuts.open }),
  zoomIn: page.getByRole("button", { name: en.overview.zoomIn }),
  zoomOut: page.getByRole("button", { name: en.overview.zoomOut }),
  copyView: page.getByRole("button", { name: en.share.view }),
  overviewToggle: page.getByRole("button", { name: en.overview.show }),
});

describeDesktop();

function describeDesktop() {
  for (const [width, height] of [
    [1920, 1080],
    [1440, 900],
  ] as const) {
    test(`at ${width} × ${height} the corner column, overview alignment, tooltips and layer controls lock within 0.5 px`, async () => {
      await page.viewport(width, height);
      await storeSave();
      const { router } = await openApp("/fixture-land?x=100&y=50&res=0.5");
      await expect.element(counted()).toBeVisible();
      const { follow, layers, shortcuts, zoomIn, zoomOut, copyView, overviewToggle } =
        cornerButtons();
      const overviewCentre = page.getByRole("button", { name: en.overview.centre });
      await expect.element(follow).toBeVisible();
      await expect.element(overviewCentre).toBeVisible();
      await expect.element(shortcuts).toBeVisible();
      await settled();

      const followRect = box(follow.element());
      const layersRect = box(layers.element());
      const shortcutsRect = box(shortcuts.element());
      const zoomInRect = box(zoomIn.element());
      const zoomOutRect = box(zoomOut.element());
      const copyRect = box(copyView.element());
      const toggleRect = box(overviewToggle.element());
      const overviewFrame = overviewCentre.element().parentElement!.parentElement!;
      const overviewRect = box(overviewFrame);
      expect(getComputedStyle(follow.element(), "::before").content).toBe('""');
      expect(getComputedStyle(follow.element()).pointerEvents).toBe("auto");

      // Every button in the slim column is 40 × 40, anchored 16 px from the right edge.
      const expectedRight = width - 16;
      const expectedLeft = expectedRight - 40;
      for (const [name, rect] of [
        ["follow", followRect],
        ["layers", layersRect],
        ["shortcuts", shortcutsRect],
        ["zoomIn", zoomInRect],
        ["zoomOut", zoomOutRect],
        ["copyView", copyRect],
        ["overviewToggle", toggleRect],
      ] as const) {
        expectClose(rect.left, expectedLeft, `${name} left`);
        expectClose(rect.right, expectedRight, `${name} right`);
        expectClose(rect.width, 40, `${name} width`);
        expectClose(rect.height, 40, `${name} height`);
      }

      expectClose(layersRect.top - followRect.bottom, 8, "follow to layers");
      expectClose(shortcutsRect.top - layersRect.bottom, 0, "layers to shortcuts");
      expectClose(zoomInRect.top - shortcutsRect.bottom, 8, "shortcuts to zoomIn");
      expectClose(zoomOutRect.top - zoomInRect.bottom, 0, "zoomIn to zoomOut touch");
      expectClose(copyRect.top - zoomOutRect.bottom, 8, "zoomOut to copyView gap");
      expectClose(toggleRect.top - copyRect.bottom, 0, "copyView to overviewToggle touch");
      expectClose(height - toggleRect.bottom, 16, "column bottom inset");

      // Overview map sits beside the foot of the column, 8 px left of it and flush with its bottom.
      expectClose(toggleRect.left - overviewRect.right, 8, "overview to column gap");
      expectClose(overviewRect.bottom, toggleRect.bottom, "overview flush with column foot");

      // Tooltips name each control's key while single-key shortcuts are on.
      await expect
        .element(zoomIn)
        .toHaveAttribute(
          "title",
          fill(en.shortcuts.withKey, { label: en.overview.zoomIn, key: "+" }),
        );
      await expect
        .element(zoomOut)
        .toHaveAttribute(
          "title",
          fill(en.shortcuts.withKey, { label: en.overview.zoomOut, key: "-" }),
        );
      await expect
        .element(shortcuts)
        .toHaveAttribute(
          "title",
          fill(en.shortcuts.withKey, { label: en.shortcuts.open, key: "?" }),
        );

      // With a card open, the card clears the column and the column never hides.
      await router.navigate({
        to: "/$region",
        params: { region: "fixture-land" },
        search: parseRegionSearch({ x: 100, y: 50, res: 0.5, sel: CROSSING }),
        replace: true,
      });
      await expect.element(card()).toBeVisible();
      await settled();
      const cardRect = box(card().element());
      expect(cardRect.right).toBeLessThanOrEqual(box(zoomIn.element()).left - 10 + TOLERANCE);
      for (const control of [
        follow,
        layers,
        shortcuts,
        zoomIn,
        zoomOut,
        copyView,
        overviewToggle,
      ]) {
        await expect.element(control).toBeVisible();
      }
      // No key-hint strip remains.
      expect(document.querySelector('[data-testid="shortcut-hints"]')).toBeNull();
    });
  }
}

for (const [width, height] of [
  [1024, 768],
  [1280, 720],
  [1536, 864],
] as const) {
  test(`at ${width} × ${height} an open card stops short of the corner column`, async () => {
    await page.viewport(width, height);
    await storeSave();
    const { router } = await openApp("/fixture-land?x=100&y=50&res=0.5");
    await expect.element(page.getByRole("button", { name: en.overview.centre })).toBeVisible();
    const { follow, layers, shortcuts, zoomIn, zoomOut, copyView, overviewToggle } =
      cornerButtons();
    await router.navigate({
      to: "/$region",
      params: { region: "fixture-land" },
      search: parseRegionSearch({ x: 100, y: 50, res: 0.5, sel: CROSSING }),
      replace: true,
    });
    await expect.element(card()).toBeVisible();
    await settled();
    const cardRect = box(card().element());
    const column = [follow, layers, shortcuts, zoomIn, zoomOut, copyView, overviewToggle].map(
      (control) => box(control.element()),
    );
    for (const rect of column) {
      expect(intersects(cardRect, rect), `card ${cardRect.right} vs column ${rect.left}`).toBe(
        false,
      );
    }
    expect(cardRect.right).toBeLessThanOrEqual(
      Math.min(...column.map((r) => r.left)) - 10 + TOLERANCE,
    );
  });
}

test("on a phone at 390 × 844 the corner column aligns and rides the sheet from peek to half", async () => {
  await page.viewport(390, 844);
  await storeSave();
  await openApp("/fixture-land?x=0&y=0&res=0.5");
  await expect.element(counted()).toBeVisible();
  const { follow, layers, shortcuts, zoomIn, zoomOut, copyView, overviewToggle } = cornerButtons();
  const handle = page.getByRole("button", { name: en.layout.handle });
  // The handle shows once the drawer's lazy driver has loaded.
  await expect.element(handle).toBeVisible();
  const sheet = handle.element().closest('[role="dialog"]')!;
  const corner = overviewToggle.element().closest("[data-map-cover]")!;
  await expect.element(follow).toBeVisible();
  await settled();

  const checkColumnAboveSheet = (label: string, expectedSheetTop: number) => {
    const sheetRect = box(sheet);
    expectClose(sheetRect.top, expectedSheetTop, `${label} sheet top`);

    const followRect = box(follow.element());
    const layersRect = box(layers.element());
    const shortcutsRect = box(shortcuts.element());
    const zoomInRect = box(zoomIn.element());
    const zoomOutRect = box(zoomOut.element());
    const copyRect = box(copyView.element());
    const toggleRect = box(overviewToggle.element());

    // 36 × 36 buttons anchored 10 px from the right edge (390 - 10 = 380).
    for (const [name, rect] of [
      ["follow", followRect],
      ["layers", layersRect],
      ["shortcuts", shortcutsRect],
      ["zoomIn", zoomInRect],
      ["zoomOut", zoomOutRect],
      ["copyView", copyRect],
      ["overviewToggle", toggleRect],
    ] as const) {
      expectClose(rect.right, 380, `${label} ${name} right`);
      expectClose(rect.width, 36, `${label} ${name} width`);
      expectClose(rect.height, 36, `${label} ${name} height`);
    }
    expectClose(layersRect.top - followRect.bottom, 8, `${label} follow to layers`);
    expectClose(shortcutsRect.top - layersRect.bottom, 0, `${label} layers to shortcuts`);
    expectClose(zoomInRect.top - shortcutsRect.bottom, 8, `${label} shortcuts to zoomIn`);
    expectClose(zoomOutRect.top - zoomInRect.bottom, 0, `${label} zoomIn to zoomOut touch`);
    expectClose(copyRect.top - zoomOutRect.bottom, 8, `${label} zoomOut to copyView gap`);
    expectClose(toggleRect.top - copyRect.bottom, 0, `${label} copyView to overviewToggle touch`);
    // Column foot sits 10 px above the sheet's top edge, never covered by it.
    expectClose(sheetRect.top - toggleRect.bottom, 10, `${label} gap above sheet`);
    expect(intersects(box(corner), sheetRect), `${label} corner clear of sheet`).toBe(false);
    // Column top clears the top row (68 px).
    expect(followRect.top).toBeGreaterThanOrEqual(68 - TOLERANCE);
  };

  // Sheet down at peek (6.5 rem = 104 px -> top at 740 px).
  checkColumnAboveSheet("peek", 740);

  // Raise sheet to half (50 dvh = 422 px -> top at 422 px).
  await handle.click();
  await expect.poll(() => handle.element().getAttribute("data-snap-point")).toBe("0.5");
  await atRest(sheet);
  await atRest(corner);
  checkColumnAboveSheet("half", 422);
});

test.each([
  [1440, 900],
  [1366, 768],
  [390, 844],
])(
  "at %i x %i Map layers opens beside its trigger and returns focus on Escape",
  async (width, height) => {
    await page.viewport(width, height);
    await openApp(`/fixture-land?x=100&y=50&res=0.5&sel=${CROSSING}`);
    await expect.element(card()).toBeVisible();
    const { layers } = cornerButtons();
    await expect.element(layers).toHaveAttribute("title", en.filters.layers);
    layers.element().focus();
    await userEvent.keyboard("{Enter}");
    const panel = page.getByRole("dialog", { name: en.filters.layers });
    const indoor = panel.getByRole("checkbox", { name: en.interior.onMap });
    const names = panel.getByRole("checkbox", { name: en.filters.placeNames });
    await expect.element(indoor).toHaveFocus();
    await expect.element(layers).toHaveAttribute("aria-expanded", "true");
    // The colour eases in; a loaded run can still be mid-transition after a short pause.
    await expect.poll(() => getComputedStyle(layers.element()).color).toBe("rgb(255, 153, 0)");
    const anchor = box(layers.element());
    const rect = box(panel.element());
    expectClose(anchor.left - rect.right, 8, "layers gap");
    expectClose(rect.top + rect.height / 2, anchor.top + anchor.height / 2, "layers centre");
    expect(
      Math.min(rect.left, rect.top, width - rect.right, height - rect.bottom),
    ).toBeGreaterThanOrEqual(10 - TOLERANCE);
    const first = box(indoor.element().closest("label")!);
    const last = box(names.element().closest("label")!);
    expectClose(first.top - rect.top, 8, "top inset");
    expectClose(last.top - first.bottom, 6, "row gap");
    expectClose(rect.bottom - last.bottom, 8, "bottom inset");
    expectClose(first.height, 40, "indoor height");
    expectClose(last.height, 40, "names height");
    expect(panel.element().matches(".w3-frame.w3-glass")).toBe(true);
    expect(panel.element().querySelector(".w3-frame, .w3-glass")).toBeNull();
    expect(panel.element().parentElement!.closest(".w3-frame, .w3-glass")).toBeNull();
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

test("Tab leaves Map layers for Shortcuts and an outside press opens the requested dialog", async () => {
  await openApp(`/fixture-land?sel=${CROSSING}`);
  const { layers, shortcuts } = cornerButtons();
  const panel = page.getByRole("dialog", { name: en.filters.layers });
  const help = page.getByRole("dialog", { name: en.shortcuts.heading });
  await expect.element(card()).toBeVisible();
  await layers.click();
  await userEvent.keyboard("{Tab}{Tab}");
  await expect.element(panel).not.toBeInTheDocument();
  await expect.element(shortcuts).toHaveFocus();
  await layers.click();
  await expect.element(panel).toBeVisible();
  const trigger = shortcuts.element();
  await shortcuts.click();
  await expect.element(panel).not.toBeInTheDocument();
  await expect.element(help).toHaveFocus();
  await userEvent.hover(help);
  await expect.poll(() => getComputedStyle(trigger).color).toBe("rgb(235, 227, 217)");
  await userEvent.keyboard("{Escape}");
  await expect.element(shortcuts).toHaveFocus();
  await expect.element(card()).toBeVisible();
});

test.each([
  [390, 844],
  [844, 390],
  [375, 667],
])(
  "at %i x %i the quest tracker and header leave the touch column usable",
  async (width, height) => {
    await page.viewport(width, height);
    await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await storeSave();
    localStorage.setItem("atlas.overview", "true");
    await openApp(`/fixture-land?quest=${Q1}`);
    const { layers, follow, zoomIn } = cornerButtons();
    const tracker = page.getByRole("region", { name: en.quests.tracker });
    const handle = page.getByRole("button", { name: en.layout.handle });
    const overview = page.getByRole("button", { name: en.overview.centre });
    await expect.element(tracker).toBeVisible();
    await expect.element(follow).toBeVisible();
    await expect.element(overview).toBeVisible();
    if (width < height) {
      await handle.click();
      await expect.element(handle).toHaveAttribute("data-snap-point", "0.5");
      await atRest(layers.element());
      expect(box(follow.element()).top).toBeGreaterThanOrEqual(68 - TOLERANCE);
    }
    await settled();
    const anchor = box(layers.element());
    expect(box(tracker.element()).right).toBeLessThanOrEqual(anchor.left - 10 + TOLERANCE);
    const inset = box(overview.element().closest(".w3-frame")!);
    expect(box(tracker.element()).bottom).toBeLessThanOrEqual(inset.top - 10 + TOLERANCE);
    expect(intersects(box(follow.element()), inset)).toBe(false);
    expect(intersects(box(follow.element()), box(tracker.element()))).toBe(false);
    expect(layers.element().contains(document.elementFromPoint(anchor.x + 22, anchor.y + 22))).toBe(
      true,
    );
    await layers.click();
    const panel = page.getByRole("dialog", { name: en.filters.layers });
    await expect.element(panel).toBeVisible();
    await settled();
    const rect = box(panel.element());
    expect(intersects(rect, inset)).toBe(false);
    expect(intersects(rect, box(zoomIn.element()))).toBe(false);
    expect(
      Math.min(rect.left, rect.top, width - rect.right, height - rect.bottom),
    ).toBeGreaterThanOrEqual(10 - TOLERANCE);
    await userEvent.keyboard("{Escape}");
    await expect.element(layers).toHaveFocus();
    await expect.element(tracker).toBeVisible();
    if (width < height) await expect.element(handle).toHaveAttribute("data-snap-point", "0.5");
  },
);

test.each([
  [1440, 900],
  [390, 844],
])("at %i x %i touch keeps Map layers and its rows at 44 px", async (width, height) => {
  await page.viewport(width, height);
  await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await openApp("/fixture-land?x=100&y=50&res=0.5");
  const { layers, shortcuts, zoomIn } = cornerButtons();
  await expect.element(layers).toBeVisible();
  await expect.element(shortcuts).not.toBeInTheDocument();
  await settled();
  const anchor = box(layers.element());
  expectClose(anchor.width, 44, "touch width");
  expectClose(anchor.height, 44, "touch height");
  expectClose(box(zoomIn.element()).top - anchor.bottom, 8, "touch gap");
  if (width === 1440) expectClose(trackerBottom(), height - anchor.top + 10, "touch tracker");
  await layers.click();
  const panel = page.getByRole("dialog", { name: en.filters.layers });
  await expect.element(panel).toBeVisible();
  await settled();
  const rect = box(panel.element());
  expectClose(anchor.left - rect.right, 8, "touch popover gap");
  for (const name of [en.interior.onMap, en.filters.placeNames]) {
    const row = panel.getByRole("checkbox", { name }).element().closest("label")!;
    expectClose(box(row).height, 44, name);
  }
  expectClose(rect.height, 110, "two touch rows with inset and gap");
  expect(
    Math.min(rect.left, rect.top, width - rect.right, height - rect.bottom),
  ).toBeGreaterThanOrEqual(10 - TOLERANCE);
});

test("on a phone a full-height sheet takes the corner column out of sight and the tab order", async () => {
  await page.viewport(390, 844);
  await storeSave();
  await openApp(`/fixture-land?x=0&y=0&res=0.5&quest=${Q1}`);
  const { follow, layers, shortcuts, zoomIn, zoomOut, copyView, overviewToggle } = cornerButtons();
  const handle = page.getByRole("button", { name: en.layout.handle });
  const tracker = page.getByRole("region", { name: en.quests.tracker });
  await expect.element(tracker).toBeVisible();
  await expect.element(follow).toBeVisible();
  const sheet = handle.element().closest('[role="dialog"]')!;
  await settled();
  const corner = overviewToggle.element().closest("[data-map-cover]")!;
  expect(corner.hasAttribute("inert")).toBe(false);
  const controls = [follow, layers, shortcuts, zoomIn, zoomOut, copyView, overviewToggle].map(
    (control) => control.element() as HTMLElement,
  );

  await handle.click();
  await expect.poll(() => handle.element().getAttribute("data-snap-point")).toBe("0.5");
  await handle.click();
  await expect.poll(() => handle.element().getAttribute("data-snap-point")).toBe("1");
  await atRest(sheet);
  expect(corner.hasAttribute("inert")).toBe(true);
  await expect.element(tracker).not.toBeInTheDocument();
  for (const control of controls) {
    expect(getComputedStyle(control).visibility, control.ariaLabel ?? "").toBe("hidden");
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

// The tracker's bottom limit is a token the page resolves; a probe of that height shows it as drawn.
const trackerBottom = (): number => {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:absolute;visibility:hidden;width:1px;height:var(--spacing-w3-journal-bottom)";
  document.querySelector("[data-map-cover='right']")!.parentElement!.append(probe);
  const { height } = probe.getBoundingClientRect();
  probe.remove();
  return height;
};

test("the tracker's bottom limit tracks the corner column's top with and without Follow player", async () => {
  await page.viewport(1920, 1080);
  const { follow, layers, overviewToggle } = cornerButtons();
  const overviewCentre = page.getByRole("button", { name: en.overview.centre });

  await openApp("/fixture-land?x=100&y=50&res=0.5");
  await expect.element(overviewCentre).toBeVisible();
  await settled();
  await expect.element(follow).not.toBeInTheDocument();
  const gutter = 10;
  expectClose(
    trackerBottom(),
    1080 - box(layers.element()).top + gutter,
    "tracker bottom without Follow player",
  );
  expectClose(trackerBottom(), 282, "tracker bottom without Follow player, in px");

  // Hiding the overview inset changes nothing: the column alone sets the limit.
  await overviewToggle.click();
  await expect.element(overviewCentre).not.toBeInTheDocument();
  expectClose(trackerBottom(), 282, "tracker bottom with the inset hidden");
  await overviewToggle.click();
  await expect.element(overviewCentre).toBeVisible();

  await storeSave();
  await expect.element(follow).toBeVisible();
  await settled();
  expectClose(
    trackerBottom(),
    1080 - box(follow.element()).top + gutter,
    "tracker bottom with Follow player",
  );
  expectClose(trackerBottom(), 330, "tracker bottom with Follow player, in px");
});

test("in the World view at 1280 × 600 nothing overlaps the attribution", async () => {
  await page.viewport(1280, 600);
  const art = (stem: string) =>
    [1, 2, 3].map((ratio) => `data/ui/${stem}.${String(ratio).repeat(16)}.svg`);
  serve({
    ...SAVE_FILES,
    "/atlas.json": {
      ...(SAVE_FILES["/atlas.json"] as object),
      worldView: "data/world-view.ffffffffffffffff.json",
    },
    "/data/world-view.ffffffffffffffff.json": {
      source: {
        bundle: "startup.bundle",
        depotPath: "gameplay/gui_new/swf/worldmap/panel_worldmap.redswf",
        recordIndex: 0,
        contentHash: "0123456789abcdef",
      },
      view: [-600, -400, 1200, 900],
      backdrop: { files: art("world-backdrop"), box: [-1150, -750, 2300, 1500] },
      edge: { files: art("world-edge"), box: [-1165, -770, 2330, 1540] },
      hubs: [
        {
          hub: "fixture_land",
          region: "fixture-land",
          nameStringId: "9000000",
          rest: { files: art("world-fixture_land-rest"), box: [-550, 340, 175, 160] },
          label: { box: [-720, 400, 160, 36], align: "right", size: 26 },
        },
        {
          hub: "other_land",
          region: "other-land",
          nameStringId: "9000000",
          rest: { files: art("world-other_land-rest"), box: [350, -400, 175, 160] },
          label: { box: [520, -340, 260, 36], align: "left", size: 26 },
        },
      ],
    },
  });
  await openApp("/");
  await expect.element(page.getByRole("navigation", { name: en.home.regions })).toBeVisible();
  await expect.poll(() => document.querySelectorAll("[data-hub]").length).toBe(2);
  await document.fonts.ready;
  const footer = box(page.getByRole("contentinfo").element());
  expect(footer.bottom).toBeLessThanOrEqual(600 + TOLERANCE);
  for (const part of document.querySelectorAll("[data-hub], [data-hub] img, [data-label]")) {
    const rect = box(part);
    expect(rect.bottom, part.textContent ?? part.tagName).toBeLessThanOrEqual(
      footer.top + TOLERANCE,
    );
    expect(intersects(rect, footer), part.textContent ?? part.tagName).toBe(false);
  }
});
