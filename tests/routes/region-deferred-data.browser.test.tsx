/// <reference types="@vitest/browser-playwright" />
// Deferred loading of herbs.json and gwent.json: immediate when state needs them, otherwise idle
// after the map's first paint, with no Herbs section jump and immediate paired-player dedup.
import { Schema } from "effect";
import { AtomRegistry } from "effect/reactivity";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { AtlasEntry } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { prepareRegion } from "../../src/ui/prepare.ts";
import { CATALOG_FILES, PLACES, prepare } from "../agent/fixture.ts";
import { featureJson } from "../builders.ts";
import { fill, requestedUrls, serve, urlOf } from "../browser.ts";
import { BESTIARY, DROWNERS, MONSTERS } from "../monsters/data.ts";
import { card, categoryFilter, openApp, restoreUrl, showing } from "../open-app.ts";

const atlas = Schema.decodeUnknownSync(AtlasEntry)(CATALOG_FILES["/atlas.json"]);
const HERBS_URL = Object.keys(CATALOG_FILES).find((url) => url.includes("/herbs."))!;
const GWENT_URL = `/${atlas.gwent!}`;
const FEATURES_URL = Object.keys(CATALOG_FILES).find((url) => url.includes("/features."))!;
const HERB_SEL = "fixture-land/W3Herb/fixture_root/-90/-100/-3";
const SMITH_SEL = "fixture-land/Blacksmith/fixture_smith";
const PAIRED_PLAYER_SEL = "fixture-land/GwentPlayer/fixture_smith";
// Fixture Root (herb item) and Fixture Lute Card (Gwent card) in CATALOG_FILES.
const HERB_ITEM = 9000700;
// The Herbs group's header, which starts folded (docs/ui.md section 6.5).
const herbsFold = () =>
  page.getByRole("button", {
    name: fill(en.filters.groupRows, { name: en.catalog.herbs }),
    exact: true,
  });
const GWENT_CARD_ITEM = 9000901;

// Adds a GwentPlayer pin paired with fixture_smith via `pairedMerchants` so pairing dedup can be
// verified before gwent.json loads.
const DEFERRED_FILES: Readonly<Record<string, unknown>> = {
  ...CATALOG_FILES,
  [FEATURES_URL]: {
    region: "fixture-land",
    features: [
      ...PLACES,
      {
        ...featureJson("fixture_smith", "GwentPlayer", 60, -40, { nameStringId: "9000902" }),
        pairedMerchants: [SMITH_SEL],
      },
    ],
  },
};

function holdIdleCallbacks() {
  const pending = new Map<number, IdleRequestCallback>();
  let nextId = 1;
  vi.spyOn(globalThis, "requestIdleCallback").mockImplementation((cb) => {
    const id = nextId++;
    pending.set(id, cb);
    return id;
  });
  vi.spyOn(globalThis, "cancelIdleCallback").mockImplementation((id) => {
    pending.delete(id);
  });
  return {
    get count() {
      return pending.size;
    },
    flush() {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const cb of callbacks) {
        cb({ didTimeout: false, timeRemaining: () => 50 });
      }
    },
  };
}

describe("deferred map data", () => {
  beforeEach(async () => {
    await prepare();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    restoreUrl();
  });

  test("a resting phone sheet only requests encounters when Filters is opened", async () => {
    await page.viewport(390, 844);
    const spy = serve(DEFERRED_FILES);
    const registry = AtomRegistry.make();
    prepareRegion(registry, atlas.regions[0]!.id, "region");
    await openApp("/fixture-land", registry);
    const filters = page.getByRole("tab", { name: en.filters.heading });
    await expect.element(filters).toBeVisible();
    await expect.poll(() => requestedUrls(spy)).toContain(FEATURES_URL);
    const encounters = `/data/regions/fixture-land/${MONSTERS}`;
    expect(requestedUrls(spy)).not.toContain(encounters);
    expect(requestedUrls(spy)).not.toContain(`/${BESTIARY}`);
    await filters.click();
    await expect
      .element(page.getByRole("button", { name: en.monster.layer, exact: true }))
      .toBeVisible();
    await expect.poll(() => requestedUrls(spy)).toContain(encounters);
    await expect.poll(() => requestedUrls(spy)).toContain(`/${BESTIARY}`);
  });

  test.each(["layer", "link"])(
    "the monster %s loads encounters with Filters closed",
    async (via) => {
      await page.viewport(390, 844);
      if (via === "layer")
        localStorage.setItem(
          "atlas.filters",
          JSON.stringify({ hiddenCategories: [], hiddenExpansions: [], monsters: true }),
        );
      const spy = serve(DEFERRED_FILES);
      await openApp(
        via === "link" ? `/fixture-land?sel=${encodeURIComponent(DROWNERS)}` : "/fixture-land",
      );
      await expect
        .poll(() => requestedUrls(spy))
        .toContain(`/data/regions/fixture-land/${MONSTERS}`);
      await expect.poll(() => requestedUrls(spy)).toContain(`/${BESTIARY}`);
    },
  );

  test("neither herbs.json nor gwent.json loads eagerly; Herbs shows without jump, paired player is deduped immediately, and both load at idle", async () => {
    const idle = holdIdleCallbacks();
    const spy = serve(DEFERRED_FILES);
    await openApp("/fixture-land");

    // The Herbs header renders immediately from manifest.hasHerbs before herbs.json loads.
    await expect.element(herbsFold()).toBeVisible();
    // Paired GwentPlayer pin is already deduplicated before gwent.json loads (10 pins, not 11).
    await expect.element(showing(10, 10)).toBeVisible();

    // Wait for both post-paint idle callbacks to register (2 rAFs after map ready).
    await expect.poll(() => idle.count).toBeGreaterThanOrEqual(2);

    // Neither file was fetched eagerly (even though the Gwent tab is mounted inside hidden Activity).
    expect(requestedUrls(spy)).not.toContain(HERBS_URL);
    expect(requestedUrls(spy)).not.toContain(GWENT_URL);

    // Once idle runs, both prefetch in the background. A loaded run can register one of the two
    // callbacks after the first flush, so each poll runs whatever idle work is pending.
    const flushed = () => {
      idle.flush();
      return requestedUrls(spy);
    };
    await expect.poll(flushed).toContain(HERBS_URL);
    await expect.poll(flushed).toContain(GWENT_URL);
  });

  test("a short touch keeps its pressed state through the next paint without selecting the tab", async () => {
    serve(DEFERRED_FILES);
    await openApp("/fixture-land");
    const tab = page.getByRole("tab", { name: en.items.browse.heading, exact: true });
    await expect.element(tab).toBeVisible();
    const element = tab.element();
    const target = element.firstElementChild ?? element;
    const touch = { bubbles: true, isPrimary: true, pointerType: "touch" };
    target.dispatchEvent(new PointerEvent("pointerdown", touch));
    target.dispatchEvent(new PointerEvent("pointercancel", touch));
    expect(element.hasAttribute("data-touch-press")).toBe(false);
    target.dispatchEvent(new PointerEvent("pointerdown", touch));
    target.dispatchEvent(new PointerEvent("pointerup", touch));
    expect(element.hasAttribute("data-touch-press")).toBe(true);
    await new Promise<number>((resolve) => requestAnimationFrame(resolve));
    expect(element.hasAttribute("data-touch-press")).toBe(true);
    expect(element.getAttribute("aria-selected")).toBe("false");
    await new Promise<number>((resolve) => requestAnimationFrame(resolve));
    expect(element.hasAttribute("data-touch-press")).toBe(false);
  });

  test("intent on the Items tab starts search once without changing the panel", async () => {
    holdIdleCallbacks();
    const spy = serve(DEFERRED_FILES);
    await openApp("/fixture-land");
    const tab = page.getByRole("tab", { name: en.items.browse.heading, exact: true });
    await expect.element(tab).toBeVisible();
    const searches = () => requestedUrls(spy).filter((url) => url === `/${atlas.search}`);
    expect(searches()).toHaveLength(0);
    for (const type of ["touchstart", "touchmove", "touchend", "scroll"])
      tab.element().dispatchEvent(new Event(type, { bubbles: true }));
    expect(searches()).toHaveLength(0);
    await tab.hover();
    await expect.poll(searches).toHaveLength(1);
    await expect.element(tab).toHaveAttribute("aria-selected", "false");
    await tab.click();
    await expect.element(tab).toHaveAttribute("aria-selected", "true");
    expect(searches()).toHaveLength(1);
  });

  test("Items keeps the current panel until the first rows arrive", async () => {
    const spy = serve(DEFERRED_FILES);
    const fetchFile = spy.getMockImplementation()!;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    spy.mockImplementation(async (input, init) => {
      const response = await fetchFile(input, init);
      if (urlOf(input) === "/" + atlas.search) await gate;
      return response;
    });
    try {
      await openApp("/fixture-land");
      const tab = page.getByRole("tab", { name: en.items.browse.heading, exact: true });
      await expect.element(tab).toBeVisible();
      const herbs = herbsFold();
      await expect.element(herbs).toBeVisible();
      const retained = herbs.element().closest('[role="tabpanel"]')!;
      await tab.click();
      await expect.element(tab).toHaveAttribute("aria-busy", "true");
      expect(retained.checkVisibility()).toBe(true);
      expect(retained.hasAttribute("inert")).toBe(true);
      expect(retained.getAttribute("aria-busy")).toBe("true");
      release();
      await expect.element(tab).toHaveAttribute("aria-selected", "true");
      await expect.element(tab).not.toHaveAttribute("aria-busy");
      expect(retained.hasAttribute("inert")).toBe(false);
      expect(retained.hasAttribute("aria-busy")).toBe(false);
    } finally {
      release();
    }
  });

  test("herbs.json loads immediately when the Herbs section is opened", async () => {
    holdIdleCallbacks();
    const spy = serve(DEFERRED_FILES);
    await openApp("/fixture-land");
    const herbsButton = herbsFold();
    await expect.element(herbsButton).toBeVisible();
    expect(requestedUrls(spy)).not.toContain(HERBS_URL);

    await herbsButton.click();
    await expect.poll(() => requestedUrls(spy)).toContain(HERBS_URL);
    await expect.element(page.getByRole("button", { name: /Fixture Root/ })).toBeVisible();

    const eye = categoryFilter(en.catalog.herbs, "herbs");
    await herbsButton.click();
    await expect.element(herbsButton).toHaveAttribute("aria-expanded", "false");
    await expect.element(eye).toBeEnabled();
    await eye.click();
    await expect.element(eye).toHaveAttribute("aria-pressed", "true");
    expect(requestedUrls(spy).filter((url) => url === HERBS_URL)).toHaveLength(1);
  });

  test("herbs.json loads immediately when pickedHerbs is restored from storage", async () => {
    holdIdleCallbacks();
    localStorage.setItem("atlas.herbs", JSON.stringify(["fixture_root"]));
    const spy = serve(DEFERRED_FILES);
    await openApp("/fixture-land");

    await expect.poll(() => requestedUrls(spy)).toContain(HERBS_URL);
    // The restored herb pin is counted in the legend (10 base + 1 herb = 11).
    await expect.element(showing(11, 11)).toBeVisible();
  });

  test.each([
    ["herb", HERB_ITEM, HERBS_URL, "Fixture Root"],
    ["Gwent card", GWENT_CARD_ITEM, GWENT_URL, "Fixture Lute Card"],
  ] as const)("a %s item link shows its sources before idle", async (_, item, file, name) => {
    holdIdleCallbacks();
    const spy = serve(DEFERRED_FILES);
    await openApp(`/fixture-land?item=${item}`);
    await expect.poll(() => requestedUrls(spy)).toContain(file);
    await expect
      .element(page.getByRole("heading", { name: fill(en.items.heading, { name }) }))
      .toBeVisible();
  });

  test("gwent.json loads immediately when the Gwent tab becomes visible", async () => {
    holdIdleCallbacks();
    const spy = serve(DEFERRED_FILES);
    await openApp("/fixture-land");
    const gwentTab = page.getByRole("tab", { name: en.gwent.checklist.heading });
    await expect.element(gwentTab).toBeVisible();
    expect(requestedUrls(spy)).not.toContain(GWENT_URL);

    await gwentTab.click();
    await expect.poll(() => requestedUrls(spy)).toContain(GWENT_URL);
    await expect.element(page.getByText("Fixture Lute Card")).toBeVisible();
  });

  test.each([
    ["herb", HERB_SEL, HERBS_URL, () => card().getByRole("heading", { name: /Fixture Root/ })],
    [
      "paired merchant",
      SMITH_SEL,
      GWENT_URL,
      () => card().getByRole("region", { name: en.gwent.section }),
    ],
    [
      "Gwent player",
      PAIRED_PLAYER_SEL,
      GWENT_URL,
      () => card().getByRole("heading", { name: /Fixture Card Player/ }),
    ],
  ] as const)("a %s pin link opens the card before idle", async (_, selection, file, details) => {
    holdIdleCallbacks();
    const spy = serve(DEFERRED_FILES);
    await openApp(`/fixture-land?sel=${encodeURIComponent(selection)}`);
    await expect.poll(() => requestedUrls(spy)).toContain(file);
    await expect.element(details()).toBeVisible();
  });
});
