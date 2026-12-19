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

// Russian runs 1.87 times as wide as English at p90 (locales plan, section 1): a control's text
// wraps, or is cut off on purpose by a box that hides overflow, and stays inside the control; the
// control stays inside its panel.
const clips = (element: Element, control: Element): boolean => {
  for (let at: Element | null = element; at !== null && at !== control; at = at.parentElement) {
    if (getComputedStyle(at).overflowX !== "visible") return true;
  }
  return false;
};
// Visually hidden until focused, as the skip link is.
const hidden = (control: HTMLElement): boolean => getComputedStyle(control).clipPath !== "none";
const textOutside = (control: HTMLElement, box: DOMRect): boolean => {
  const walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (parent === null || node.textContent?.trim() === "") continue;
    if (parent.getBoundingClientRect().width <= 1 || clips(parent, control)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const text = range.getBoundingClientRect();
    if (text.left < box.left - 0.5 || text.right > box.right + 0.5) return true;
  }
  return false;
};
const overflowing = (root: Element): Array<string> =>
  [...root.querySelectorAll("button, [role=tab], [role=checkbox], label, a, h2, h3")].flatMap(
    (control) => {
      if (!(control instanceof HTMLElement) || hidden(control)) return [];
      const box = control.getBoundingClientRect();
      const shown =
        box.width > 1 && box.height > 1 && box.right > 0 && box.left < innerWidth && box.bottom > 0;
      if (!shown || box.top >= innerHeight) return [];
      const panel = control.parentElement?.closest("[data-map-cover], footer");
      const edge = panel?.getBoundingClientRect();
      const outside =
        edge !== undefined && (box.left < edge.left - 0.5 || box.right > edge.right + 0.5);
      const name = `${control.tagName} "${control.textContent}"`;
      return [
        ...(textOutside(control, box) ? [`${name}: its text leaves it`] : []),
        ...(outside ? [`${name}: it leaves its panel`] : []),
      ];
    },
  );

test.each([
  [1440, 900],
  [390, 844],
  [844, 390],
])("at %i px the widest Russian controls stay inside their boxes", async (width, height) => {
  await page.viewport(width, height);
  await open();
  expect(overflowing(document.body)).toEqual([]);
  await toRussian();
  await settled();
  expect(overflowing(document.body)).toEqual([]);
  for (const tab of [width < 1024 ? ru.layout.quests : ru.quests.heading]) {
    await page.getByRole("tab", { name: tab }).click();
    await expect.element(page.getByRole("region", { name: ru.quests.heading })).toBeVisible();
    await settled();
    expect(overflowing(document.body)).toEqual([]);
  }
});

test("in Russian every Settings row fits in the popover, and the region name's tooltip shows while it is cut", async () => {
  await open();
  await toRussian();
  await settled();
  const layers = page.getByRole("button", { name: ru.settings.title });
  await layers.click();
  const popup = page.getByRole("dialog", { name: ru.settings.title });
  await expect.element(popup).toBeVisible();
  await settled();
  expect(overflowing(popup.element())).toEqual([]);
  for (const name of [
    ru.interior.onMap,
    ru.filters.placeNames,
    fill(ru.guides.toggle, { wiki: ru.guides.fandom }),
    fill(ru.guides.toggle, { wiki: ru.guides.fextralife }),
  ]) {
    const row = popup.getByRole("checkbox", { name }).element().closest("label")!;
    expect(row.getBoundingClientRect().height).toBe(40);
    expect(row.scrollWidth).toBe(row.clientWidth);
  }
  await layers.click();
  const label = page
    .getByRole("button", { name: fill(ru.region.switch, { name: "Фикстурный край" }) })
    .element()
    .querySelector("span");
  expect(label?.hasAttribute("title")).toBe(false);
  if (label instanceof HTMLElement) label.style.maxWidth = "4rem";
  await expect.poll(() => label?.getAttribute("title")).toBe("Фикстурный край");
});

// Every turned window under 64 rem, tablets included, has the 20 rem side panel and its smaller tabs.
test.each([
  [844, 390],
  [1000, 700],
])("at %i × %i px the English side-panel tabs fit at 0.8 of their size", async (width, height) => {
  await page.viewport(width, height);
  await open();
  const tabs = page.getByRole("tab").elements();
  expect(tabs.length).toBeGreaterThanOrEqual(2);
  const root = getComputedStyle(document.documentElement);
  const size = Number.parseFloat(root.getPropertyValue("--w3-size-tab"));
  for (const tab of tabs) {
    const label = tab.querySelector("span");
    expect(label?.scrollWidth).toBeLessThanOrEqual(label?.clientWidth ?? 0);
    expect(Number.parseFloat(getComputedStyle(tab).fontSize)).toBeCloseTo(size * 0.8, 1);
  }
});

test("the desktop language menu's rows are 40 px, as the other control-height menu rows", async () => {
  await open();
  await trigger("English", en.language.choose).click();
  const items = page.getByRole("menuitemradio");
  await expect.element(items.first()).toBeVisible();
  for (const item of items.elements())
    expect(
      Math.abs(item.getBoundingClientRect().height - 40),
      item.textContent,
    ).toBeLessThanOrEqual(0.5);
  await userEvent.keyboard("{Escape}");
  await expect.element(items.first()).not.toBeInTheDocument();
});

// The UK and Russian flags are told apart by their drawing's proportions (src/ui/LanguageFlag.tsx).
const flagOf = (element: Element): string | null | undefined =>
  element.querySelector("svg")?.getAttribute("viewBox");
const UK = "0 0 60 30";
const RUSSIA = "0 0 9 6";

test.each(["/fixture-land?x=100&y=50&res=0.5", "/"])(
  "at 1440 px on %s the switch is a framed control in the corner, a small gap before the notice, with its language's flag",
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
    const box = button.getBoundingClientRect();
    const line = notice.getBoundingClientRect();
    // Over the map it keeps the left column's 10 px gutter from the left and bottom edges.
    const edge = url === "/" ? 4 : 10;
    expect(Math.abs(box.left - edge)).toBeLessThanOrEqual(0.5);
    if (url !== "/")
      expect(Math.abs(window.innerHeight - box.bottom - edge)).toBeLessThanOrEqual(0.5);
    expect(line.left - box.right).toBeCloseTo(8, 0);
    expect(Math.abs(box.bottom - line.bottom)).toBeLessThanOrEqual(0.5);
    expect(box.height).toBeCloseTo(40, 0);
    expect(flagOf(button)).toBe(UK);
    // The desktop panels stop above the row it sets.
    for (const panel of document.querySelectorAll(".max-h-w3-legend-desktop")) {
      const bottom = panel.getBoundingClientRect().bottom;
      if (bottom > 0) expect(bottom).toBeLessThanOrEqual(box.top);
    }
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
    expect(flag.getBoundingClientRect()).toMatchObject({ width: 24, height: 16 });
  }
  // Two UK flags on the page each clip with their own paths.
  const ids = [...document.querySelectorAll("clipPath")].map((path) => path.id);
  expect(ids.length).toBeGreaterThanOrEqual(4);
  expect(new Set(ids).size).toBe(ids.length);
  await page.getByRole("menuitemradio", { name: "Русский", exact: true }).click();
  await expect.poll(() => document.documentElement.lang).toBe("ru");
  expect(flagOf(trigger("Русский", ru.language.choose).element())).toBe(RUSSIA);
});

test("below 64 rem the Filters tab's switch is the flag alone, 44 px square", async () => {
  await page.viewport(390, 844);
  await open();
  await page.getByRole("tab", { name: en.filters.heading }).click();
  const button = trigger("English", en.language.choose).element();
  expect(flagOf(button)).toBe(UK);
  expect(button.textContent).toBe("");
  const box = button.getBoundingClientRect();
  expect(box.width).toBeCloseTo(44, 0);
  expect(box.height).toBeCloseTo(44, 0);
});

test("the Russian flag has three solid stripes at both pixel densities", async () => {
  await open();
  await trigger("English", en.language.choose).click();
  const item = page.getByRole("menuitemradio", { name: "Русский", exact: true });
  await expect.element(item).toBeVisible();
  const flag = item.element().querySelector("svg")!;
  const image = new Image();
  const svg = new XMLSerializer().serializeToString(flag);
  image.setAttribute("src", `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  await image.decode();
  for (const scale of [1, 2]) {
    const canvas = new OffscreenCanvas(24 * scale, 16 * scale);
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const column = context.getImageData(canvas.width / 2, 0, 1, canvas.height).data;
    const colours = Array.from({ length: canvas.height }, (_, y) =>
      column.slice(y * 4, y * 4 + 4).join(","),
    );
    expect([...new Set(colours)]).toEqual(["255,255,255,255", "0,57,166,255", "213,43,30,255"]);
  }
});
