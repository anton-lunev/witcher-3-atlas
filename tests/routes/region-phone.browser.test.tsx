/// <reference types="@vitest/browser-playwright" />
// Below 64 rem the map stays in view whatever panel is open (docs/ui.md section 9.4).
import { Schema } from "effect";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { QuestIndex } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { FILES } from "../agent/fixture.ts";
import { quiet, recordImages, serve } from "../browser.ts";
import { featureJson } from "../builders.ts";
import { field, map, openApp, repeatUntil, restoreUrl, saveUrl, showing } from "../open-app.ts";
import { index } from "../quests/data.ts";

const FEATURE_FILE = "/data/regions/fixture-land/features.0000000000000000.json";
const QUEST_FILE = "/data/regions/fixture-land/quests.0123456789abcdef.json";
const STRINGS_FILE = "/data/strings/en.cccccccccccccccc.json";
const POSTS = 20;
const base = FILES[FEATURE_FILE] as { readonly features: ReadonlyArray<unknown> };
const strings = FILES[STRINGS_FILE] as { readonly strings: Readonly<Record<string, string>> };
const sample = Schema.encodeSync(QuestIndex)(index);
// Enough places and quests that the result list and the journal overflow the room above the map.
const PHONE_FILES: Readonly<Record<string, unknown>> = {
  ...FILES,
  [FEATURE_FILE]: {
    region: "fixture-land",
    features: [
      ...base.features,
      ...Array.from({ length: POSTS }, (_, i) =>
        featureJson(`fixture_post_${i}`, "RoadSign", 200 - i * 10, 200, {
          nameStringId: String(9000600 + i),
        }),
      ),
    ],
  },
  [QUEST_FILE]: {
    ...sample,
    quests: Array.from({ length: 12 }, (_, i) => ({
      ...sample.quests[0]!,
      id: `A0000000-00000000-00000001-${String(i).padStart(8, "0")}`,
    })),
  },
  [STRINGS_FILE]: {
    locale: "en",
    strings: {
      ...strings.strings,
      ...Object.fromEntries(
        Array.from({ length: POSTS }, (_, i) => [String(9000600 + i), `Fixture Post ${i}`]),
      ),
    },
  },
};

beforeEach(async () => {
  saveUrl();
  localStorage.clear();
  serve(PHONE_FILES);
  recordImages();
  // Instant reveals, so each check sees where the page ends.
  await cdp().send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await cdp().send("Emulation.setEmulatedMedia", { features: [] });
  await page.viewport(414, 896);
});

const bounds = (element: Element) => element.getBoundingClientRect();
const filtersButton = () => page.getByRole("button", { name: en.filters.heading });
const filtersPanel = () => page.getByRole("region", { name: en.filters.heading });
const results = () => page.getByRole("listbox", { name: en.search.results });
const journalToggle = () => page.getByRole("button", { name: en.quests.heading });
const journal = () => page.getByRole("region", { name: en.quests.heading });

/**
 * The height of the map that shows on screen, the least of three columns: the pixels where the map,
 * not a panel over it, is the topmost element.
 */
const clearMapHeight = (): number => {
  const element = map().element();
  const box = bounds(element);
  const columns = [box.left + 10, (box.left + box.right) / 2, box.right - 10];
  return Math.min(
    ...columns.map((x) => {
      let shown = 0;
      for (let y = 0; y < innerHeight; y++) {
        const top = document.elementFromPoint(x, y);
        if (top !== null && element.contains(top)) shown++;
      }
      return shown;
    }),
  );
};

/** Checks the map's clear share at the current scroll, at the top and at the bottom of the page. */
const expectMapKept = (): void => {
  const at = scrollY;
  const mapBox = bounds(map().element());
  for (const top of [at, 0, document.documentElement.scrollHeight]) {
    scrollTo({ top, behavior: "instant" });
    expect.soft(bounds(map().element()).top).toBe(mapBox.top);
    expect.soft(bounds(map().element()).bottom).toBe(mapBox.bottom);
    expect(clearMapHeight()).toBeGreaterThanOrEqual(innerHeight / 2);
  }
  scrollTo({ top: at, behavior: "instant" });
};

/** The element in `panel` that scrolls its content; it must move while the page stays put. */
const expectScrollsInside = (panel: Element): void => {
  const scroller = [panel, ...panel.querySelectorAll("*")].find(
    (element): element is HTMLElement =>
      element instanceof HTMLElement &&
      /auto|scroll/.test(getComputedStyle(element).overflowY) &&
      element.scrollHeight > element.clientHeight + 1,
  );
  expect(scroller).toBeDefined();
  if (scroller === undefined) return;
  const pageAt = scrollY;
  const before = scroller.scrollTop;
  scroller.scrollTop = before + 35;
  // The legend's list runs bottom to top, so it scrolls the other way.
  if (scroller.scrollTop === before) scroller.scrollTop = before - 35;
  expect(scroller.scrollTop).not.toBe(before);
  expect(scrollY).toBe(pageAt);
};

/** Whether `element` lies whole in the viewport above the fixed map. */
const aboveMap = (element: Element): boolean =>
  bounds(element).top > -1 && bounds(element).bottom < bounds(map().element()).top + 1;

describe.each([
  [390, 844],
  [360, 740],
])("at %i × %i", (width, height) => {
  beforeEach(async () => {
    await page.viewport(width, height);
  });

  test("with Filters open the map keeps half the screen and the legend scrolls inside", async () => {
    await openApp("/fixture-land?x=0&y=0&res=0.5");
    await expect.element(map()).toBeVisible();
    await filtersButton().click();
    await expect.element(showing(23, 23)).toBeVisible();
    const panel = filtersPanel().element();
    await expect.poll(() => aboveMap(panel)).toBe(true);
    expect(aboveMap(filtersButton().element())).toBe(true);
    // The legend scrolls in an inner box, so the outer one clips sideways rather than scrolling.
    const wrapper = panel.firstElementChild;
    expect(wrapper !== null && getComputedStyle(wrapper).overflowX).toBe("clip");
    expectMapKept();
    expectScrollsInside(panel);
  });

  test("with search results open the map keeps half the screen and the list scrolls inside", async () => {
    await openApp("/fixture-land?x=0&y=0&res=0.5");
    await expect.element(map()).toBeVisible();
    await field().fill("fixture post");
    await expect.element(results()).toBeVisible();
    const list = results().element();
    expect(aboveMap(list)).toBe(true);
    expectMapKept();
    expectScrollsInside(list);
  });

  test("with the journal open the map keeps half the screen and the journal scrolls inside", async () => {
    await openApp("/fixture-land?x=0&y=0&res=0.5");
    await expect.element(map()).toBeVisible();
    await journalToggle().click();
    await expect.element(journal()).toBeVisible();
    const panel = journal().element();
    await expect.poll(() => aboveMap(panel)).toBe(true);
    expect(aboveMap(journalToggle().element())).toBe(true);
    expectMapKept();
    expectScrollsInside(panel);
  });

  test("a pinned floor preview stays on its place on the map while the page scrolls", async () => {
    await openApp("/fixture-land?x=-80&y=-100&res=0.5");
    await expect.poll(() => map().element().querySelector("canvas")).not.toBeNull();
    await quiet();
    await journalToggle().click();
    await expect.element(journal()).toBeVisible();
    const preview = page.getByRole("figure", { name: en.interior.preview });
    await repeatUntil(
      () => {
        const box = bounds(map().element());
        const touch = {
          bubbles: true,
          cancelable: true,
          clientX: box.left + box.width / 2,
          clientY: box.top + box.height / 2,
          pointerId: 1,
          pointerType: "touch",
          isPrimary: true,
          button: 0,
        };
        map()
          .element()
          .querySelector(".ol-viewport")
          ?.dispatchEvent(new PointerEvent("pointerdown", touch));
        document.dispatchEvent(new PointerEvent("pointerup", touch));
      },
      () => preview.elements().length > 0,
    );
    await expect
      .element(preview.getByRole("button", { name: en.interior.openPreview }))
      .toBeVisible();
    const before = bounds(preview.element());
    const mapBefore = bounds(map().element());
    const at = scrollY;
    scrollTo({ top: at > 0 ? 0 : document.documentElement.scrollHeight, behavior: "instant" });
    expect(scrollY).not.toBe(at);
    await quiet();
    expect(bounds(map().element()).top).toBe(mapBefore.top);
    const after = bounds(preview.element());
    expect(after.top).toBe(before.top);
    expect(after.left).toBe(before.left);
  });
});

/** Whether the centre of `element` is on screen and not covered, as a tap there would find it. */
const tappable = (element: Element): boolean => {
  const box = bounds(element);
  const x = (box.left + box.right) / 2;
  const y = (box.top + box.bottom) / 2;
  if (y < 0 || y > innerHeight) return false;
  const top = document.elementFromPoint(x, y);
  return top !== null && element.contains(top);
};

/** The number of result rows wholly visible in the list's box. */
const visibleRows = (): number => {
  const list = bounds(results().element());
  return [...results().element().querySelectorAll('[role="option"]')].filter((option) => {
    const row = bounds(option);
    return row.top >= list.top - 1 && row.bottom <= Math.min(list.bottom, innerHeight) + 1;
  }).length;
};

test("with the on-screen keyboard up the result list keeps three rows", async () => {
  await page.viewport(390, 844);
  await openApp("/fixture-land?x=0&y=0&res=0.5");
  await expect.element(map()).toBeVisible();
  // The keyboard shrinks the visual viewport, which the list's room is measured in; svh stays.
  vi.spyOn(VisualViewport.prototype, "height", "get").mockReturnValue(innerHeight - 340);
  await field().fill("fixture post");
  await expect.element(results()).toBeVisible();
  await expect.poll(visibleRows).toBeGreaterThanOrEqual(3);
});

describe.each([
  [360, 640],
  [375, 553],
  [320, 512],
])("at %i × %i, a phone with browser toolbars", (width, height) => {
  test("Filters and the journal's title show without scrolling", async () => {
    await page.viewport(width, height);
    await openApp("/fixture-land?x=0&y=0&res=0.5");
    await expect.element(map()).toBeVisible();
    const mapBox = bounds(map().element());
    expect(mapBox.height).toBeCloseTo(Math.min(0.55 * height, height - 232) - 1, 0);
    const notice = page.getByRole("contentinfo");
    await expect.element(notice.getByText(en.about.notice)).toBeVisible();
    expect(bounds(notice.element()).top).toBeGreaterThanOrEqual(mapBox.top);
    await document.fonts.ready;
    expect(bounds(notice.element()).height).toBeLessThanOrEqual(40);
    expect(tappable(notice.getByRole("link", { name: en.nav.about }).element())).toBe(true);
    expect(scrollY).toBe(0);
    expect(tappable(filtersButton().element())).toBe(true);
    expect(tappable(journalToggle().element())).toBe(true);
  });
});

describe("at 844 × 390, a phone held sideways", () => {
  beforeEach(async () => {
    await page.viewport(844, 390);
  });

  test("the result list shows three rows", async () => {
    await openApp("/fixture-land?x=0&y=0&res=0.5");
    await expect.element(map()).toBeVisible();
    await field().fill("fixture post");
    await expect.element(results()).toBeVisible();
    await expect.poll(visibleRows).toBeGreaterThanOrEqual(3);
  });

  test("the open filter panel shows the whole legend, which scrolls inside", async () => {
    await openApp("/fixture-land?x=0&y=0&res=0.5");
    await expect.element(map()).toBeVisible();
    await filtersButton().click();
    await expect.element(showing(23, 23)).toBeVisible();
    const panel = filtersPanel().element();
    await expect.poll(() => bounds(panel).bottom <= innerHeight + 1).toBe(true);
    expect(bounds(panel).top).toBeGreaterThanOrEqual(-1);
    // One scroller, the legend's own: the panel around it does not cut it short.
    const scrollers = [...panel.querySelectorAll("*")].filter(
      (element) =>
        /auto|scroll/.test(getComputedStyle(element).overflowY) &&
        element.scrollHeight > element.clientHeight + 1,
    );
    expect(scrollers).toHaveLength(1);
    expectScrollsInside(panel);
  });

  test("the open journal is at least 200 px tall, in view, and scrolls inside", async () => {
    await openApp("/fixture-land?x=0&y=0&res=0.5");
    await expect.element(map()).toBeVisible();
    await journalToggle().click();
    await expect.element(journal()).toBeVisible();
    const panel = journal().element();
    expect(bounds(panel).height).toBeGreaterThanOrEqual(200);
    await expect.poll(() => bounds(panel).bottom <= innerHeight + 1).toBe(true);
    expect(bounds(panel).top).toBeGreaterThanOrEqual(-1);
    expectScrollsInside(panel);
  });
});

test("the fixed map is sized in svh, so a collapsing browser toolbar does not resize it", async () => {
  await page.viewport(390, 844);
  await openApp("/fixture-land?x=0&y=0&res=0.5");
  await expect.element(map()).toBeVisible();
  const box = map().element().parentElement;
  expect(box !== null && getComputedStyle(box).position).toBe("fixed");
  const rules = [...document.styleSheets].flatMap((sheet) => {
    const flat = (rule: CSSRule): CSSRule[] =>
      rule instanceof CSSGroupingRule ? [...rule.cssRules].flatMap(flat) : [rule];
    return [...sheet.cssRules].flatMap(flat);
  });
  const height = rules.find(
    (rule): rule is CSSStyleRule =>
      rule instanceof CSSStyleRule && rule.selectorText.includes("phone-map\\:h-w3-phone-map"),
  )?.style.height;
  const value = height?.startsWith("var(")
    ? getComputedStyle(document.documentElement).getPropertyValue("--spacing-w3-phone-map")
    : height;
  expect(value).toContain("svh");
  expect(value).not.toContain("dvh");
});

describe.each([320, 360, 390])("at %i px wide over a fixed map", (width) => {
  test("the legend's scroller never scrolls sideways and shows a focused row's whole outline", async () => {
    await page.viewport(width, 844);
    await openApp("/fixture-land?x=0&y=0&res=0.5");
    await expect.element(map()).toBeVisible();
    filtersButton().element().focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(showing(23, 23)).toBeVisible();
    const scroller = filtersPanel().element().firstElementChild?.firstElementChild;
    if (!(scroller instanceof HTMLElement)) throw new Error("Expected the legend's scroller");
    expect(scroller.scrollWidth).toBe(scroller.clientWidth);
    await userEvent.keyboard("{Tab}");
    const row = document.activeElement;
    if (!(row instanceof HTMLElement) || !scroller.contains(row)) throw new Error("Expected a row");
    expect(row.matches(":focus-visible")).toBe(true);
    const style = getComputedStyle(row);
    const reach = Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);
    expect(reach).toBeGreaterThan(0);
    const outline = bounds(row);
    const box = bounds(scroller);
    expect(outline.left - reach).toBeGreaterThanOrEqual(box.left);
    expect(outline.right + reach).toBeLessThanOrEqual(box.right);
    expect(scroller.scrollLeft).toBe(0);
  });
});
