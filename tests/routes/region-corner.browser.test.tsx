// Measured alignment of the bottom-right corner column, overview inset, Shortcuts button,
// phone sheet riding, and World view attribution clearance (docs/ui.md §§6.16, 6.19, 9.2, 9.4).
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { parseRegionSearch } from "../../src/state/url.ts";
import { CROSSING, prepare } from "../agent/fixture.ts";
import { atRest, fill, quiet, serve } from "../browser.ts";
import { card, counted, openApp, restoreUrl } from "../open-app.ts";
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
  vi.restoreAllMocks();
  restoreUrl();
  await clearSaves();
  await page.viewport(1920, 1080);
});

const cornerButtons = () => ({
  follow: page.getByRole("button", { name: en.save.followPlayer }),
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
    test(`at ${width} × ${height} the corner column, overview alignment, tooltips and left Shortcuts button lock within 0.5 px`, async () => {
      await page.viewport(width, height);
      await storeSave();
      const { router } = await openApp("/fixture-land?x=100&y=50&res=0.5");
      await expect.element(counted()).toBeVisible();
      const { follow, zoomIn, zoomOut, copyView, overviewToggle } = cornerButtons();
      const overviewCentre = page.getByRole("button", { name: en.overview.centre });
      const shortcuts = page.getByRole("button", { name: en.shortcuts.open });
      await expect.element(follow).toBeVisible();
      await expect.element(overviewCentre).toBeVisible();
      await expect.element(shortcuts).toBeVisible();
      await quiet();

      const followRect = box(follow.element());
      const zoomInRect = box(zoomIn.element());
      const zoomOutRect = box(zoomOut.element());
      const copyRect = box(copyView.element());
      const toggleRect = box(overviewToggle.element());
      const overviewFrame = overviewCentre.element().parentElement!.parentElement!;
      const overviewRect = box(overviewFrame);

      // Every button in the slim column is 40 × 40, anchored 16 px from the right edge.
      const expectedRight = width - 16;
      const expectedLeft = expectedRight - 40;
      for (const [name, rect] of [
        ["follow", followRect],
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

      // Vertical order and spacing: Follow -(8)-> ZoomIn -(0)-> ZoomOut -(8)-> Copy -(0)-> OverviewToggle, foot at H - 16.
      expectClose(zoomInRect.top - followRect.bottom, 8, "follow to zoomIn gap");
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

      // Shortcuts sits on the left side with the legend (x = 60), away from the right corner.
      const shortcutsRect = box(shortcuts.element());
      expectClose(shortcutsRect.left, 60, "shortcuts left");
      expect(shortcutsRect.right).toBeLessThan(width / 2);

      // With a card open, the card clears the column and the column never hides.
      await router.navigate({
        to: "/$region",
        params: { region: "fixture-land" },
        search: parseRegionSearch({ x: 100, y: 50, res: 0.5, sel: CROSSING }),
        replace: true,
      });
      await expect.element(card()).toBeVisible();
      await quiet();
      const cardRect = box(card().element());
      expect(cardRect.right).toBeLessThanOrEqual(box(zoomIn.element()).left - 10 + TOLERANCE);
      for (const control of [follow, zoomIn, zoomOut, copyView, overviewToggle]) {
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
    const { follow, zoomIn, zoomOut, copyView, overviewToggle } = cornerButtons();
    await router.navigate({
      to: "/$region",
      params: { region: "fixture-land" },
      search: parseRegionSearch({ x: 100, y: 50, res: 0.5, sel: CROSSING }),
      replace: true,
    });
    await expect.element(card()).toBeVisible();
    await quiet();
    const cardRect = box(card().element());
    const column = [follow, zoomIn, zoomOut, copyView, overviewToggle].map((control) =>
      box(control.element()),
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
  const { follow, zoomIn, zoomOut, copyView, overviewToggle } = cornerButtons();
  const handle = page.getByRole("button", { name: en.layout.handle });
  const sheet = handle.element().closest('[role="dialog"]')!;
  const corner = overviewToggle.element().closest("[data-map-cover]")!;
  await expect.element(follow).toBeVisible();
  await quiet();

  const checkColumnAboveSheet = (label: string, expectedSheetTop: number) => {
    const sheetRect = box(sheet);
    expectClose(sheetRect.top, expectedSheetTop, `${label} sheet top`);

    const followRect = box(follow.element());
    const zoomInRect = box(zoomIn.element());
    const zoomOutRect = box(zoomOut.element());
    const copyRect = box(copyView.element());
    const toggleRect = box(overviewToggle.element());

    // 36 × 36 buttons anchored 10 px from the right edge (390 - 10 = 380).
    for (const [name, rect] of [
      ["follow", followRect],
      ["zoomIn", zoomInRect],
      ["zoomOut", zoomOutRect],
      ["copyView", copyRect],
      ["overviewToggle", toggleRect],
    ] as const) {
      expectClose(rect.right, 380, `${label} ${name} right`);
      expectClose(rect.width, 36, `${label} ${name} width`);
      expectClose(rect.height, 36, `${label} ${name} height`);
    }
    expectClose(zoomInRect.top - followRect.bottom, 8, `${label} follow to zoomIn gap`);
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

test("on a phone a full-height sheet takes the corner column out of sight and the tab order", async () => {
  await page.viewport(390, 844);
  await storeSave();
  await openApp("/fixture-land?x=0&y=0&res=0.5");
  const { follow, zoomIn, zoomOut, copyView, overviewToggle } = cornerButtons();
  const handle = page.getByRole("button", { name: en.layout.handle });
  const sheet = handle.element().closest('[role="dialog"]')!;
  await expect.element(follow).toBeVisible();
  await quiet();
  const corner = overviewToggle.element().closest("[data-map-cover]")!;
  expect(corner.hasAttribute("inert")).toBe(false);
  const controls = [follow, zoomIn, zoomOut, copyView, overviewToggle].map(
    (control) => control.element() as HTMLElement,
  );

  await handle.click();
  await expect.poll(() => handle.element().getAttribute("data-snap-point")).toBe("0.5");
  await handle.click();
  await expect.poll(() => handle.element().getAttribute("data-snap-point")).toBe("1");
  await atRest(sheet);
  expect(corner.hasAttribute("inert")).toBe(true);
  for (const control of controls) {
    expect(getComputedStyle(control).visibility, control.ariaLabel ?? "").toBe("hidden");
    control.focus();
    expect(document.activeElement, `${control.ariaLabel} took focus`).not.toBe(control);
  }

  await handle.click();
  await expect.poll(() => handle.element().getAttribute("data-snap-point")).not.toBe("1");
  await atRest(sheet);
  expect(corner.hasAttribute("inert")).toBe(false);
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
  const { follow, zoomIn, overviewToggle } = cornerButtons();
  const overviewCentre = page.getByRole("button", { name: en.overview.centre });

  await openApp("/fixture-land?x=100&y=50&res=0.5");
  await expect.element(overviewCentre).toBeVisible();
  await quiet();
  await expect.element(follow).not.toBeInTheDocument();
  const gutter = 10;
  expectClose(
    trackerBottom(),
    1080 - box(zoomIn.element()).top + gutter,
    "tracker bottom without Follow player",
  );
  expectClose(trackerBottom(), 194, "tracker bottom without Follow player, in px");

  // Hiding the overview inset changes nothing: the column alone sets the limit.
  await overviewToggle.click();
  await expect.element(overviewCentre).not.toBeInTheDocument();
  expectClose(trackerBottom(), 194, "tracker bottom with the inset hidden");
  await overviewToggle.click();
  await expect.element(overviewCentre).toBeVisible();

  await storeSave();
  await expect.element(follow).toBeVisible();
  await quiet();
  expectClose(
    trackerBottom(),
    1080 - box(follow.element()).top + gutter,
    "tracker bottom with Follow player",
  );
  expectClose(trackerBottom(), 242, "tracker bottom with Follow player, in px");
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
