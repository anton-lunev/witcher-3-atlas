import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import i18n from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
import { readMapTokens } from "../../src/map/tokens.ts";
import { fill, layerOf, manifestOf, settled, recordImages, serve } from "../browser.ts";
import { featureJson, FIXTURE_INTERIORS } from "../builders.ts";
import { openApp, param, restoreUrl, saveUrl } from "../open-app.ts";
import { resultOption } from "../search-box.tsx";

const UPSTAIRS = "fixture-land/RoadSign/fixture_upstairs";
const FILTERS_ID = "1065949";
const manifest = manifestOf("fixture-land", [{ ...layerOf("regional"), resolutions: [1, 0.5] }]);

const files: Readonly<Record<string, unknown>> = {
  "/atlas.json": {
    schemaVersion: 1,
    gameBuild: "0.0.0.1",
    regions: [
      {
        id: "fixture-land",
        manifest: "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json",
        nameStringIds: ["9000000"],
      },
    ],
    locales: [
      { tag: "en", table: "en", strings: "data/strings/en.cccccccccccccccc.json" },
      { tag: "ru", table: "ru", strings: "data/strings/ru.cccccccccccccccc.json" },
    ],
    coverage: "data/coverage.dddddddddddddddd.json",
    legend: "data/legend.eeeeeeeeeeeeeeee.json",
  },
  "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": {
    ...manifest,
    files: { ...manifest.files, interiors: "interiors.9999999999999999.json" },
  },
  "/data/regions/fixture-land/features.0000000000000000.json": {
    region: "fixture-land",
    features: [
      featureJson("fixture_crossing", "RoadSign", 100, 50, { nameStringId: "9000001" }),
      featureJson("fixture_upstairs", "RoadSign", -100, -149, {
        z: 24,
        nameStringId: "9000002",
        floorId: "house.2",
      }),
    ],
  },
  "/data/regions/fixture-land/interiors.9999999999999999.json": {
    region: "fixture-land",
    interiors: FIXTURE_INTERIORS,
  },
  "/data/legend.eeeeeeeeeeeeeeee.json": {
    pinTypes: [{ pinType: "RoadSign" }],
    categories: [
      { id: "general" },
      { id: "exploration" },
      { id: "buffs" },
      { id: "other" },
      { id: "hidden" },
    ],
  },
  "/data/strings/en.cccccccccccccccc.json": {
    locale: "en",
    strings: {
      "9000000": "Fixture Land",
      "9000001": "Fixture Crossing",
      "9000002": "Upstairs Shrine",
      [FILTERS_ID]: "Filters",
    },
  },
  // Made-up Russian, as the extract's `ru` file holds it; the filters heading is a mapped ID.
  "/data/strings/ru.cccccccccccccccc.json": {
    locale: "ru",
    gameUi: { "filters.heading": FILTERS_ID },
    strings: {
      "9000000": "Фикстурный край",
      "9000001": "Перекрёсток Łódź",
      "9000002": "Верхнее святилище",
      [FILTERS_ID]: "Фильтры фикстуры",
    },
  },
};

beforeEach(async () => {
  saveUrl();
  localStorage.clear();
  localStorage.setItem("atlas.legendOpen", "true");
  await page.viewport(1440, 900);
  recordImages();
});
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await i18n.changeLanguage("en");
  // The overlay lives in the shared i18next instance, so the next test starts from the catalogue.
  i18n.addResource("ru", "ui", "filters.heading", ru.filters.heading, { silent: true });
  document.documentElement.lang = "en";
  await page.viewport(414, 896);
});

const open = async (url = "/fixture-land?x=100&y=50&res=0.5") => {
  serve(files);
  const opened = await openApp(url);
  await expect.element(page.getByRole("heading", { name: "Fixture Land" })).toBeInTheDocument();
  await settled();
  return opened;
};
const trigger = (name: string, label: string) =>
  page.getByRole("button", { name: fill(label, { name }), exact: true });
const switchTo = async (from: [string, string], to: string) => {
  await trigger(...from).click();
  await page.getByRole("menuitemradio", { name: to, exact: true }).click();
};
const toRussian = async () => {
  await switchTo(["English", en.language.choose], "Русский");
  await expect.poll(() => document.documentElement.lang).toBe("ru");
};

test("the switch shows each language in itself and changes the page without a reload", async () => {
  await open();
  Object.assign(window, { atlasNotReloaded: true });
  await trigger("English", en.language.choose).click();
  const items = page.getByRole("menuitemradio");
  await expect.element(items.first()).toBeVisible();
  expect(items.elements().map((item) => [item.textContent, item.getAttribute("lang")])).toEqual([
    ["English", "en"],
    ["Русский", "ru"],
  ]);
  await expect.element(page.getByRole("menuitemradio", { name: "English" })).toBeChecked();
  await page.getByRole("menuitemradio", { name: "Русский", exact: true }).click();
  await expect.poll(() => document.documentElement.lang).toBe("ru");
  expect("atlasNotReloaded" in window).toBe(true);
  // Game text from the `ru` strings file, the game's own word over the catalogue's for a mapped
  // key, and the catalogue's drafted line for the rest.
  await expect.element(page.getByRole("heading", { name: "Фикстурный край" })).toBeInTheDocument();
  await expect.element(page.getByRole("tab", { name: "Фильтры фикстуры" })).toBeVisible();
  await expect.element(page.getByRole("combobox", { name: ru.search.label })).toBeVisible();
  await expect.element(trigger("Русский", ru.language.choose)).toBeVisible();
  expect(JSON.parse(localStorage.getItem("atlas.locale") ?? "null")).toBe("ru");

  await switchTo(["Русский", ru.language.choose], "English");
  await expect.poll(() => document.documentElement.lang).toBe("en");
  await expect.element(page.getByRole("tab", { name: en.filters.heading })).toBeVisible();
  await expect.element(page.getByRole("heading", { name: "Fixture Land" })).toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem("atlas.locale") ?? "null")).toBe("en");
});

test("a fast switch keeps the last pick: English picked while Russian loads wins, and is stored", async () => {
  await open();
  const fetches = vi.mocked(fetch);
  const answer = fetches.getMockImplementation();
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let landed: Promise<unknown> = Promise.resolve();
  fetches.mockImplementation((input, init) => {
    const response = answer?.(input, init) ?? Promise.reject(new Error("no answer"));
    if (!String(input instanceof Request ? input.url : input).includes("/strings/ru.")) {
      return response;
    }
    landed = gate.then(() => response);
    return landed as Promise<Response>;
  });
  await switchTo(["English", en.language.choose], "Русский");
  // The menu shows the pending pick at once, marked busy, while the page is still English.
  const pending = trigger("Русский", en.language.choose);
  await expect.element(pending).toHaveAttribute("aria-busy", "true");
  expect(document.documentElement.lang).toBe("en");
  await pending.click();
  await page.getByRole("menuitemradio", { name: "English", exact: true }).click();
  await expect
    .element(trigger("English", en.language.choose))
    .toHaveAttribute("aria-busy", "false");
  release();
  await landed;
  await settled();
  expect(document.documentElement.lang).toBe("en");
  expect(i18n.language).toBe("en");
  await expect.element(page.getByRole("tab", { name: en.filters.heading })).toBeVisible();
  await expect.element(page.getByRole("heading", { name: "Fixture Land" })).toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem("atlas.locale") ?? "null")).toBe("en");
});

test("a switch that fails to load keeps the language and says so quietly", async () => {
  await open();
  vi.spyOn(i18n, "loadLanguages").mockRejectedValueOnce(new Error("offline"));
  await switchTo(["English", en.language.choose], "Русский");
  await expect
    .element(page.getByRole("status").filter({ hasText: en.language.failed }))
    .toBeVisible();
  expect(document.documentElement.lang).toBe("en");
  await expect
    .element(trigger("English", en.language.choose))
    .toHaveAttribute("aria-busy", "false");
  expect(JSON.parse(localStorage.getItem("atlas.locale") ?? "null")).not.toBe("ru");
  await toRussian();
  await expect.element(page.getByText(en.language.failed)).not.toBeInTheDocument();
});

test("a place is found by its Russian name after switching, and opens on its floor", async () => {
  await open();
  await toRussian();
  const field = page.getByRole("combobox", { name: ru.search.label });
  await field.fill("святилище");
  await expect.element(resultOption("Верхнее святилище")).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => param("sel")).toBe(UPSTAIRS);
  expect(param("floor")).toBe("house.2");
  await expect
    .element(
      page
        .getByRole("group", { name: ru.interior.levels })
        .getByRole("button", { name: fill(ru.interior.levelAbove, { number: 2 }) }),
    )
    .toHaveAttribute("aria-pressed", "true");
});

test("a canvas-only name has Cyrillic and Latin Extended ready on its first draw", async () => {
  await open();
  const load = vi.spyOn(document.fonts, "load");
  const draw = Reflect.get(CanvasRenderingContext2D.prototype, "fillText");
  let firstDraw: boolean | undefined;
  vi.spyOn(CanvasRenderingContext2D.prototype, "fillText").mockImplementation(function (
    this: CanvasRenderingContext2D,
    ...args
  ) {
    if (args[0].includes("Łódź")) firstDraw ??= document.fonts.check(this.font, args[0]);
    draw.apply(this, args);
  });
  await toRussian();
  await expect.poll(() => firstDraw).toBe(true);
  expect(load).toHaveBeenCalledWith(expect.any(String), expect.stringContaining("Łódź"));
  const { font } = readMapTokens(document.documentElement);
  const context = new OffscreenCanvas(1, 1).getContext("2d");
  const width = (family: string) => {
    if (context === null) return Number.NaN;
    context.font = `40px ${family}`;
    return context.measureText("Ж").width;
  };
  expect(width(font)).not.toBe(width("serif"));
  expect(width(font)).not.toBe(width("monospace"));
  expect(document.fonts.check(`40px ${font}`, "Ж")).toBe(true);
});

test("in Russian the region name's tooltip shows while it is cut", async () => {
  await open();
  await toRussian();
  await settled();
  const label = page
    .getByRole("button", { name: fill(ru.region.switch, { name: "Фикстурный край" }) })
    .element()
    .querySelector("span");
  expect(label?.hasAttribute("title")).toBe(false);
  if (label instanceof HTMLElement) label.style.maxWidth = "4rem";
  await expect.poll(() => label?.getAttribute("title")).toBe("Фикстурный край");
});

// The UK and Russian flags are told apart by their drawing's proportions (src/ui/LanguageFlag.tsx).
const flagOf = (element: Element): string | null | undefined =>
  element.querySelector("svg")?.getAttribute("viewBox");
const UK = "0 0 60 30";
const RUSSIA = "0 0 9 6";

test.each(["/fixture-land?x=100&y=50&res=0.5", "/"])(
  "on %s the switch is a control of its own beside the notice, with its language's flag",
  async (url) => {
    if (url === "/") {
      serve(files);
      await openApp(url);
    } else await open(url);
    const english = trigger("English", en.language.choose);
    await expect.element(english).toBeVisible();
    const button = english.element();
    const notice = page.getByRole("contentinfo").element();
    // Its own control, not a word of the notice's sentence.
    expect(notice.contains(button)).toBe(false);
    expect(flagOf(button)).toBe(UK);
  },
);

test("each language in the menu has its own flag, and the trigger takes the chosen one's", async () => {
  await open();
  await trigger("English", en.language.choose).click();
  const items = page.getByRole("menuitemradio");
  await expect.element(items.first()).toBeVisible();
  expect(items.elements().map(flagOf)).toEqual([UK, RUSSIA]);
  for (const control of [trigger("English", en.language.choose).element(), ...items.elements()]) {
    const flag = control.querySelector("svg")!;
    expect(flag.getAttribute("aria-hidden")).toBe("true");
  }
  // Two UK flags on the page each clip with their own paths.
  const ids = [...document.querySelectorAll("clipPath")].map((path) => path.id);
  expect(ids.length).toBeGreaterThanOrEqual(4);
  expect(new Set(ids).size).toBe(ids.length);
  await page.getByRole("menuitemradio", { name: "Русский", exact: true }).click();
  await expect.poll(() => document.documentElement.lang).toBe("ru");
  expect(flagOf(trigger("Русский", ru.language.choose).element())).toBe(RUSSIA);
});

test("below 64 rem the Filters tab's switch is the flag alone", async () => {
  await page.viewport(390, 844);
  await open();
  await page.getByRole("tab", { name: en.filters.heading }).click();
  const button = trigger("English", en.language.choose).element();
  expect(flagOf(button)).toBe(UK);
  expect(button.textContent).toBe("");
});
