/// <reference types="@vitest/browser-playwright" />
// Below 64 rem the map fills the screen; one row sits over its top and the panels share a bottom
// sheet (upright) or a side panel (turned), docs/ui.md section 9.4.
import { Schema } from "effect";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { QuestIndex } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
import i18n from "../../src/i18n/i18n.ts";
import { FILES } from "../agent/fixture.ts";
import { atRest as elementAtRest, fill, settled, recordImages, serve } from "../browser.ts";
import { featureJson } from "../builders.ts";
import {
  card,
  categoryFilter,
  field,
  inOpenMap,
  map,
  openApp,
  pinFilter,
  repeatUntil,
  restoreUrl,
  saveUrl,
  showing,
  viewButton,
} from "../open-app.ts";
import { index } from "../quests/data.ts";
import { resultOption } from "../search-box.tsx";
import { drawnNames, watchRegionMap } from "./atlas.ts";

const FEATURE_FILE = "/data/regions/fixture-land/features.0000000000000000.json";
const QUEST_FILE = "/data/regions/fixture-land/quests.0123456789abcdef.json";
const STRINGS_FILE = "/data/strings/en.cccccccccccccccc.json";
const POSTS = 20;
const base = FILES[FEATURE_FILE] as { readonly features: ReadonlyArray<unknown> };
const strings = FILES[STRINGS_FILE] as { readonly strings: Readonly<Record<string, string>> };
const sample = Schema.encodeSync(QuestIndex)(index);
const POST = "fixture-land/RoadSign/fixture_post_3";
const CROSSING = "fixture-land/RoadSign/fixture_crossing";
// Enough places and quests that the result list and the journal overflow their room.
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
  // A floor in the URL opens its plan in the dialog while indoor maps are off.
  localStorage.setItem("atlas.interiorsOnMap.2", "false");
  serve(PHONE_FILES);
  recordImages();
  // Instant moves, so each check sees where the sheet and the camera end.
  await cdp().send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  if (i18n.language !== "en") await i18n.changeLanguage("en");
  await cdp().send("Emulation.setEmulatedMedia", { features: [] });
  await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await page.viewport(414, 896);
});

const bounds = (element: Element) => element.getBoundingClientRect();
const tab = (name: string) => page.getByRole("tab", { name });
const filtersTab = () => tab(en.filters.heading);
const questsTab = () => tab(en.layout.quests);
const placeTab = () => tab(en.layout.card);
const filtersPanel = () => page.getByRole("tabpanel", { name: en.filters.heading });
const journal = () => page.getByRole("region", { name: en.quests.heading });
const handle = () => page.getByRole("button", { name: en.layout.handle });
const openSearch = () => page.getByRole("button", { name: en.layout.openSearch });
const closeSearch = () => page.getByRole("button", { name: en.layout.closeSearch });
const snapOf = () => handle().element().getAttribute("data-snap-point");
const PEEK = "6.5rem";
// A press on a sheet that is still settling catches it as a drag, whose release snaps to the nearest
// height, so a second press waits until the sheet has come to rest: its top reads the same twice.
const atRest = () => elementAtRest(handle().element().closest('[role="dialog"]')!);

describe.each([
  [390, 844],
  [360, 740],
])("upright at %i × %i", (width, height) => {
  beforeEach(async () => {
    await page.viewport(width, height);
  });

  test("the sheet rests at its peek with the search field closed", async () => {
    await openApp("/fixture-land?x=0&y=0&res=0.5");
    await expect.element(map()).toBeVisible();
    // The handle becomes available once the drawer's lazy driver takes over.
    await expect.element(handle()).toBeVisible();
    await expect.element(field()).not.toBeInTheDocument();
    expect(snapOf()).toBe(PEEK);
  });

  test("the handle raises and lowers the sheet by press and by key", async () => {
    await openApp("/fixture-land?x=0&y=0&res=0.5");
    await expect.element(handle()).toBeVisible();
    // Each input waits for the sheet to rest at the height the last one chose, so none lands on a
    // snap that is still animating.
    await handle().click();
    await expect.poll(snapOf).toBe("0.5");
    await atRest();
    await handle().click();
    await expect.poll(snapOf).toBe("1");
    await atRest();
    handle().element().focus();
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(snapOf).toBe("0.5");
    await atRest();
    await userEvent.keyboard("{Home}");
    await expect.poll(snapOf).toBe(PEEK);
    await atRest();
    await userEvent.keyboard("{End}");
    await expect.poll(snapOf).toBe("1");
  });

  test("Filters and Quests raise the sheet to half height, and choosing the open tab keeps it there", async () => {
    await openApp("/fixture-land?x=0&y=0&res=0.5");
    await expect.element(filtersTab()).toBeVisible();
    await filtersTab().click();
    await expect.poll(snapOf).toBe("0.5");
    await expect.element(filtersTab()).toHaveAttribute("aria-selected", "true");
    await expect.element(showing(39, 39)).toBeVisible();
    await atRest();
    await questsTab().click();
    await expect.element(journal()).toBeVisible();
    expect(snapOf()).toBe("0.5");
    await questsTab().click();
    await settled();
    expect(snapOf()).toBe("0.5");
  });

  test("a selection brings its card to the front and up, keeps its place in view, and Close lowers the sheet", async () => {
    await openApp(`/fixture-land?x=0&y=0&res=0.5&sel=${POST}`);
    await expect.element(card()).toBeVisible();
    await expect.element(placeTab()).toHaveAttribute("aria-selected", "true");
    await expect.poll(snapOf).toBe("0.5");
    await expect.poll(() => inOpenMap(170, 200)).toBe(true);
    await card().getByRole("button", { name: en.feature.close }).click();
    await expect.element(card()).not.toBeInTheDocument();
    await expect.element(placeTab()).not.toBeInTheDocument();
    await expect.poll(snapOf).toBe(PEEK);
  });

  test("the search icon opens the field, a choice closes it, and Escape in the empty field closes it", async () => {
    await openApp("/fixture-land?x=0&y=0&res=0.5");
    await openSearch().click();
    await expect.element(field()).toHaveFocus();
    await expect.element(page.getByRole("link", { name: en.nav.worldMap })).not.toBeInTheDocument();
    await field().fill("fixture post 3");
    await resultOption("Fixture Post 3").click();
    await expect.element(field()).not.toBeInTheDocument();
    await expect.element(openSearch()).toHaveFocus();
    await expect.element(card()).toBeVisible();
    await expect.poll(() => new URLSearchParams(location.search).get("sel")).toBe(POST);
    await expect.poll(() => inOpenMap(170, 200)).toBe(true);

    await openSearch().click();
    await expect.element(field()).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect.element(field()).not.toBeInTheDocument();
    await expect.element(openSearch()).toHaveFocus();
    await openSearch().click();
    await closeSearch().click();
    await expect.element(openSearch()).toHaveFocus();
  });

  test("Escape closes View before lowering the sheet", async () => {
    await openApp("/fixture-land");
    await filtersTab().click();
    const toggle = viewButton();
    await toggle.click();
    await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
    await userEvent.keyboard("{Escape}");
    await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
    expect(snapOf()).toBe("0.5");
    await expect.element(toggle).toHaveFocus();
  });

  test("with focus inside the sheet Escape closes the card first, then lowers the sheet", async () => {
    await openApp(`/fixture-land?x=0&y=0&res=0.5&sel=${POST}`);
    const deselect = card().getByRole("button", { name: en.feature.close });
    await expect.element(deselect).toBeVisible();
    card().getByRole("button", { name: en.share.place }).element().focus();
    await userEvent.tab();
    await expect.element(deselect).toHaveFocus();
    const tip = page.getByRole("tooltip", { name: en.feature.close, exact: true });
    await expect.element(tip).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(tip).not.toBeInTheDocument();
    await expect.element(card()).not.toBeInTheDocument();
    await expect.poll(() => new URLSearchParams(location.search).get("sel")).toBeNull();
    await filtersTab().click();
    await expect.poll(snapOf).toBe("0.5");
    filtersTab().element().focus();
    await userEvent.keyboard("{Escape}");
    await expect.poll(snapOf).toBe(PEEK);
    // Nothing left to close: the sheet stays at its peek.
    await userEvent.keyboard("{Escape}");
    expect(snapOf()).toBe(PEEK);
  });

  test("Tab from the tabs into a resting sheet raises it to half height", async () => {
    await openApp("/fixture-land?x=0&y=0&res=0.5");
    await expect.element(filtersTab()).toBeVisible();
    expect(snapOf()).toBe(PEEK);
    filtersTab().element().focus();
    await userEvent.keyboard("{Tab}");
    await expect.poll(snapOf).toBe("0.5");
    const focused = document.activeElement;
    expect(filtersPanel().element().contains(focused)).toBe(true);
  });

  test("a place clicked under where the card rises comes above the sheet; one panned away stays away", async () => {
    // The crossing at (100, 50) shows 250 px below the middle, open while the sheet rests at its peek.
    const { router } = await openApp("/fixture-land?x=100&y=175&res=0.5");
    await expect.element(map()).toBeVisible();
    await settled();
    const box = bounds(map().element());
    await repeatUntil(
      () => userEvent.click(map(), { position: { x: box.width / 2, y: box.height / 2 + 250 } }),
      () => new URLSearchParams(location.search).get("sel") === CROSSING,
    );
    await expect.element(card()).toBeVisible();
    await expect.poll(snapOf).toBe("0.5");
    await expect.poll(() => inOpenMap(100, 50)).toBe(true);

    await router.navigate({
      to: "/$region",
      params: { region: "fixture-land" },
      search: (prev) => ({ ...prev, x: 2100 }),
      replace: true,
    });
    // Wait for moveend to replace the requested 2100 with the fixture's eastern edge.
    await expect.poll(() => new URLSearchParams(location.search).get("x")).toBe("256");
    const panned = location.search;
    expect(inOpenMap(100, 50)).toBe(false);
    await filtersTab().click();
    await handle().click();
    await expect.poll(snapOf).toBe("1");
    await placeTab().click();
    await settled();
    expect(location.search).toBe(panned);
  });

  test("a place in view beside the overview toggle comes above the sheet when a tab raises it", async () => {
    const { router } = await openApp(`/fixture-land?x=0&y=0&res=0.5&sel=${CROSSING}`);
    await expect.element(card()).toBeVisible();
    await userEvent.keyboard("f");
    await expect.element(filtersTab()).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("f");
    await expect.poll(snapOf).toBe(PEEK);
    await settled();
    const cover = page
      .getByRole("button", { name: en.overview.show })
      .element()
      .closest("[data-map-cover]");
    if (cover === null) throw new Error("Expected the overview toggle's box");
    const toggle = bounds(cover);
    const box = bounds(map().element());
    const res = Number(new URLSearchParams(location.search).get("res"));
    // Above the toggle, in the strip by the right edge where only the map lies.
    const [left, top] = [(toggle.left + toggle.right) / 2, toggle.top - 60];
    await router.navigate({
      to: "/$region",
      params: { region: "fixture-land" },
      search: (prev) => ({
        ...prev,
        x: 100 - (left - box.left - box.width / 2) * res,
        y: 50 + (top - box.top - box.height / 2) * res,
      }),
      replace: true,
    });
    await settled();
    expect(inOpenMap(100, 50)).toBe(true);
    const before = location.search;
    await userEvent.keyboard("f");
    await expect.poll(snapOf).toBe("0.5");
    await expect.poll(() => location.search).not.toBe(before);
    await expect.poll(() => inOpenMap(100, 50)).toBe(true);
  });

  test("F and Q raise their tab and lower it again; Escape closes the card first, then lowers the sheet", async () => {
    await openApp(`/fixture-land?x=0&y=0&res=0.5&sel=${POST}`);
    await expect.element(card()).toBeVisible();
    await expect.element(filtersTab()).toHaveAttribute("aria-keyshortcuts", "F");
    await expect.element(questsTab()).toHaveAttribute("aria-keyshortcuts", "Q");
    await userEvent.keyboard("f");
    await expect.element(filtersTab()).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("f");
    await expect.poll(snapOf).toBe(PEEK);
    await userEvent.keyboard("q");
    await expect.element(questsTab()).toHaveAttribute("aria-selected", "true");
    await expect.poll(snapOf).toBe("0.5");
    await userEvent.keyboard("{Escape}");
    await expect.element(card()).not.toBeInTheDocument();
    expect(snapOf()).toBe("0.5");
    await userEvent.keyboard("{Escape}");
    await expect.poll(snapOf).toBe(PEEK);
  });

  test("choosing a quest in search opens the journal tab in place of the tracker", async () => {
    await openApp("/fixture-land?x=0&y=0&res=0.5");
    await openSearch().click();
    await field().fill("Fixture Errand");
    await page.getByRole("option", { name: /^The Fixture Errand \(1\), / }).click();
    await expect.element(questsTab()).toHaveAttribute("aria-selected", "true");
    await expect
      .element(journal().getByRole("heading", { name: /^The Fixture Errand/ }))
      .toBeVisible();
    await expect.poll(snapOf).toBe("0.5");
    await expect
      .element(page.getByRole("region", { name: en.quests.tracker }))
      .not.toBeInTheDocument();
    handle().element().focus();
    // At its peek the journal hides and the tracker comes back over the map.
    await userEvent.keyboard("{Home}");
    await expect.poll(snapOf).toBe(PEEK);
    await expect.element(page.getByRole("region", { name: en.quests.tracker })).toBeVisible();
  });

  test("the attribution is at the end of the Filters tab, and the language switch is a control of the tab outside it", async () => {
    await openApp("/fixture-land?x=0&y=0&res=0.5");
    await expect.element(map()).toBeVisible();
    const notices = () =>
      [...document.querySelectorAll("footer")].filter((footer) => footer.checkVisibility());
    await filtersTab().click();
    await expect.element(showing(39, 39)).toBeVisible();
    const panel = filtersPanel().element();
    expect(notices()).toHaveLength(1);
    expect(panel.contains(notices()[0] ?? null)).toBe(true);
    const language = page.getByRole("button", {
      name: fill(en.language.choose, { name: "English" }),
    });
    expect(panel.contains(language.element())).toBe(true);
    expect(notices()[0]?.contains(language.element())).toBe(false);
  });
});

test.each([
  [390, 844],
  [360, 800],
])(
  "a named entrance offers Go inside and its guide as touch actions, with its found box apart, at %i × %i",
  async (width, height) => {
    await page.viewport(width, height);
    await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    const door = featureJson("fixture_cave_mouth", "Entrance", -108, -100, {
      nameStringId: "9000001",
    });
    serve({ ...PHONE_FILES, [FEATURE_FILE]: { region: "fixture-land", features: [door] } });
    await openApp("/fixture-land?x=-108&y=-100&res=2&sel=" + door.id);
    await expect.element(page.getByRole("button", { name: en.feature.goInside })).toBeVisible();
    await elementAtRest(page.getByRole("dialog", { name: en.layout.panels }).element());
    for (const language of ["en", "ru"]) {
      await i18n.changeLanguage(language);
      await settled();
      const actions = document.querySelector("[data-card-actions]")!;
      const targets = [
        ...actions.querySelectorAll<HTMLElement>(":scope > button, :scope > label, nav a"),
      ];
      // The found box moved to the header's top left (owner, 2026-12-12).
      expect(targets).toHaveLength(2);
      const labels = language === "ru" ? ru : en;
      const name = "Fixture Crossing";
      expect(targets[0]).toHaveAccessibleName(labels.feature.goInside);
      const check = page.getByRole("checkbox", {
        name: fill(labels.progress.markFeature, { name }),
      });
      await expect.element(check).toBeVisible();
      expect(actions.contains(check.element())).toBe(false);
      const guideName = fill(labels.guides.open, { name, wiki: labels.guides.fandom });
      expect(targets[1]).toHaveAccessibleName(guideName);
    }
    // Out of compact density the guide names its site in text, so it needs no tooltip.
    const guideName = fill(ru.guides.open, { name: "Fixture Crossing", wiki: ru.guides.fandom });
    await expect
      .element(page.getByRole("link", { name: guideName }))
      .toHaveTextContent(ru.guides.fandom);
    await expect
      .element(page.getByRole("tooltip", { name: ru.guides.fandom }))
      .not.toBeInTheDocument();
  },
);

test("in the upright sheet names keep clear of the half-height sheet and are placed above it", async () => {
  await page.viewport(390, 844);
  const regionMap = watchRegionMap();
  // At 2 px per metre the crossing lies 200 px below the map's middle, under the half-height
  // sheet; the post lies 100 px above it, so the selection moves no camera.
  await openApp(`/fixture-land?x=100&y=150&res=0.5&sel=${POST}`);
  await expect.element(card()).toBeVisible();
  await expect.poll(snapOf).toBe("0.5");
  await atRest();
  const olMap = regionMap();
  const sheet = bounds(handle().element().closest('[role="dialog"]')!);
  const [, crossingY = 0] = olMap.getPixelFromCoordinate([100, 50]);
  const [, postY = 0] = olMap.getPixelFromCoordinate([170, 200]);
  expect(crossingY).toBeGreaterThan(sheet.top);
  expect(postY).toBeLessThan(sheet.top);
  let named: ReadonlyArray<string> = [];
  olMap.on("postrender", ({ frameState }) => {
    named = drawnNames(olMap, frameState ?? undefined);
  });
  olMap.render();
  await expect.poll(() => named).toContain(POST);
  expect(named).not.toContain(CROSSING);
  // Lowered to its peek, the sheet uncovers the crossing, whose name is placed again.
  await card().getByRole("button", { name: en.feature.close }).click();
  await expect.poll(snapOf).toBe(PEEK);
  await atRest();
  olMap.render();
  await expect.poll(() => named).toContain(CROSSING);
});

describe.each([
  [390, 844],
  [844, 390],
])("with a touch screen at %i × %i", (width, height) => {
  test("the Key guide is gone", async () => {
    await page.viewport(width, height);
    await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    expect(matchMedia("(pointer: coarse)").matches).toBe(true);
    await openApp(`/fixture-land?x=0&y=0&res=0.5&sel=${POST}`);
    await expect.element(card()).toBeVisible();
    expect(page.getByRole("button", { name: en.shortcuts.open }).elements()).toHaveLength(0);
  });
});

describe.each([
  [844, 390],
  [740, 360],
])("turned at %i × %i", (width, height) => {
  beforeEach(async () => {
    await page.viewport(width, height);
  });

  test("a side panel holds the search and the tabs, with no sheet handle", async () => {
    await openApp("/fixture-land?x=0&y=0&res=0.5");
    await expect.element(map()).toBeVisible();
    const side = page.getByRole("complementary", { name: en.layout.panels }).element();
    expect(side.contains(openSearch().element())).toBe(true);
    expect(side.contains(filtersTab().element())).toBe(true);
    await expect.element(handle()).not.toBeInTheDocument();
  });

  test("the card and the journal open beside the map, and Q there shows the other tab", async () => {
    await openApp(`/fixture-land?x=0&y=0&res=0.5&sel=${POST}`);
    await expect.element(card()).toBeVisible();
    await expect.poll(() => inOpenMap(170, 200)).toBe(true);
    await questsTab().click();
    await expect.element(journal()).toBeVisible();
    // Q beside the map, where nothing lowers, shows the other tab.
    await userEvent.keyboard("q");
    await expect.element(filtersTab()).toHaveAttribute("aria-selected", "true");
    await expect.element(showing(39, 39)).toBeVisible();
  });
});

test("on a phone ArrowDown in the legend moves the focus to the next row", async () => {
  await page.viewport(360, 844);
  await openApp("/fixture-land?x=0&y=0&res=0.5");
  await expect.element(map()).toBeVisible();
  filtersTab().element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(showing(39, 39)).toBeVisible();
  categoryFilter(en.filters.category.exploration, "exploration").element().focus();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(pinFilter("Entrance", "Entrance")).toHaveFocus();
  expect(filtersPanel().element().contains(document.activeElement)).toBe(true);
});
