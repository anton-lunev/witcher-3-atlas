import { AtomRegistry } from "effect/reactivity";
import OlMap from "ol/Map";
import type VectorLayer from "ol/layer/Vector";
import type Cluster from "ol/source/Cluster";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { PinSymbolsFile } from "../../src/data/schema.ts";
import i18n from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
import { HIGHLIGHT_PIN_LAYER_Z } from "../../src/map/layer-order.ts";
import { knownBestiaryAtom } from "../../src/saves/save-view.ts";
import { param, prepare } from "../agent/fixture.ts";
import {
  answerArtImages,
  artIndexFiles,
  atRest,
  fill,
  layerOf,
  settled,
  serve,
} from "../browser.ts";
import { inOpenMap, map, openApp, restoreUrl } from "../open-app.ts";
import { Q1 } from "../quests/data.ts";
import { BESTIARY_BROWSER_FILES } from "./browser-fixture.ts";
import { BESTIARY, bestiary, DROWNERS, NEST, WOLF } from "./data.ts";

const tab = () => page.getByRole("tab", { name: en.monster.browse.tab });
const library = () => page.getByRole("region", { name: en.monster.browse.library });
const row = (name: string) =>
  library().getByRole("button", {
    name: fill(en.monster.browse.choose, { name }),
  });
const known = () => library().getByRole("checkbox", { name: en.monster.browse.known });
const heading = (name: string) => fill(en.monster.view.heading, { name });
const wolf = "Fixture Wolf";

beforeEach(async () => {
  await prepare();
  serve(BESTIARY_BROWSER_FILES);
});
afterEach(() => {
  vi.restoreAllMocks();
  restoreUrl();
});

test("monster levels start at zero, step past 100 and clear to an unbounded range", async () => {
  await openApp("/fixture-land");
  await tab().click();
  const level = library().getByRole("textbox", { name: en.monster.browse.levelFrom });
  await level.fill("100");
  await userEvent.keyboard("{ArrowUp}");
  await expect.element(level).toHaveValue("101");
  await expect.element(row(wolf)).not.toBeInTheDocument();
  await userEvent.keyboard("{Home}");
  await expect.element(level).toHaveValue("0");
  await level.fill("");
  await expect.element(level).toHaveValue("");
  await expect.element(row(wolf)).toBeVisible();
});

test("keyboard selection moves focus into the view and Escape returns it to the tab", async () => {
  await openApp("/fixture-land");
  await tab().click();
  await expect.element(row(wolf)).toBeVisible();
  row(wolf).element().focus();
  await userEvent.keyboard("{Enter}");
  const view = page.getByRole("region", { name: heading(wolf) });
  await expect.element(view).toBeVisible();
  await expect.poll(() => view.element().contains(document.activeElement)).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.element(tab()).toHaveFocus();
});

test("Show all objectives can reveal the journal behind a monster view", async () => {
  await openApp(`/fixture-land?monster=${WOLF}&quest=${Q1}`);
  await page.getByRole("button", { name: en.quests.showAll }).click();
  await expect.poll(() => param("monster")).toBeNull();
  await expect.element(page.getByRole("region", { name: en.quests.heading })).toBeVisible();
  expect(param("quest")).toBe(Q1);
});

test("the picture owns the keyboard until Escape returns focus to the monster view", async () => {
  await openApp(`/fixture-land?monster=${WOLF}`);
  const name = fill(en.monster.view.detailsOf, { name: wolf });
  const picture = page.getByRole("button", { name: fill(en.monster.pictureEnlarge, { name }) });
  await expect.element(picture).toBeInTheDocument();
  picture.element().focus();
  await userEvent.keyboard("{Enter}");
  const dialog = page.getByRole("dialog", { name: wolf });
  await expect.element(dialog).toBeVisible();
  const glass = dialog.element().querySelector(".w3-frame-dialog")!;
  expect(getComputedStyle(glass).backdropFilter).not.toBe("none");
  await userEvent.keyboard("q");
  await settled();
  await expect.element(dialog).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(picture).toHaveFocus();
  expect(param("monster")).toBe(WOLF);
  await userEvent.keyboard("q");
  await expect.poll(() => param("monster")).toBeNull();
});

test("a monster contract opens its journal and Back restores the view", async () => {
  const strings = "/data/strings/en.cccccccccccccccc.json";
  const file = (BESTIARY_BROWSER_FILES as Record<string, unknown>)[strings] as { strings: object };
  serve({
    ...BESTIARY_BROWSER_FILES,
    [strings]: { ...file, strings: { ...file.strings, "9000599": "Contract: The Fixture Pack" } },
  });
  const { router } = await openApp(`/fixture-land?monster=${WOLF}&x=-100&y=-150&res=0.5`);
  const view = page.getByRole("region", { name: heading(wolf) });
  await view.getByRole("button", { name: /Contract: The Fixture Pack/ }).click();
  await expect.poll(() => param("quest")).toBe(bestiary.entries[0]!.quests[0]);
  const journal = page.getByRole("region", { name: en.quests.heading });
  await expect
    .element(journal.getByRole("heading", { name: "Contract: The Fixture Pack" }))
    .toBeVisible();
  expect(param("monster")).toBeNull();
  router.history.back();
  await expect.element(view).toBeVisible();
  expect(param("quest")).toBeNull();
  await settled();
  await settled();
  expect([param("x"), param("y"), param("res")]).toEqual(["-100", "-150", "0.5"]);
});

test.each([
  [1440, 900],
  [390, 844],
])("Bestiary rows and filter controls align at %i × %i px", async (width, height) => {
  await page.viewport(width, height);
  await openApp("/fixture-land");
  await tab().click();
  if (width < 1024) {
    page.getByRole("button", { name: en.layout.handle }).element().focus();
    await userEvent.keyboard("{End}");
    await atRest(page.getByRole("dialog", { name: en.layout.panels }).element());
  }
  await expect.element(row(wolf)).toBeVisible();
  await expect.element(known()).toBeDisabled();
  const hint = library().getByText(en.monster.browse.knownUnavailable);
  await expect.element(hint).toBeVisible();
  await expect.element(known()).toHaveAttribute("aria-describedby", hint.element().id);
  await expect.element(known()).toHaveAccessibleDescription(en.monster.browse.knownUnavailable);
  const caption = library().getByText(en.monster.browse.known).element();
  expect(getComputedStyle(caption).color).toBe(getComputedStyle(hint.element()).color);
  await document.fonts.ready;
  const box = (element: Element | null | undefined) =>
    element?.getBoundingClientRect() ?? new DOMRect();
  const family = library().getByRole("combobox", { name: en.monster.browse.family }).element();
  const weakness = library().getByRole("combobox", { name: en.monster.browse.weakness }).element();
  const rows = [row(wolf).element(), row(en.monster.browse.unnamed).element()] as const;
  const [first, second] = rows;
  const middle = (bounds: DOMRect) => bounds.top + bounds.height / 2;
  const bounds = (value: number) => expect(value).toBeLessThanOrEqual(0.5);
  expect(box(first).width).toBeGreaterThan(0);
  bounds(Math.abs(box(family).top - box(weakness).top));
  bounds(Math.abs(box(family).height - box(weakness).height));
  bounds(Math.abs(box(family).left - box(first).left));
  bounds(Math.abs(box(weakness).right - box(second).right));
  for (const each of rows) {
    const style = getComputedStyle(each);
    expect(style.paddingInlineStart).toBe("8px");
    expect(style.paddingInlineEnd).toBe("44px");
    expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    bounds(Math.abs(middle(box(each.firstElementChild)) - middle(box(each.lastElementChild))));
  }
  bounds(Math.abs(box(first.lastElementChild).left - box(second.lastElementChild).left));
  expect(library().element().closest(".w3-glass")?.parentElement?.closest(".w3-glass")).toBeNull();
});

test("a filled level range keeps a caption over each end", async () => {
  await openApp("/fixture-land");
  await tab().click();
  const ends = [
    [en.monster.browse.levelFrom, en.items.browse.levelFrom, "5"],
    [en.monster.browse.levelTo, en.items.browse.levelTo, "12"],
  ] as const;
  for (const [name, , value] of ends) await library().getByRole("textbox", { name }).fill(value);
  await document.fonts.ready;
  for (const [name, text] of ends) {
    const caption = library().getByText(text, { exact: true });
    await expect.element(caption).toBeVisible();
    const field = library().getByRole("textbox", { name }).element().parentElement!;
    const captionBox = caption.element().getBoundingClientRect();
    expect(Math.abs(captionBox.left - field.getBoundingClientRect().left)).toBeLessThanOrEqual(0.5);
    expect(captionBox.bottom).toBeLessThanOrEqual(field.getBoundingClientRect().top + 0.5);
  }
});

test("the browser keeps its filters across tabs and a save narrows it by entry ID", async () => {
  const registry = AtomRegistry.make({
    initialValues: [[knownBestiaryAtom, new Set([bestiary.entries[0]!.id])]],
  });
  onTestFinished(registry.mount(knownBestiaryAtom));
  const { router } = await openApp("/fixture-land", registry);
  await tab().click();
  await expect.element(row(wolf).getByText("Level 5–7", { exact: true })).toBeVisible();
  await expect.element(row(en.monster.browse.unnamed)).toBeVisible();
  await expect
    .element(library().getByText(en.monster.browse.knownUnavailable))
    .not.toBeInTheDocument();
  await known().click();
  await expect.element(row(en.monster.browse.unnamed)).not.toBeInTheDocument();
  await page.getByRole("tab", { name: en.filters.heading }).click();
  await tab().click();
  await expect.element(known()).toBeChecked();
  await row(wolf).click();
  await expect.poll(() => param("monster")).toBe(WOLF);
  await expect.element(page.getByRole("heading", { name: heading(wolf) })).toBeVisible();
  router.history.back();
  await expect.element(known()).toBeChecked();
  await expect.poll(() => param("monster")).toBeNull();
});

test("the monster view shows its spawn, nest and no unrelated pins at highlight strength", async () => {
  const added = vi.spyOn(OlMap.prototype, "addLayer");
  await openApp("/fixture-land?x=200&y=-150&res=1");
  await tab().click();
  await row(en.monster.browse.unnamed).click();
  await expect.element(page.getByText("1 spawn site in this region")).toBeVisible();
  const source = () =>
    added.mock.calls.find(([layer]) => layer.getZIndex() === HIGHLIGHT_PIN_LAYER_Z)?.[0] as
      | VectorLayer<Cluster>
      | undefined;
  await expect
    .poll(() =>
      source()
        ?.getSource()
        ?.getSource()
        ?.getFeatures()
        .map((each) => each.getId())
        .sort(),
    )
    .toEqual([DROWNERS, NEST].sort());
  expect(source()?.getOpacity()).toBe(1);
  await expect
    .poll(() => added.mock.calls.some(([layer]) => layer.getOpacity() === 0.3))
    .toBe(true);
  await expect.poll(() => inOpenMap(-40, 120) && inOpenMap(-20, 70)).toBe(true);
});

test("search returns one monster across regions and opens the same shareable view", async () => {
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  await openApp("/fixture-land");
  await page.getByRole("combobox", { name: en.search.label }).fill(wolf);
  const result = page.getByRole("option", { name: "Fixture Wolf, 2 spawn sites" });
  await expect.element(result).toBeVisible();
  expect(result.elements()).toHaveLength(1);
  await result.click();
  const view = page.getByRole("region", { name: heading(wolf) });
  await expect.element(view.getByText("Wolves hunt in packs.")).toBeVisible();
  await expect.element(view.getByText("They fear fire.")).not.toBeInTheDocument();
  await view.getByRole("button", { name: en.monster.view.copy }).click();
  await expect
    .poll(() => new URL(write.mock.lastCall?.[0] ?? location.origin).searchParams.get("monster"))
    .toBe(WOLF);
  await settled();
  await view.getByText("Other Land", { exact: true }).click();
  await expect.poll(() => location.pathname).toBe("/other-land");
  await expect.element(view.getByText("1 spawn site in this region")).toBeVisible();
  expect(param("monster")).toBe(WOLF);
  expect(param("sel")).toBeNull();
});

test("an entry without an icon shows the game's monster symbol in its row, view and search result", async () => {
  const files = BESTIARY_BROWSER_FILES as Record<string, unknown>;
  const strip = <T extends { readonly id?: string; readonly entry?: string }>(each: T): T =>
    each.id === WOLF || each.entry === WOLF ? { ...each, icon: undefined } : each;
  const bestiaryFile = files[`/${BESTIARY}`] as { entries: ReadonlyArray<{ id: string }> };
  const atlas = files["/atlas.json"] as { search: string };
  const searchFile = files[`/${atlas.search}`] as { monsters: ReadonlyArray<{ entry: string }> };
  const { entry, ...art } = artIndexFiles(["MonsterNest"], []);
  serve({
    ...files,
    ...art,
    "/atlas.json": { ...atlas, ...entry },
    [`/${BESTIARY}`]: { ...bestiaryFile, entries: bestiaryFile.entries.map(strip) },
    [`/${atlas.search}`]: { ...searchFile, monsters: searchFile.monsters.map(strip) },
  });
  const { legend } = (art[`/${entry.pinSymbols}`] as PinSymbolsFile).symbols[0]!;
  answerArtImages();
  const symbol = "/data/pins/MonsterNest.0000000000000000.svg";
  // React can set the src attribute directly, bypassing the test's image property setter.
  const artwork = 'img[data-art-file], img[src^="/data/pins/"]';
  const artIn = (element: Element) =>
    [...element.querySelectorAll<HTMLImageElement>(artwork)].map(
      (image) => image.dataset["artFile"] ?? image.getAttribute("src"),
    );
  await openApp("/fixture-land");
  await tab().click();
  await expect.element(row(wolf)).toBeVisible();
  await expect.poll(() => artIn(row(wolf).element())).toEqual([symbol]);
  await document.fonts.ready;
  const button = row(wolf).element();
  const neighbour = row(en.monster.browse.unnamed).element();
  const slot = button.firstElementChild!.getBoundingClientRect();
  const icon = neighbour.querySelector("img")!.getBoundingClientRect();
  const middle = (box: DOMRect) => box.top + box.height / 2;
  expect(icon.width).toBe(40);
  expect(slot.width).toBeCloseTo(icon.width, 0);
  expect(slot.height).toBeCloseTo(icon.height, 0);
  expect(slot.left).toBeCloseTo(icon.left, 0);
  expect(middle(slot) - button.getBoundingClientRect().top).toBeCloseTo(
    middle(icon) - neighbour.getBoundingClientRect().top,
    0,
  );
  const checkSymbol = (container: Element, circle: DOMRect) => {
    const image = container.querySelector<HTMLImageElement>(artwork)!;
    const box = image.getBoundingClientRect();
    expect(image.alt).toBe("");
    expect(image.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(box.width).toBeCloseTo(legend.width, 0);
    expect(box.height).toBeCloseTo(legend.height, 0);
    // The fixture's view box is symmetric about the pin anchor, unlike the padded picture.
    expect(box.left + legend.anchor[0]).toBeCloseTo(circle.left + circle.width / 2, 0);
    expect(box.top + legend.anchor[1]).toBeCloseTo(middle(circle), 0);
  };
  checkSymbol(button, slot);
  onTestFinished(async () => {
    await i18n.changeLanguage("en");
  });
  await i18n.changeLanguage("ru");
  await page
    .getByRole("button", { name: fill(ru.monster.browse.choose, { name: wolf }), exact: true })
    .click();
  const view = page.getByRole("region", {
    name: fill(ru.monster.view.heading, { name: wolf }),
    exact: true,
  });
  await expect.element(view).toBeVisible();
  const details = view.getByRole("region", {
    name: fill(ru.monster.view.detailsOf, { name: wolf }),
    exact: true,
  });
  await expect.poll(() => artIn(details.element())).toContain(symbol);
  const headerSlot = details.element().querySelector(".rounded-full")!.getBoundingClientRect();
  expect(headerSlot.width).toBe(48);
  expect(headerSlot.height).toBe(48);
  checkSymbol(details.element(), headerSlot);
  await page.getByRole("combobox", { name: ru.search.label }).fill(wolf);
  const result = page.getByRole("option", { name: "Fixture Wolf, 2 места появления", exact: true });
  await expect.element(result).toBeVisible();
  await expect.poll(() => artIn(result.element())).toEqual([symbol]);
  const searchIcon = result.element().querySelector("img")!;
  expect(searchIcon.getBoundingClientRect().width).toBe(32);
  expect(searchIcon.alt).toBe("");
});

test("the filters stay through a visit to another region's view", async () => {
  await openApp("/fixture-land");
  await tab().click();
  const nameFilter = () => library().getByRole("searchbox", { name: en.monster.browse.nameFilter });
  await nameFilter().fill("wolf");
  await expect.element(row(en.monster.browse.unnamed)).not.toBeInTheDocument();
  await row(wolf).click();
  const view = page.getByRole("region", { name: heading(wolf) });
  await settled();
  await view.getByText("Other Land", { exact: true }).click();
  await expect.poll(() => location.pathname).toBe("/other-land");
  await view
    .getByRole("button", { name: fill(en.monster.view.close, { heading: heading(wolf) }) })
    .click();
  await expect.element(nameFilter()).toHaveValue("wolf");
  await expect.element(row(wolf)).toBeVisible();
  expect(row(en.monster.browse.unnamed).query()).toBeNull();
});

test("the monster view scrolls with the panels' thin themed scrollbar", async () => {
  await page.viewport(1440, 400);
  await openApp(`/fixture-land?monster=${WOLF}`);
  const view = page.getByRole("region", { name: heading(wolf) });
  await expect.element(view).toBeVisible();
  const box = view.element();
  await expect.poll(() => box.scrollHeight > box.clientHeight).toBe(true);
  expect(getComputedStyle(box).scrollbarWidth).toBe("thin");
  expect(getComputedStyle(box).scrollbarColor).not.toBe("auto");
});

test("a region link in the view stacks its name over its count on one left edge, as the item view's do", async () => {
  await openApp(`/fixture-land?monster=${WOLF}`);
  const view = page.getByRole("region", { name: heading(wolf) });
  const link = view.getByRole("link", { name: /^Other Land, / });
  await expect.element(link).toBeVisible();
  await document.fonts.ready;
  const [name, count] = [...link.element().children].map((each) => each.getBoundingClientRect());
  expect(Math.abs(name!.left - count!.left)).toBeLessThanOrEqual(0.5);
  expect(count!.top).toBeGreaterThanOrEqual(name!.bottom - 0.5);
});

test("the view's Copy link sits in the header beside its ×, and Show all on the map keeps a row", async () => {
  await openApp(`/fixture-land?monster=${WOLF}`);
  const view = page.getByRole("region", { name: heading(wolf) });
  const copy = view.getByRole("button", { name: en.monster.view.copy });
  const close = view.getByRole("button", {
    name: fill(en.monster.view.close, { heading: heading(wolf) }),
  });
  const fit = view.getByRole("button", { name: en.monster.view.fit });
  await expect.element(fit).toBeVisible();
  const [c, x, f, title] = [
    copy,
    close,
    fit,
    view.getByRole("heading", { name: heading(wolf) }),
  ].map((each) => each.element().getBoundingClientRect());
  const within = (value: number) => expect(value).toBeLessThanOrEqual(0.5);
  within(Math.abs(c!.width - 44));
  within(Math.abs(c!.height - 44));
  within(Math.abs(c!.top - x!.top));
  within(Math.abs(c!.right - x!.left));
  expect(f!.top).toBeGreaterThan(title!.bottom);
  expect(f!.top).toBeGreaterThanOrEqual(c!.bottom - 0.5 - 6);
});

test.each([
  [1440, 900],
  [390, 844],
])("fitting a monster near the northwest edge covers the map at %i × %i", async (width, height) => {
  const path = "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json";
  const manifest = (BESTIARY_BROWSER_FILES as Record<string, object>)[path];
  const bounds = { minX: -680, minY: -1748, maxX: 1368, maxY: 300 };
  const layers = ["regional", "outdoor"].map((kind) => ({
    ...layerOf(kind),
    origin: { x: bounds.minX, y: bounds.maxY },
    tileSize: 512,
    resolutions: [2, 1],
    levels: [1, 3].map((max, z) => ({ z, minX: 0, minY: 0, maxX: max, maxY: max, absent: [] })),
  }));
  serve({ ...BESTIARY_BROWSER_FILES, [path]: { ...manifest, bounds, layers } });
  await page.viewport(width, height);
  const added = vi.spyOn(OlMap.prototype, "addLayer");
  await openApp(`/fixture-land?monster=${WOLF}`);
  await expect.element(page.getByRole("button", { name: en.monster.view.fit })).toBeVisible();
  const target = map().element();
  const mapOfRegion = () =>
    added.mock.contexts.find(
      (each): each is OlMap => each instanceof OlMap && each.getTargetElement() === target,
    );
  await expect.poll(mapOfRegion).toBeDefined();
  const atlas = mapOfRegion()!;
  await expect
    .poll(() => inOpenMap(120, -40) && !atlas.getView().getAnimating() && param("res") === "0.5")
    .toBe(true);
  const [left, top] = atlas.getPixelFromCoordinate([bounds.minX, bounds.maxY])!;
  const [right, bottom] = atlas.getPixelFromCoordinate([bounds.maxX, bounds.minY])!;
  expect(Math.max(left!, top!, width - right!, height - bottom!)).toBeLessThanOrEqual(0.5);
});
