import OlMap from "ol/Map";
import LayerGroup from "ol/layer/Group";
import Cluster from "ol/source/Cluster";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { agent } from "../../src/agent.ts";
import i18n from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
import { fill, quiet, requestedUrls, serve, urlOf } from "../browser.ts";
import {
  card,
  categoryFilter,
  categoryFilterName,
  expectObjectivePush,
  field,
  levelButton,
  HIDDEN,
  map,
  openApp,
  pinFilter,
  pinFilterName,
  repeatUntil,
  restoreUrl,
  SHOWN,
  showing,
} from "../open-app.ts";
import { resultOption, serveSearch } from "../search-box.tsx";
import { Effect, Schema } from "effect";
import { AtomRegistry } from "effect/reactivity";
import { Merchant, MerchantsFile } from "../../src/data/schema.ts";
import { featureJson } from "../builders.ts";
import { FIXTURE_SAVE, fixtureSaves, writeSave } from "../../tools/fixtures/save.ts";
import { readSaveSource, writeSaveSource } from "../../src/saves/save-store.ts";
import { folderStub, resetSaves, saveSource, stubbedRegistry } from "../saves/folder-stub.ts";
import { merchants } from "../merchants/data.ts";
import { Q1, Q2, index } from "../quests/data.ts";
import {
  CATALOG_FILES,
  CHEST,
  CROSSING,
  DOOR,
  FILES,
  FULL_REQUEST,
  LOOT_REQUEST,
  openRegion,
  param,
  PLACES,
  prepare,
  SMITH,
} from "./fixture.ts";
import { clearSaves, PLAYER, SAVE_FILES, storeSave } from "../saves/save-fixture.ts";
import {
  BESTIARY,
  bestiaryJson,
  bestiaryWithDropsJson,
  dropTables,
  MONSTERS,
  monstersJson,
  NEST,
  WOLVES,
} from "../monsters/data.ts";
import { knownBestiaryAtom } from "../../src/saves/save-view.ts";
import { BESTIARY_BROWSER_FILES, FULL_ENTRY_FILES } from "../monsters/browser-fixture.ts";
import { bestiary, WOLF } from "../monsters/data.ts";

beforeEach(prepare);
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(414, 896);
});

// The file's one bridge remembers what earlier tests removed, as `offPage`.
const onPage = () =>
  agent
    .snapshot()
    .filter(
      (entry) =>
        entry.offPage !== true && entry.component !== "more" && entry.component !== "closed",
    );

const expectEveryoneNamed = (): Array<string> => {
  const entries = onPage();
  for (const entry of entries) {
    expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy();
  }
  return entries.map((entry) => entry.label ?? "");
};

const filterAction = (name: string) =>
  act({ ref: en.filters.actions, action: "press" }, { ref: name, action: "press" });

const act = async (...steps: Array<{ ref: string; action: string; args?: Array<unknown> }>) => {
  const result = await agent.act({ steps });
  expect(result.ok, result.error?.message).toBe(true);
  return result;
};

const helpDialog = () => page.getByRole("dialog", { name: en.shortcuts.heading });
const singleKeys = () => page.getByRole("checkbox", { name: en.shortcuts.singleKeys });
const questTab = () => page.getByRole("tab", { name: en.quests.heading });
const questPanel = () => page.getByRole("region", { name: en.quests.heading });
const legend = () => page.getByRole("tabpanel", { name: en.filters.heading });
// The left panel's tabs show one panel at a time (docs/ui.md 9.2); the agent picks one by value.
const showTab = (tab: "filters" | "quests" | "gwent") =>
  act({ ref: en.layout.choose, action: "setValue", args: [tab] });

test("every component an agent sees has a name, and the page's controls are listed", async () => {
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}`);
  const labels = expectEveryoneNamed();
  for (const label of [
    en.search.label,
    en.layout.choose,
    en.shortcuts.open,
    en.feature.goInside,
    en.feature.close,
    en.filters.layers,
  ]) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label);
  }
  // An unnamed entrance is titled by its pin type, which no guide has a page for.
  await expect.element(card().getByRole("link")).not.toBeInTheDocument();
});

test("an agent reads a hub's card and opens its region from the world view", async () => {
  await openApp("/");
  await expect
    .element(page.getByRole("navigation", { name: en.home.regions }).getByRole("link"))
    .toHaveTextContent("Fixture Land");
  const names = expectEveryoneNamed();
  expect(names).toContain("Fixture Land");
  expect(new Set(names).size).toBe(names.length);
  await act({ ref: "Fixture Land", action: "setOpen", args: [true] });
  await expect
    .poll(() =>
      onPage()
        .find((entry) => entry.component === "hover-card")
        ?.text?.join(" "),
    )
    .toBe(
      `Fixture Land ${en.home.card.places} ${PLACES.length} ${en.home.card.quests} ${index.quests.length}`,
    );
  await act({ ref: "Fixture Land", action: "press" });
  await expect.poll(() => location.pathname).toBe("/fixture-land");
  await expect.element(showing(9, 9)).toBeVisible();
});

test("an agent goes back to the world view from a region page", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  expect(expectEveryoneNamed()).toContain(en.nav.worldMap);
  await act({ ref: en.nav.worldMap, action: "press" });
  await expect.poll(() => location.pathname).toBe("/");
});

test("an agent opens the region menu and finds each region named", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  const trigger = fill(en.region.switch, { name: "Fixture Land" });
  expect(expectEveryoneNamed()).toContain(trigger);
  await act({ ref: trigger, action: "press" });
  await expect
    .element(page.getByRole("menuitem", { name: "Fixture Land" }))
    .toHaveAttribute("aria-current", "page");
});

test("a region menu item keeps keyboard focus when the hub data arrives", async () => {
  const world = "/data/world-view.ffffffffffffffff.json";
  let release!: () => void;
  const response = new Promise<void>((resolve) => {
    release = resolve;
  });
  const requests = serve(FILES);
  const respond = requests.getMockImplementation()!;
  requests.mockImplementation(async (input, init) => {
    if (urlOf(input) === world) await response;
    return respond(input, init);
  });
  try {
    await openRegion("/fixture-land");
    expect(requestedUrls(requests)).not.toContain(world);
    const trigger = page.getByRole("button", {
      name: fill(en.region.switch, { name: "Fixture Land" }),
    });
    trigger.element().focus();
    await userEvent.keyboard("{ArrowDown}");
    const place = page.getByRole("menuitem", { name: "Fixture Land" });
    await expect.element(place).toHaveFocus();
    release();
    await expect.poll(() => place.element().querySelector("img")).not.toBeNull();
    await expect.element(place).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect.element(trigger).toHaveFocus();
  } finally {
    release();
  }
});

test("an agent pans with the overview and changes map display preferences", async () => {
  const layers = vi.spyOn(OlMap.prototype, "addLayer");
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  const overview = page.getByRole("button", { name: en.overview.centre });
  await expect.element(overview).toBeVisible();
  const placeLabels = layers.mock.calls
    .flatMap(([layer]) => (layer instanceof LayerGroup ? layer.getLayers().getArray() : [layer]))
    .filter((layer) => layer.get("overlay") === "place-labels");
  expect(placeLabels).toHaveLength(3);
  const revisions = placeLabels.map((layer) => layer.getRevision());
  layers.mockClear();
  await act({ ref: en.overview.centre, action: "press" });
  await expect.poll(() => param("x")).toBe("0");
  await quiet();
  expect(layers).not.toHaveBeenCalled();
  // The names are placed again once, at rest, against the panels; never on every frame of the pan.
  expect(placeLabels.map((layer) => layer.getRevision())).toEqual(
    revisions.map((revision) => revision + 1),
  );

  await act({ ref: en.overview.zoomOut, action: "press" });
  await expect.poll(() => param("res")).toBe("1");
  await act({ ref: en.overview.zoomIn, action: "press" });
  await expect.poll(() => param("res")).toBe("0.5");
  await act({ ref: en.overview.show, action: "setPressed", args: [false] });
  await expect.element(overview).not.toBeInTheDocument();
  await expect.poll(() => localStorage.getItem("atlas.overview")).toBe("false");
  await act({ ref: en.overview.show, action: "setPressed", args: [true] });
  await expect.element(overview).toBeVisible();
  await act({ ref: en.filters.layers, action: "press" });
  expect(expectEveryoneNamed()).toEqual(
    expect.arrayContaining([en.interior.onMap, en.filters.placeNames]),
  );
  expect(duplicates()).toEqual([]);
  await act({ ref: en.filters.placeNames, action: "setChecked", args: [false] });
  await expect.poll(() => localStorage.getItem("atlas.placeNames")).toBe("false");
});

test("an agent presses Skip to map, which puts the focus on the map", async () => {
  await openRegion("/fixture-land?x=100&y=50&res=0.5");
  await act({ ref: en.region.skipToMap, action: "press" });
  await expect.element(map()).toHaveFocus();
});

test("legend rows have no previous or next buttons, and a row still toggles through the bridge", async () => {
  localStorage.setItem("atlas.interiorsOnMap", "true");
  await openRegion("/fixture-land?x=100&y=50&res=0.5");
  const stepper = /^(previous|next) .*\b(pin|start)\b/i;
  expect(expectEveryoneNamed().filter((label) => stepper.test(label))).toEqual([]);
  await expect.element(page.getByRole("button", { name: stepper })).not.toBeInTheDocument();
  const entrance = pinFilterName("Entrance", "Entrance");
  await act({ ref: entrance, action: "setPressed", args: [false] });
  await expect
    .element(page.getByRole("button", { name: entrance, exact: true }))
    .toHaveAttribute(...HIDDEN);
});

test("an agent opens the shortcut list, turns single-key shortcuts off and closes the list", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  const url = location.search;

  await act({ ref: en.shortcuts.open, action: "press" });
  await expect.element(helpDialog()).toBeVisible();
  expect(expectEveryoneNamed()).toEqual(
    expect.arrayContaining([en.shortcuts.heading, en.shortcuts.singleKeys]),
  );

  const off = await act({ ref: en.shortcuts.singleKeys, action: "setChecked", args: [false] });
  await expect.element(singleKeys()).not.toBeChecked();
  expect(Object.values(off.values)).toContain(false);
  expect(localStorage.getItem("atlas.singleKeyShortcuts")).toBe("false");

  await act({ ref: en.shortcuts.singleKeys, action: "setChecked", args: [true] });
  await expect.element(singleKeys()).toBeChecked();
  expect(localStorage.getItem("atlas.singleKeyShortcuts")).toBe("true");

  await act({ ref: en.shortcuts.heading, action: "press", args: [en.shortcuts.closeDialog] });
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(location.search).toBe(url);
});

test("an agent marks places, quests and objectives and hides found pins without changing the totals", async () => {
  await openRegion(`/fixture-land?x=100&y=50&res=0.5&sel=${CROSSING}`);
  const feature = fill(en.progress.markFeature, { name: "Fixture Crossing" });
  const quest = fill(en.progress.markQuest, { name: "The Fixture Errand" });
  const objective = fill(en.progress.markObjective, {
    name: "Read the notice at the crossing.",
    number: 1,
  });
  const mark = (name: string) => page.getByRole("checkbox", { name, exact: true });
  expect(expectEveryoneNamed()).toEqual(expect.arrayContaining([feature, en.progress.hideFound]));
  await act({ ref: feature, action: "setChecked", args: [true] });
  await expect.element(mark(feature)).toBeChecked();
  await expect
    .element(pinFilter("Signpost", "RoadSign"))
    .toHaveAttribute("aria-description", "1 of 1 found");
  await act({ ref: en.progress.hideFound, action: "setChecked", args: [true] });
  await expect.element(showing(8, 9)).toBeVisible();
  await filterAction(en.filters.hideCounts);
  await expect.element(pinFilter("Signpost", "RoadSign")).not.toHaveAttribute("aria-description");
  await act({ ref: en.progress.hideFound, action: "setChecked", args: [false] });
  await showTab("quests");
  await act({ ref: quest, action: "setChecked", args: [true] });
  await expect.element(mark(quest)).toBeChecked();
  await act({ ref: "The Fixture Errand", action: "press" });
  await expect.element(mark(objective)).toBeVisible();
  await act({ ref: objective, action: "setChecked", args: [true] });
  await expect.element(mark(quest)).toBeChecked();
  await expect.element(mark(objective)).toBeChecked();
  await userEvent.keyboard("m");
  await expect.element(mark(quest)).not.toBeChecked();
});

const regionMeter = () => page.getByRole("meter", { name: en.completion.region });
const reading = () => {
  const meter = regionMeter().element();
  return [meter.getAttribute("aria-valuenow"), meter.getAttribute("aria-valuemax")].map(Number);
};
// The rows of Completion by category, as their category name and "found / total".
const categoryRows = () =>
  [...document.querySelectorAll("dl div")].flatMap((row) => {
    const [name, count] = [row.querySelector("dt"), row.querySelector("dd")];
    return name === null || count === null ? [] : [[name.textContent, count.textContent]];
  });

test("an agent reads the region's completion and its categories, and a found mark raises both", async () => {
  await openRegion(`/fixture-land?x=100&y=50&res=0.5&sel=${CROSSING}`);
  await expect.element(regionMeter()).toBeVisible();
  const [found, total] = reading();
  expect(found).toBe(0);
  expect(expectEveryoneNamed()).toEqual(
    expect.arrayContaining([en.completion.region, en.completion.details]),
  );
  await act({ ref: en.completion.details, action: "press" });
  await expect
    .poll(categoryRows)
    .toContainEqual([
      en.filters.category.general,
      fill(en.progress.foundCount, { found: 0, total: 1 }),
    ]);
  // The categories add up to the region's figure.
  const categories = categoryRows();
  const sum = categories.reduce((count, [, figure]) => count + Number(figure?.split(" / ")[1]), 0);
  expect(sum).toBe(total);
  await showTab("quests");
  await showTab("filters");
  await expect.poll(categoryRows).toEqual(categories);
  await act({
    ref: fill(en.progress.markFeature, { name: "Fixture Crossing" }),
    action: "setChecked",
    args: [true],
  });
  await expect.poll(reading).toEqual([1, total]);
  await expect
    .poll(categoryRows)
    .toContainEqual([
      en.filters.category.general,
      fill(en.progress.foundCount, { found: 1, total: 1 }),
    ]);
  // Hide found and the filters leave the totals as they are, as they leave the badges.
  await act({ ref: en.progress.hideFound, action: "setChecked", args: [true] });
  await filterAction(en.filters.hideAll);
  expect(reading()).toEqual([1, total]);
  await filterAction(en.filters.showAll);
  await act({ ref: en.progress.hideFound, action: "setChecked", args: [false] });
  // Hide counts takes the figure away with the badges.
  await filterAction(en.filters.hideCounts);
  await expect.element(regionMeter()).not.toBeInTheDocument();
  await filterAction(en.filters.showCounts);
  await expect.element(regionMeter()).toBeVisible();
});

test("on a phone the Filters tab starts with the region's completion, which a found mark raises", async () => {
  await page.viewport(390, 844);
  await openApp("/fixture-land?x=100&y=50&res=0.5");
  await expect.element(page.getByRole("button", { name: en.layout.handle })).toBeVisible();
  await act({ ref: en.layout.choose, action: "setValue", args: ["filters"] });
  await expect.element(regionMeter()).toBeVisible();
  const [, total] = reading();
  expect(duplicates()).toEqual([]);
  // Marked in another tab: the page hears the storage event as it hears its own marks.
  const value = JSON.stringify({
    version: 1,
    entries: { [`feature:${CROSSING}`]: { manual: { source: "manual", state: "found" } } },
  });
  localStorage.setItem("atlas.progress", value);
  dispatchEvent(new StorageEvent("storage", { key: "atlas.progress", newValue: value }));
  await expect.poll(reading).toEqual([1, total]);
  await act({ ref: en.completion.details, action: "press" });
  await expect.poll(() => categoryRows().length).toBeGreaterThan(1);
});

test("a counted file that fails takes the region's figure away rather than drop its groups", async () => {
  const merchantsUrl = "/data/regions/fixture-land/merchants.fedcba9876543210.json";
  const spy = serve(FILES, { [merchantsUrl]: 500 });
  await openApp("/fixture-land?x=100&y=50&res=0.5");
  // The legend has counted its rows from the features file, so the figure would show by now.
  await expect.element(page.getByRole("button", { name: en.filters.actions })).toBeVisible();
  await expect.poll(() => requestedUrls(spy).includes(merchantsUrl)).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(regionMeter().query()).toBeNull();
  expect(page.getByRole("button", { name: en.completion.details }).query()).toBeNull();
});

test("panning with All containers on does not recluster its layer", async () => {
  const requests = serve(CATALOG_FILES);
  await openApp("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(page.getByRole("button", { name: en.catalog.allContainers })).toBeVisible();
  await act({ ref: en.catalog.allContainers, action: "setPressed", args: [true] });
  await expect.poll(() => requestedUrls(requests)).toContain(FULL_REQUEST);
  await quiet();
  const refresh = vi.spyOn(Cluster.prototype, "refresh");
  map().element().focus();
  await userEvent.keyboard("{ArrowRight}");
  await expect.poll(() => param("x")).not.toBe("-100");
  await quiet();
  expect(refresh).not.toHaveBeenCalled();
});

test("panning with Hide found on leaves the pin and catalogue clusters intact", async () => {
  const requests = serve(CATALOG_FILES);
  await openApp("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(page.getByRole("button", { name: en.catalog.allContainers })).toBeVisible();
  await act({ ref: en.catalog.allContainers, action: "setPressed", args: [true] });
  await expect.poll(() => requestedUrls(requests)).toContain(FULL_REQUEST);
  await act({ ref: en.catalog.herbs, action: "press" });
  await act({
    ref: fill(en.catalog.herbFilter, { name: "Fixture Moss" }),
    action: "setPressed",
    args: [true],
  });
  await act({ ref: en.progress.hideFound, action: "setChecked", args: [true] });
  await quiet();
  const refresh = vi.spyOn(Cluster.prototype, "refresh");
  map().element().focus();
  await userEvent.keyboard("{ArrowRight}");
  await expect.poll(() => param("x")).not.toBe("-100");
  await quiet();
  expect(refresh).not.toHaveBeenCalled();
});

test("an agent exports, merges, replaces and confirms clearing progress", async () => {
  const unreadable = { manual: { state: "future" } };
  localStorage.setItem(
    "atlas.progress",
    JSON.stringify({
      version: 1,
      entries: { [`feature:${CROSSING}`]: unreadable, [`quest:${Q1}`]: null },
    }),
  );
  await openRegion(`/fixture-land?x=100&y=50&res=0.5&sel=${CROSSING}`);
  const feature = fill(en.progress.markFeature, { name: "Fixture Crossing" });
  await act({ ref: feature, action: "setChecked", args: [true] });
  await expect.element(page.getByRole("checkbox", { name: feature })).toBeChecked();
  await act({ ref: en.progress.settings, action: "press" });
  const settings = page.getByRole("dialog", { name: en.progress.title });
  await expect.element(settings).toBeVisible();
  await expect.element(settings.getByText(en.progress.unreadable)).toBeVisible();
  expect(expectEveryoneNamed()).toEqual(
    expect.arrayContaining([
      en.progress.title,
      en.progress.export,
      en.progress.merge,
      en.progress.replace,
      en.progress.reset,
    ]),
  );

  const createUrl = vi.spyOn(URL, "createObjectURL");
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  await act({ ref: en.progress.export, action: "press" });
  const blob = createUrl.mock.calls[0]?.[0];
  expect(blob).toBeInstanceOf(Blob);
  const backup = JSON.parse(await (blob as Blob).text());
  expect(backup).toMatchObject({
    version: 1,
    atlasBuild: "0.0.0.1/manifest.aaaaaaaaaaaaaaaa.json",
  });
  expect(backup.entries[`feature:${CROSSING}`].manual.state).toBe("found");

  const fileInput = settings.element().querySelector<HTMLInputElement>('input[type="file"]');
  if (fileInput === null) throw new Error("Missing progress file input");
  const choose = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => undefined);
  await act({ ref: en.progress.chooseFile, action: "press" });
  expect(choose).toHaveBeenCalled();
  const entry = { manual: { source: "manual", state: "found" } };
  const incoming = {
    ...backup,
    atlasBuild: "another-build",
    entries: {
      [`quest:${Q1}`]: entry,
      ...Object.fromEntries(
        Array.from({ length: 12 }, (_, index) => [`feature:unknown-${index}`, entry]),
      ),
    },
  };
  const upload = (value: unknown) =>
    userEvent.upload(
      fileInput,
      new File([JSON.stringify(value)], "progress.json", { type: "application/json" }),
    );
  await upload({ ...incoming, version: 2 });
  await act({ ref: en.progress.merge, action: "press" });
  await expect.element(settings.getByText(en.progress.invalid)).toBeVisible();
  await userEvent.upload(
    fileInput,
    new File([new Uint8Array(4 * 1024 * 1024 + 1)], "large.json", { type: "application/json" }),
  );
  await expect.element(settings.getByText(fill(en.progress.tooLarge, { size: 4 }))).toBeVisible();
  await upload(incoming);
  await act({ ref: en.progress.merge, action: "press" });
  await expect
    .element(settings.getByText(fill(en.progress.skipped_other, { number: 12 })))
    .toBeVisible();
  await expect.element(settings.getByText("feature:unknown-0", { exact: true })).toBeVisible();
  await expect
    .element(settings.getByText("feature:unknown-10", { exact: true }))
    .not.toBeInTheDocument();
  await expect.element(settings.getByText(en.progress.differentBuild)).toBeVisible();
  const stored = () => JSON.parse(localStorage.getItem("atlas.progress") ?? "{}").entries;
  expect(stored()).toEqual({ [`feature:${CROSSING}`]: entry, [`quest:${Q1}`]: entry });
  await expect.element(settings.getByText(en.progress.unreadable)).not.toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem("atlas.progress.unreadable-backup") ?? "{}")).toEqual({
    [`feature:${CROSSING}`]: { raw: unreadable, backedUpAt: expect.any(Number) },
    [`quest:${Q1}`]: { raw: null, backedUpAt: expect.any(Number) },
  });

  await upload(incoming);
  const replacement = await agent.act({ steps: [{ ref: en.progress.replace, action: "press" }] });
  expect(replacement.ok).toBe(false);
  await settings.getByRole("button", { name: en.progress.replace, exact: true }).click();
  await expect.poll(() => Object.keys(stored())).toEqual([`quest:${Q1}`]);
  await expect.element(settings.getByRole("button", { name: en.progress.reset })).toBeEnabled();
  await act({ ref: en.progress.reset, action: "press" });
  await expect.element(settings.getByText(en.progress.confirmReset)).toBeVisible();
  expect(Object.keys(stored())).toEqual([`quest:${Q1}`]);
  await act({ ref: en.progress.keep, action: "press" });
  await act({ ref: en.progress.reset, action: "press" });
  const reset = await agent.act({ steps: [{ ref: en.progress.clear, action: "press" }] });
  expect(reset.ok).toBe(false);
  expect(Object.keys(stored())).toEqual([`quest:${Q1}`]);
  await settings.getByRole("button", { name: en.progress.clear, exact: true }).click();
  await expect.poll(stored).toEqual({});
  await expect.element(settings.getByText(en.progress.resetDone)).toBeVisible();
  await act({ ref: en.progress.title, action: "press", args: [en.progress.close] });
  await expect.element(settings).not.toBeInTheDocument();
});

test("an agent reads a quest start's card, marks the quest done and opens it in the journal", async () => {
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&start=${Q1}`);
  const startCard = page.getByRole("region", { name: en.quests.startCard });
  await expect.element(startCard.getByText(en.quests.type.secondary)).toBeVisible();
  const mark = fill(en.progress.markStart, { name: "The Fixture Errand" });
  expect(expectEveryoneNamed()).toEqual(
    expect.arrayContaining([en.quests.openInJournal, en.feature.close, mark]),
  );
  await act({ ref: mark, action: "setChecked", args: [true] });
  await expect.element(page.getByRole("checkbox", { name: mark, exact: true })).toBeChecked();
  await act({ ref: en.quests.openInJournal, action: "press" });
  await expect.poll(() => [param("quest"), param("start")]).toEqual([Q1, null]);
  await expect.element(startCard).not.toBeInTheDocument();
  await expect.element(questPanel()).toBeVisible();
});

test("the open quest's own start shows no second card, and no two names clash", async () => {
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&quest=${Q1}&start=${Q1}`);
  await showTab("quests");
  await expect
    .element(questPanel().getByRole("heading", { name: "The Fixture Errand" }))
    .toBeVisible();
  await expect
    .element(page.getByRole("region", { name: en.quests.startCard }))
    .not.toBeInTheDocument();
  expect(duplicates()).toEqual([]);
});

test("an agent switches the left panel between the filters and the journal", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(legend()).toBeVisible();
  await expect.element(questPanel()).not.toBeInTheDocument();

  await showTab("quests");
  await expect.element(questTab()).toHaveAttribute("aria-expanded", "true");
  await expect.element(questPanel()).toBeVisible();
  await expect.element(legend()).not.toBeInTheDocument();
  expect(localStorage.getItem("atlas.leftTab")).toBe('"quests"');

  await showTab("filters");
  await expect.element(legend()).toBeVisible();
  await expect.element(questPanel()).not.toBeInTheDocument();
});

test("an agent goes inside a place and changes the floor with the level picker", async () => {
  await openRegion(`/fixture-land?x=0&y=0&res=4&sel=${DOOR}`);
  await expect.element(card()).toBeVisible();

  await act({ ref: en.feature.goInside, action: "press" });
  await expect.poll(() => param("floor")).toBe("house.1");
  await expect.poll(() => Number(param("res"))).toBeLessThanOrEqual(0.5);
  const ground = fill(en.interior.levelGround, { number: 1 });
  const upstairs = fill(en.interior.levelAbove, { number: 2 });
  await expect.element(levelButton(ground)).toHaveAttribute("aria-pressed", "true");
  expect(param("sel")).toBe(DOOR);
  expect(expectEveryoneNamed()).toEqual(expect.arrayContaining([ground, upstairs]));
  expect(duplicates()).toEqual([]);

  await act({ ref: upstairs, action: "toggle" });
  await expect.poll(() => param("floor")).toBe("house.2");
  await expect.element(levelButton(upstairs)).toHaveAttribute("aria-pressed", "true");
  await act({ ref: ground, action: "toggle" });
  await expect.poll(() => param("floor")).toBe("house.1");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
});

test("an agent turns indoor maps on, picks a level and turns them off", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  const levels = () => page.getByRole("group", { name: en.interior.levels });

  await act({ ref: en.filters.layers, action: "press" });
  await act({ ref: en.interior.onMap, action: "setChecked", args: [true] });
  await act({ ref: en.filters.layers, action: "setOpen", args: [false] });
  await expect.element(levels()).toBeVisible();
  expect(localStorage.getItem("atlas.interiorsOnMap")).toBe("true");
  expect(duplicates()).toEqual([]);

  const upstairs = fill(en.interior.levelAbove, { number: 2 });
  await act({ ref: upstairs, action: "toggle" });
  await expect.poll(() => param("floor")).toBe("house.2");
  await expect.element(levelButton(upstairs)).toHaveAttribute("aria-pressed", "true");

  await act({ ref: en.filters.layers, action: "press" });
  await act({ ref: en.interior.onMap, action: "setChecked", args: [false] });
  await act({ ref: en.filters.layers, action: "setOpen", args: [false] });
  await expect.element(levels()).not.toBeInTheDocument();
  await expect.poll(() => param("floor")).toBeNull();
  await quiet();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
});

const LEGEND_ROWS = [
  pinFilterName("Signpost", "RoadSign"),
  pinFilterName("Entrance", "Entrance"),
  en.filters.expansion.base,
  en.quests.legendType.main,
  en.quests.legendType.secondary,
  en.quests.legendType.contract,
  en.quests.legendType.treasureHunt,
  en.monster.layer,
];

const CATEGORY_HEADERS = [
  [en.filters.category.general, "general"],
  [en.filters.category.exploration, "exploration"],
] as const;

test("the bridge lists every legend control, the journal sections and Map layers", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  const labels = expectEveryoneNamed();
  for (const label of [
    ...LEGEND_ROWS,
    // A category's header button is a part of its group's toolbar, pressed by its name.
    ...CATEGORY_HEADERS.map(([name]) => name),
    en.filters.actions,
    en.completion.region,
    en.completion.details,
    en.filters.layers,
  ]) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label);
  }
  await act({ ref: en.filters.actions, action: "press" });
  await expect
    .poll(() => onPage().find((entry) => entry.label === en.filters.actions)?.buttons)
    .toEqual([en.filters.showAll, en.filters.hideAll, en.filters.reset, en.filters.hideCounts]);
  await act({ ref: en.filters.actions, action: "setOpen", args: [false] });
  await showTab("quests");
  expect(expectEveryoneNamed()).toContain(en.quests.journalGroups);
});

test("each legend row can be toggled through the bridge", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  for (const name of LEGEND_ROWS) {
    const row = page.getByRole("button", { name, exact: true });
    await act({ ref: name, action: "setPressed", args: [false] });
    await expect.element(row).toHaveAttribute(...HIDDEN);
    await act({ ref: name, action: "setPressed", args: [true] });
    await expect.element(row).toHaveAttribute(...SHOWN);
  }
});

test("a press of the open tab collapses the left panel, and an agent's tab choice opens it again", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  const toggle = page.getByRole("tab", { name: en.filters.heading });
  await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
  await toggle.click();
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
  await expect.element(legend()).not.toBeInTheDocument();
  expect(localStorage.getItem("atlas.legendOpen")).toBe("false");
  await showTab("quests");
  await expect.element(questPanel()).toBeVisible();
  expect(localStorage.getItem("atlas.legendOpen")).toBe("true");
  // The open tab's own value reopens the panel a press closed.
  const filters = page.getByRole("tab", { name: en.filters.heading });
  await filters.click();
  await filters.click();
  await expect.element(filters).toHaveAttribute("aria-expanded", "false");
  await showTab("filters");
  await expect.element(filters).toHaveAttribute("aria-expanded", "true");
  await expect.element(legend()).toBeVisible();
});

const duplicates = (): Array<string> => {
  const labels = onPage().map((entry) => entry.label ?? "");
  return [...new Set(labels.filter((label, at) => labels.indexOf(label) !== at))];
};

// A trigger that renders the atlas's Button registers both parts with the bridge.
test("no two components share a name on the region page with the legend or the journal", async () => {
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}`);
  await expect.element(legend()).toBeVisible();
  expect(duplicates()).toEqual([]);
  await showTab("quests");
  await expect.element(questPanel()).toBeVisible();
  expect(duplicates()).toEqual([]);
});

test("no two components share a name with the level picker shown", async () => {
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}&floor=house.1`);
  await expect.element(levelButton(fill(en.interior.levelGround, { number: 1 }))).toBeVisible();
  expect(duplicates()).toEqual([]);
});

test("no two components share a name with the shortcut list open", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  await act({ ref: en.shortcuts.open, action: "press" });
  await expect.element(helpDialog()).toBeVisible();
  expect(duplicates()).toEqual([]);
});

test("the compact entrance actions each have one agent name and the guide remains a link", async () => {
  await page.viewport(360, 800);
  const door = featureJson("fixture_cave_mouth", "Entrance", -108, -100, {
    nameStringId: "9000001",
  });
  serve({
    ...FILES,
    "/data/regions/fixture-land/features.0000000000000000.json": {
      region: "fixture-land",
      features: [door],
    },
  });
  await openApp(`/fixture-land?sel=${door.id}`);
  const name = "Fixture Crossing";
  const mark = fill(en.progress.markFeature, { name });
  const guide = fill(en.guides.open, { name, wiki: en.guides.fandom });
  const link = card().getByRole("link", { name: guide });
  await expect.element(link).toBeVisible();
  expect(expectEveryoneNamed()).toEqual(expect.arrayContaining([en.feature.goInside, mark, guide]));
  expect(duplicates()).toEqual([]);
  await act({ ref: mark, action: "setChecked", args: [true] });
  await expect.element(card().getByRole("checkbox", { name: mark })).toBeChecked();
  const clicked = vi.fn((event: Event) => event.preventDefault());
  link.element().addEventListener("click", clicked);
  await act({ ref: guide, action: "press" });
  expect(clicked).toHaveBeenCalledOnce();
  await act({ ref: en.feature.goInside, action: "press" });
  await expect.poll(() => param("floor")).not.toBeNull();
});

test("on a phone an agent uses the top row, the panel tabs and the sheet, and no two components share a name", async () => {
  await page.viewport(390, 844);
  await openApp("/fixture-land?x=-100&y=-150&res=0.5");
  const handle = page.getByRole("button", { name: en.layout.handle });
  await expect.element(handle).toHaveAttribute("data-snap-point", "6.5rem");
  expect(duplicates()).toEqual([]);
  await act({ ref: en.layout.choose, action: "setValue", args: ["quests"] });
  await expect
    .element(page.getByRole("tab", { name: en.layout.quests }))
    .toHaveAttribute("aria-selected", "true");
  await expect.element(handle).toHaveAttribute("data-snap-point", "0.5");
  await expect.element(questPanel()).toBeVisible();
  await act({ ref: en.layout.panels, action: "setSnapPoint", args: [1] });
  await expect.element(handle).toHaveAttribute("data-snap-point", "1");
  await act({ ref: en.layout.choose, action: "setValue", args: ["filters"] });
  await expect.element(showing(9, 9)).toBeVisible();
  expect(duplicates()).toEqual([]);
  await act({ ref: en.layout.panels, action: "setSnapPoint", args: ["6.5rem"] });
  await expect.element(handle).toHaveAttribute("data-snap-point", "6.5rem");
  await act({ ref: en.layout.openSearch, action: "press" });
  await expect.element(field()).toBeVisible();
  expect(duplicates()).toEqual([]);
  await act({ ref: en.layout.closeSearch, action: "press" });
  await expect.element(field()).not.toBeInTheDocument();
});

test("with a phone held sideways an agent uses the side panel's tabs and search, and no two components share a name", async () => {
  await page.viewport(844, 390);
  await openApp("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(page.getByRole("complementary", { name: en.layout.panels })).toBeVisible();
  expect(duplicates()).toEqual([]);
  expect(onPage().some((entry) => entry.component === "drawer")).toBe(false);
  await act({ ref: en.layout.choose, action: "setValue", args: ["quests"] });
  await expect.element(questPanel()).toBeVisible();
  expect(duplicates()).toEqual([]);
  await act({ ref: en.layout.choose, action: "setValue", args: ["filters"] });
  await expect.element(showing(9, 9)).toBeVisible();
  await act({ ref: en.layout.openSearch, action: "press" });
  await expect.element(field()).toBeVisible();
  expect(duplicates()).toEqual([]);
  await act({ ref: en.layout.closeSearch, action: "press" });
  await expect.element(field()).not.toBeInTheDocument();
});

test("an agent searches for a place and chooses it", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  await act(
    { ref: en.search.label, action: "setValue", args: ["Fixture"] },
    { ref: en.search.label, action: "setValue", args: ["Fixture Crossing"] },
  );
  await expect.poll(() => param("sel")).toBe(CROSSING);
  await expect.element(card()).toBeVisible();
  await expect.element(card().getByRole("heading", { name: "Fixture Crossing" })).toBeVisible();
  await expect.element(field()).toHaveValue("Fixture Crossing");
  await act({ ref: en.feature.close, action: "press" });
  await expect.element(card()).not.toBeInTheDocument();
  await expect.poll(() => param("sel")).toBeNull();
});

test("an agent searches for a quest and chooses it", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(questPanel()).not.toBeInTheDocument();
  await act(
    { ref: en.search.label, action: "setValue", args: ["Errand"] },
    { ref: en.search.label, action: "setValue", args: ["The Fixture Errand"] },
  );
  await expect.poll(() => param("quest")).toBe(Q1);
  await expect.element(questPanel()).toBeVisible();
  await expect.element(questPanel().getByRole("button", { name: en.quests.back })).toBeVisible();
  const guide = fill(en.guides.open, { name: "The Fixture Errand", wiki: en.guides.fandom });
  const link = questPanel().getByRole("link", { name: guide });
  await expect
    .element(link)
    .toHaveAttribute("href", "https://witcher.fandom.com/wiki/The_Fixture_Errand");
  await expect.element(link).toHaveAttribute("rel", "noopener noreferrer");
  expect(expectEveryoneNamed()).toContain(guide);
  expect(duplicates()).toEqual([]);
});

test("an agent expands a tall place card and collapses it again", async () => {
  serve(CATALOG_FILES);
  await openRegion(`/fixture-land?sel=${encodeURIComponent(CHEST)}`);
  await expect.element(card().getByText("Fixture Sword")).toBeVisible();
  // A window this short makes the chest's contents taller than the compact card.
  await page.viewport(1920, 400);
  await expect.element(page.getByRole("button", { name: en.feature.expand })).toBeVisible();
  expect(expectEveryoneNamed()).toContain(en.feature.expand);
  expect(duplicates()).toEqual([]);
  const compact = card().element().getBoundingClientRect().height;
  await act({ ref: en.feature.expand, action: "press" });
  // The name is the action, so the button has no aria-expanded to read it twice.
  const collapse = page.getByRole("button", { name: en.feature.collapse });
  await expect.element(collapse).toBeVisible();
  await expect.element(collapse).not.toHaveAttribute("aria-expanded");
  expect(expectEveryoneNamed()).toContain(en.feature.collapse);
  await expect.poll(() => card().element().getBoundingClientRect().height).toBeGreaterThan(compact);
  await act({ ref: en.feature.collapse, action: "press" });
  await expect.element(page.getByRole("button", { name: en.feature.expand })).toBeVisible();
  await expect.poll(() => card().element().getBoundingClientRect().height).toBe(compact);
});

test("an agent's list stops at the limit and ends with a note that is named and not chosen", async () => {
  const count = 250;
  const ids = Array.from({ length: count }, (_, at) => `91002${String(at).padStart(3, "0")}`);
  serveSearch(
    ids.map((id, at) => featureJson(`place_${at}`, "RoadSign", at, 0, { nameStringId: id })),
    Object.fromEntries(ids.map((id, at) => [id, `Place ${at}`])),
  );
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  await act({ ref: en.search.label, action: "setValue", args: ["p"] });
  const note = fill(en.search.limited, { shown: 200, total: count });
  const row = page.getByRole("option", { name: note });
  await expect.element(row).toBeInTheDocument();
  await expect.element(row).toHaveAttribute("aria-disabled", "true");
  // The bridge counts the 200 rows and the note, not the 250 matches.
  expect(onPage().find((entry) => entry.label === en.search.label)?.more).toBe(201);
  expectEveryoneNamed();
  expect(duplicates()).toEqual([]);
  expect(field().element()).toHaveValue("p");
});

test("an agent finds a notable item, and the loot groups stand open", async () => {
  const requests = serve(CATALOG_FILES);
  await openRegion("/fixture-land");
  await expect.element(page.getByRole("button", { name: en.catalog.allContainers })).toBeVisible();
  expect(requestedUrls(requests)).not.toContain(LOOT_REQUEST);
  expect(requestedUrls(requests)).not.toContain(FULL_REQUEST);
  await act({ ref: en.search.label, action: "setValue", args: ["Sword"] });
  // The item's row sums up where it is had.
  await expect
    .element(page.getByRole("option", { name: /^Fixture Sword, (?:.* · )?Found in 1 place$/u }))
    .toBeVisible();
  await act({ ref: en.search.label, action: "setValue", args: [CHEST] });
  await expect.poll(() => param("sel")).toBe(CHEST);
  await expect.element(card().getByText("Fixture Sword")).toBeVisible();
  await expect.element(card().getByText(en.catalog.later)).toBeVisible();
  await expect.element(card().getByText(en.catalog.relic)).toBeVisible();
  // Each item line is a popover an agent opens by pressing its name.
  const swordTip = fill(en.catalog.itemIn, { name: "Fixture Sword", section: en.catalog.always });
  expect(expectEveryoneNamed()).toContain(swordTip);
  await act({ ref: swordTip, action: "press" });
  const tip = page.getByRole("dialog", { name: "Fixture Sword" });
  await expect.element(tip.getByRole("region", { name: en.catalog.itemDetails })).toBeVisible();
  // Open, the popover takes its title's name.
  expect(duplicates()).toEqual([]);
  await act({ ref: "Fixture Sword", action: "setOpen", args: [false] });
  await expect.element(tip).not.toBeInTheDocument();
  // Two items of one quest: each links it, named after its item.
  const questLink = (owner: string) =>
    fill(en.catalog.questLinkOf, {
      label: fill(en.catalog.questLink, { name: "The Fixture Errand" }),
      owner,
    });
  await expect
    .element(card().getByRole("button", { name: questLink("Fixture Letter"), exact: true }))
    .toBeVisible();
  await expect
    .element(card().getByRole("button", { name: questLink("Fixture Seal"), exact: true }))
    .toBeVisible();
  // The errand that left the map links it too, named after its group.
  await expect
    .element(
      card().getByRole("button", {
        name: questLink(fill(en.catalog.placedDuring, { quest: "The Fixture Errand" })),
        exact: true,
      }),
    )
    .toBeVisible();
  expect(expectEveryoneNamed()).toEqual(
    expect.arrayContaining([
      questLink("Fixture Letter"),
      questLink("Fixture Seal"),
      questLink(fill(en.catalog.placedDuring, { quest: "The Fixture Errand" })),
      fill(en.catalog.itemIn, {
        name: "Fixture Map",
        section: fill(en.catalog.placedDuring, { quest: "The Fixture Errand" }),
      }),
    ]),
  );
  expect(duplicates()).toEqual([]);
  // "Chest" is the atlas's word for the kind, so no guide gets a link for it.
  await expect.element(card().getByRole("link")).not.toBeInTheDocument();
  expect(requestedUrls(requests)).toEqual(expect.arrayContaining([LOOT_REQUEST, FULL_REQUEST]));
  await expect.element(card().getByText("1 of these")).toBeVisible();
  await expect.element(card().getByText("×2–4")).toBeVisible();
  await expect.element(card().getByText("from level 4")).toBeVisible();
  await expect.element(card().getByText(en.catalog.may)).toBeVisible();
  expect(card().element().textContent).not.toContain("%");
  // Two coins of one name in one section: each line's name says which of them it is.
  const coin = (number: number) =>
    fill(en.catalog.itemInNumbered, {
      name: "Fixture Coin",
      number,
      total: 2,
      section: fill(en.catalog.rolls, { number: 1 }),
    });
  expect(expectEveryoneNamed()).toEqual(expect.arrayContaining([coin(1), coin(2)]));
  expect(duplicates()).toEqual([]);
});

const SMITH_GUIDE = fill(en.guides.open, { name: "Fixture Smith", wiki: en.guides.fandom });
const LEGEND = "/data/legend.eeeeeeeeeeeeeeee.json";

test("a vendor's name that only one of the game's characters carries links to the guides", async () => {
  serve(CATALOG_FILES);
  await openRegion(`/fixture-land?sel=${SMITH}`);
  await expect.element(card().getByRole("link", { name: SMITH_GUIDE })).toBeVisible();
});

test("a vendor there at a new game who leaves later shows no note that it appears later", async () => {
  const file = "/data/regions/fixture-land/merchants.fedcba9876543210.json";
  const stays = (merchant: typeof Merchant.Encoded) =>
    merchant.id === SMITH
      ? {
          ...merchant,
          conditions: [
            { _tag: "Fact" as const, fact: "q310_started", operator: "<" as const, value: 1 },
          ],
          availability: "new-game" as const,
        }
      : merchant;
  const encoded = Schema.encodeSync(MerchantsFile)(merchants);
  serve({ ...CATALOG_FILES, [file]: { ...encoded, merchants: encoded.merchants.map(stays) } });
  await openRegion(`/fixture-land?sel=${SMITH}`);
  await expect.element(card().getByText(en.catalog.when.dayFromStart)).toBeVisible();
  await expect.element(card().getByText(en.catalog.later)).not.toBeInTheDocument();
});

test("a vendor's name that several of the game's characters carry gets no guide link", async () => {
  const shared = { ...(CATALOG_FILES[LEGEND] as object), sharedNameStringIds: ["9000800"] };
  serve({ ...CATALOG_FILES, [LEGEND]: shared });
  await openRegion(`/fixture-land?sel=${SMITH}`);
  await expect
    .element(card().getByRole("heading", { name: "Blacksmith, Fixture Crossing" }))
    .toBeVisible();
  await expect.element(card().getByRole("link", { name: SMITH_GUIDE })).not.toBeInTheDocument();
});

test("no two components share a name in a merchant's stock and Gwent section with the journal open", async () => {
  serve(CATALOG_FILES);
  await openRegion("/fixture-land");
  await showTab("quests");
  await expect.element(questPanel()).toBeVisible();
  await act({ ref: en.search.label, action: "setValue", args: ["Blacksmith"] });
  await act({ ref: en.search.label, action: "setValue", args: [SMITH] });
  await expect
    .element(card().getByRole("heading", { name: "Fixture Smith, Fixture Crossing" }))
    .toBeVisible();
  // The stock is grouped by kind, each group closed until pressed (docs/ui.md §6.8).
  // The group's name stays while the filter changes its count, which is the description.
  const other = en.catalog.stockGroup.other;
  const coin = (number: number) =>
    fill(en.catalog.itemInNumbered, {
      name: "Fixture Coin",
      number,
      total: 2,
      section: en.catalog.stockGroup.other,
    });
  await expect.element(page.getByRole("button", { name: coin(2) })).not.toBeInTheDocument();
  await act({ ref: other, action: "press" });
  // Same-named stock lines.
  await expect.element(page.getByRole("button", { name: coin(2) })).toBeVisible();
  expect(expectEveryoneNamed()).toEqual(expect.arrayContaining([coin(1), coin(2)]));
  // The filter keeps the lines whose names match, and says so when none does.
  await act({ ref: en.catalog.stockFilter, action: "setValue", args: ["nothing like it"] });
  await expect.element(card().getByText(en.catalog.stockNone)).toBeVisible();
  await act({ ref: en.catalog.stockFilter, action: "setValue", args: ["coin"] });
  await expect.element(page.getByRole("button", { name: coin(1) })).toBeVisible();
  await expect
    .element(card().getByRole("button", { name: other, exact: true }))
    .toHaveAccessibleDescription(fill(en.catalog.stockGroupItems_other, { number: 2 }));
  // The Gwent game's quest and the card's quest each name what links them, apart from the journal's row.
  const gwentQuest = fill(en.catalog.questLinkOf, {
    label: "The Fixture Errand",
    owner: "Fixture Card Player",
  });
  await expect.element(card().getByRole("button", { name: gwentQuest })).toBeVisible();
  await act({
    ref: fill(en.gwent.cardIn, { name: "Fixture Lute Card", section: en.gwent.won }),
    action: "press",
  });
  const cardQuest = fill(en.catalog.questLinkOf, {
    label: fill(en.catalog.questLink, { name: "The Fixture Errand" }),
    owner: "Fixture Lute Card",
  });
  await expect.element(card().getByRole("button", { name: cardQuest })).toBeVisible();
  expect(expectEveryoneNamed()).toEqual(expect.arrayContaining([gwentQuest, cardQuest]));
  await expect.element(questPanel()).toBeVisible();
  expect(duplicates()).toEqual([]);
});

test("an agent uses the left panel's tabs, ticks and chooses a Gwent card, and every control is named once", async () => {
  serve(CATALOG_FILES);
  await openRegion("/fixture-land");
  const gwentTab = page.getByRole("tab", { name: en.gwent.checklist.heading });
  await act({ ref: en.layout.choose, action: "setValue", args: ["gwent"] });
  await expect.element(gwentTab).toHaveAttribute("aria-expanded", "true");
  const lute = "Fixture Lute Card";
  const owned = fill(en.gwent.checklist.owned, { name: lute });
  const choose = fill(en.gwent.checklist.choose, { name: lute });
  await act({ ref: owned, action: "setChecked", args: [true] });
  await expect.element(page.getByRole("checkbox", { name: owned })).toBeChecked();
  const labels = expectEveryoneNamed();
  for (const label of [
    en.layout.choose,
    en.gwent.checklist.filter,
    en.gwent.checklist.hideOwned,
    en.gwent.checklist.groups,
    owned,
    choose,
  ]) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label);
  }
  expect(duplicates()).toEqual([]);
  // The card opens its item view in the tabs' place; Clear brings the tab back.
  await act({ ref: choose, action: "press" });
  await expect.poll(() => param("item")).toBe("9000901");
  const heading = fill(en.items.heading, { name: lute });
  await expect.element(page.getByRole("region", { name: heading })).toBeVisible();
  expect(onPage().map((entry) => entry.label)).not.toContain(choose);
  expect(duplicates()).toEqual([]);
  await act({ ref: fill(en.items.closeLabel, { heading }), action: "press" });
  await expect.poll(() => param("item")).toBeNull();
  await expect.element(gwentTab).toHaveAttribute("aria-selected", "true");
  await showTab("quests");
  await expect.element(questPanel()).toBeVisible();
  expect(localStorage.getItem("atlas.leftTab")).toBe('"quests"');
});

test("on a phone the Gwent tab's controls are named once, with an item view open too", async () => {
  await page.viewport(390, 844);
  serve(CATALOG_FILES);
  await openApp("/fixture-land?item=9000901");
  await act({ ref: en.layout.choose, action: "setValue", args: ["gwent"] });
  await expect
    .element(page.getByRole("region", { name: en.gwent.checklist.heading }))
    .toBeVisible();
  await expect
    .element(
      page.getByRole("region", { name: fill(en.items.heading, { name: "Fixture Lute Card" }) }),
    )
    .toBeVisible();
  expectEveryoneNamed();
  expect(duplicates()).toEqual([]);
});

test("the All containers row counts marked containers against the featured file's total, without the full file", async () => {
  const barrel = "container:fixture-land/W3AnimatedContainer/fixture_barrel";
  const entry = { manual: { source: "manual", state: "found" } };
  localStorage.setItem(
    "atlas.progress",
    JSON.stringify({ version: 1, entries: { [barrel]: entry } }),
  );
  const requests = serve(CATALOG_FILES);
  await openRegion("/fixture-land");
  await expect
    .element(page.getByRole("button", { name: en.catalog.allContainers }))
    .toHaveAccessibleDescription(fill(en.progress.foundDescription, { found: 1, total: 2 }));
  expect(requestedUrls(requests)).not.toContain(FULL_REQUEST);
});

test("the Notable containers row counts its marked containers", async () => {
  const chest = "container:fixture-land/W3AnimatedContainer/fixture_chest";
  const entry = { manual: { source: "manual", state: "found" } };
  localStorage.setItem(
    "atlas.progress",
    JSON.stringify({ version: 1, entries: { [chest]: entry } }),
  );
  serve(CATALOG_FILES);
  await openRegion("/fixture-land");
  await expect
    .element(page.getByRole("button", { name: en.catalog.notableFilter }))
    .toHaveAccessibleDescription(fill(en.progress.foundDescription, { found: 1, total: 1 }));
});

test("the catalogue's container and herb choices survive a reload", async () => {
  serve(CATALOG_FILES);
  const { screen } = await openApp("/fixture-land");
  const all = page.getByRole("button", { name: en.catalog.allContainers });
  await expect
    .element(all)
    .toHaveAccessibleDescription(fill(en.progress.foundDescription, { found: 0, total: 2 }));
  await expect.element(all.getByText("0 / 2")).toBeVisible();
  await all.click();
  const barrel = page.getByRole("button", {
    name: fill(en.catalog.containerFilter, { name: "Barrel" }),
  });
  await barrel.click();
  await page.getByRole("button", { name: en.catalog.herbs }).click();
  const moss = page.getByRole("button", {
    name: fill(en.catalog.herbFilter, { name: "Fixture Moss" }),
  });
  await moss.click();
  await expect.element(moss).toHaveAttribute(...SHOWN);

  await screen.unmount();
  await openApp("/fixture-land");
  await expect.element(all).toHaveAttribute(...SHOWN);
  await expect.element(barrel).toHaveAttribute(...HIDDEN);
  await page.getByRole("button", { name: en.catalog.herbs }).click();
  await expect.element(moss).toHaveAttribute(...SHOWN);
});

test("an agent changes catalogue filters and guide links", async () => {
  const requests = serve(CATALOG_FILES);
  await openRegion("/fixture-land");
  await expect.element(page.getByRole("button", { name: en.catalog.allContainers })).toBeVisible();
  // The notable chest no pin owns has its own row, on by default.
  const notable = page.getByRole("button", { name: en.catalog.notableFilter });
  await expect.element(notable).toHaveAttribute(...SHOWN);
  await act({ ref: en.catalog.notableFilter, action: "setPressed", args: [false] });
  await expect.element(notable).toHaveAttribute(...HIDDEN);
  await act({ ref: en.catalog.notableFilter, action: "setPressed", args: [true] });
  await expect.element(notable).toHaveAttribute(...SHOWN);
  await act({ ref: en.catalog.allContainers, action: "setPressed", args: [true] });
  await expect
    .poll(() => requestedUrls(requests))
    .toEqual(expect.arrayContaining([LOOT_REQUEST, FULL_REQUEST]));
  for (const name of ["Chest", "Barrel", "Sack", "Crate", "Corpse", "Other container"]) {
    const ref = fill(en.catalog.containerFilter, { name });
    await act({ ref, action: "setPressed", args: [false] });
    await expect.element(page.getByRole("button", { name: ref })).toHaveAttribute(...HIDDEN);
  }
  await act({ ref: en.catalog.herbs, action: "press" });
  for (const name of ["Fixture Moss", "Fixture Root"]) {
    const ref = fill(en.catalog.herbFilter, { name });
    await act({ ref, action: "setPressed", args: [true] });
    await expect.element(page.getByRole("button", { name: ref })).toHaveAttribute(...SHOWN);
  }
  for (const kind of ["Blacksmith", "Herbalist", "Innkeeper", "Shopkeeper"]) {
    const merchant = fill(en.catalog.merchantFilter, { name: kind, id: kind });
    await act({ ref: merchant, action: "setPressed", args: [false] });
    await expect.element(page.getByRole("button", { name: merchant })).toHaveAttribute(...HIDDEN);
  }
  await act({ ref: en.guides.settings, action: "press" });
  await act(
    {
      ref: fill(en.guides.toggle, { wiki: en.guides.fandom }),
      action: "setChecked",
      args: [false],
    },
    {
      ref: fill(en.guides.toggle, { wiki: en.guides.fextralife }),
      action: "setChecked",
      args: [true],
    },
  );
  await act({ ref: en.search.label, action: "setValue", args: ["Crossing"] });
  await act({ ref: en.search.label, action: "setValue", args: [CROSSING] });
  const label = fill(en.guides.open, { name: "Fixture Crossing", wiki: en.guides.fextralife });
  await expect
    .element(card().getByRole("link", { name: label }))
    .toHaveAttribute("href", "https://thewitcher3.wiki.fextralife.com/Fixture+Crossing");
  expect(expectEveryoneNamed()).toContain(label);
  await expect
    .element(card().getByRole("link", { name: label }))
    .toHaveAttribute("target", "_blank");
  await expect
    .element(card().getByRole("link", { name: label }))
    .toHaveAttribute("rel", "noopener noreferrer");
  expect(duplicates()).toEqual([]);
});

test("an agent opens the map key, and Escape closes the guide links and leaves focus on their toggle", async () => {
  await openRegion("/fixture-land");
  await act({ ref: en.mapKey.heading, action: "press" });
  await expect.element(page.getByText(en.mapKey.objective)).toBeVisible();
  await expect.element(page.getByText(en.mapKey.area)).toBeVisible();
  await act({ ref: en.guides.settings, action: "press" });
  const toggle = page.getByRole("button", { name: en.guides.settings });
  await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
  const wiki = page.getByRole("checkbox", {
    name: fill(en.guides.toggle, { wiki: en.guides.fandom }),
  });
  wiki.element().focus();
  wiki
    .element()
    .dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", isComposing: true, bubbles: true }),
    );
  await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
  await userEvent.keyboard("{Escape}");
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
  await expect.element(toggle).toHaveFocus();
  // The Escape stayed in the group: the legend is still open.
  await expect
    .element(page.getByRole("tab", { name: en.filters.heading }))
    .toHaveAttribute("aria-expanded", "true");
});

test("an agent goes inside, finds the merchant there, follows a phase and checks stock", async () => {
  const requests = serve(CATALOG_FILES);
  await openRegion(`/fixture-land?sel=${DOOR}`);
  await act({ ref: en.feature.goInside, action: "press" });
  await expect.poll(() => param("floor")).toBe("house.1");
  expect(requestedUrls(requests)).not.toContain(FULL_REQUEST);
  expect(requestedUrls(requests)).not.toContain(LOOT_REQUEST);
  await act({ ref: en.search.label, action: "setValue", args: ["Herbalist"] });
  await act({
    ref: en.search.label,
    action: "setValue",
    args: ["fixture-land/Herbalist/fixture_herbalist"],
  });
  await expect
    .element(card().getByRole("heading", { name: "Fixture Herbalist, Fixture Crossing" }))
    .toBeVisible();
  await expect
    .element(card().getByText(fill(en.interior.levelGround, { number: 1 })))
    .toBeVisible();
  await act(
    { ref: en.catalog.stockFilter, action: "setValue", args: ["moss"] },
    { ref: en.catalog.alternatives, action: "press" },
  );
  await expect.element(card().getByText("Fixture Moss")).toBeVisible();
  // A phase's story conditions read as one spoiler-free note, with no raw names or coordinates.
  await expect.element(card().getByText(en.catalog.when.dayLater).first()).toBeVisible();
  expect(card().element().textContent).not.toContain("fixture_after_fire");
  expect(card().element().textContent).not.toMatch(/-?\d+, -?\d+/u);
  await act({ ref: fill(en.catalog.onMap, { name: "Place 1" }), action: "press" });
  await expect.poll(() => param("sel")).toMatch(/fixture_herbalist\/phase\/1$/u);
  await act({ ref: fill(en.catalog.onMap, { name: en.catalog.defaultPosition }), action: "press" });
  await expect.poll(() => param("sel")).toMatch(/fixture_herbalist$/u);
  await expect.element(card().getByText(en.catalog.when.dayFromStart)).not.toBeInTheDocument();
  await act({ ref: en.search.label, action: "setValue", args: ["Moss"] });
  // The item's row opens its sources on the map.
  const moss = resultOption("Fixture Moss");
  await expect.element(moss).toBeVisible();
  await act({
    ref: en.search.label,
    action: "setValue",
    args: [moss.element().getAttribute("aria-label")],
  });
  await expect.poll(() => param("item")).toBe("9000701");
  await expect
    .element(page.getByRole("heading", { name: fill(en.items.heading, { name: "Fixture Moss" }) }))
    .toBeVisible();
  await act({ ref: en.search.label, action: "setValue", args: ["Blacksmith"] });
  await expect.element(resultOption("Fixture Smith")).toBeVisible();
  await act({
    ref: en.search.label,
    action: "setValue",
    args: ["fixture-land/Blacksmith/fixture_smith"],
  });
  // Each craft names its type, so two crafts at one level do not read as "Master, Master".
  await expect.element(card().getByText("Blacksmith: Master", { exact: true })).toBeVisible();
  await expect.element(card().getByText("Armorer: Master", { exact: true })).toBeVisible();
  // A craft the game names on its trader pins takes the game's name.
  await expect.element(card().getByText("Runewright: Journeyman", { exact: true })).toBeVisible();
  await expect.element(card().getByText("Rich", { exact: true })).toBeVisible();
});

test("an agent can toggle every category header", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  const url = location.search;
  for (const [name, id] of CATEGORY_HEADERS) {
    const ref = categoryFilterName(name, id);
    await act({ ref, action: "press" });
    await expect.element(categoryFilter(name, id)).toHaveAttribute(...HIDDEN);
    await expect.element(showing(id === "general" ? 8 : 7, 9)).toBeVisible();

    await act({ ref, action: "press" });
    await expect.element(categoryFilter(name, id)).toHaveAttribute(...SHOWN);
    await expect.element(showing(9, 9)).toBeVisible();
  }
  expect(location.search).toBe(url);
});

test("an agent can hide all pins, show them again, hide counts and reset", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  const entrance = pinFilter("Entrance", "Entrance");
  await filterAction(en.filters.hideAll);
  await expect.element(showing(0, 9)).toBeVisible();
  await filterAction(en.filters.showAll);
  await expect.element(showing(9, 9)).toBeVisible();
  await filterAction(en.filters.hideCounts);
  await expect.element(entrance).not.toHaveAttribute("aria-description");
  await filterAction(en.filters.showCounts);
  await expect.element(entrance).toHaveAccessibleDescription("0 of 2 found");
  await filterAction(en.filters.hideCounts);
  await filterAction(en.filters.reset);
  await expect.element(entrance).toHaveAccessibleDescription("0 of 2 found");
});

test("an agent opens a quest from the journal and goes back to all quests", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  await act({ ref: "The Fixture Errand", action: "press" });
  await expect.poll(() => param("quest")).toBe(Q1);
  const back = questPanel().getByRole("button", { name: en.quests.back });
  await expect.element(back).toBeVisible();

  await expectObjectivePush(
    () => act({ ref: "Read the notice at the crossing.", action: "press" }),
    "60",
    "-60",
  );
  await act({ ref: en.quests.reveal, action: "press" });
  for (const [name, x, y] of [
    ["Search the old orchard.", "120", "-80"],
    ["Find the strongbox in the vault.", "170", "-170"],
    ["Talk to the courier.", "110", "-100"],
    ["Open the sealed door.", "180", "-160"],
  ] as const) {
    await expect.element(questPanel().getByRole("button", { name })).toBeVisible();
    await expectObjectivePush(() => act({ ref: name, action: "press" }), x, y);
  }

  await act({ ref: en.quests.back, action: "press" });
  await expect.poll(() => param("quest")).toBeNull();
  await expect.element(back).not.toBeInTheDocument();
  await expect
    .element(questPanel().getByRole("button", { name: "The Fixture Errand" }))
    .toBeVisible();
});

test("an agent expands a journal group and focuses a contract objective", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  const label = en.quests.journalType.contract;
  const group = page.getByRole("button", { name: label });
  await act({ ref: en.quests.journalGroups, action: "close", args: [label] });
  await expect.element(group).toHaveAttribute("aria-expanded", "false");
  await act({ ref: en.quests.journalGroups, action: "open", args: [label] });
  await expect.element(group).toHaveAttribute("aria-expanded", "true");
  await act({ ref: "The Fixture Contract", action: "press" });
  await expect.poll(() => param("quest")).toBe(Q2);
  await expectObjectivePush(() => act({ ref: "Track the beast.", action: "press" }), "130", "-140");
});

test("an agent turns Group nearby pins off and on", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  const groupPins = page.getByRole("checkbox", { name: en.filters.groupPins });
  await expect.element(groupPins).toBeChecked();
  await act({ ref: en.filters.groupPins, action: "setChecked", args: [false] });
  await expect.element(groupPins).not.toBeChecked();
  expect(localStorage.getItem("atlas.groupPins")).toBe("false");
  await act({ ref: en.filters.groupPins, action: "setChecked", args: [true] });
  await expect.element(groupPins).toBeChecked();
  expect(localStorage.getItem("atlas.groupPins")).toBe("true");
});

const FEATURES = "/data/regions/fixture-land/features.0000000000000000.json";
const TWIN = "fixture-land/Entrance/door_two";

test("an agent chooses a place from the card of pins at one spot, and no two names clash", async () => {
  // Two doors at one spot: at the deepest zoom a click on the spot opens their card. Signposts
  // never stack (docs/ui.md section 7.2).
  serve({
    ...FILES,
    [FEATURES]: {
      region: "fixture-land",
      features: [
        ...PLACES,
        featureJson("door_one", "Entrance", 0, 60),
        featureJson("door_two", "Entrance", 0, 60),
      ],
    },
  });
  await openApp("/fixture-land?x=0&y=60&res=0.5");
  await expect.element(showing(11, 11)).toBeVisible();
  await quiet();
  const stack = page.getByRole("region", {
    name: fill(en.map.cluster.label_other, { formatted: 2 }),
  });
  await repeatUntil(
    () => map().click(),
    () => stack.elements().length > 0,
  );
  const doors = [1, 2].map((number) => fill(en.map.cluster.numbered, { name: "Entrance", number }));
  const rows = doors.map((name) => fill(en.map.cluster.row, { name }));
  const marks = doors.map((name) => fill(en.progress.markCluster, { name }));
  expect(expectEveryoneNamed()).toEqual(expect.arrayContaining([...rows, ...marks]));
  expect(duplicates()).toEqual([]);
  for (const mark of marks) {
    await act({ ref: mark, action: "setChecked", args: [true] });
    await expect.element(stack.getByRole("checkbox", { name: mark })).toBeChecked();
  }
  await act({ ref: fill(en.map.cluster.row, { name: doors[1]! }), action: "press" });
  await expect.poll(() => param("sel")).toBe(TWIN);
  await expect.element(stack).not.toBeInTheDocument();
});

test("an agent filters and orders the journal, hides done quests and lists every region", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  await showTab("quests");
  expect(expectEveryoneNamed()).toEqual(
    expect.arrayContaining([
      en.quests.filter,
      en.quests.order,
      en.quests.scope,
      en.quests.hideDone,
    ]),
  );
  expect(duplicates()).toEqual([]);
  const errand = questPanel().getByRole("button", { name: "The Fixture Errand", exact: true });
  const contract = questPanel().getByRole("button", { name: "The Fixture Contract", exact: true });
  const stored = () => JSON.parse(localStorage.getItem("atlas.journalView") ?? "{}");

  await act({ ref: en.quests.filter, action: "setValue", args: ["contr"] });
  await expect.element(errand).not.toBeInTheDocument();
  await expect.element(contract).toBeVisible();
  await act({ ref: en.quests.filter, action: "setValue", args: [""] });
  await expect.element(errand).toBeVisible();

  await act({ ref: en.quests.order, action: "setValue", args: ["title"] });
  await expect.poll(() => stored().order).toBe("title");
  await act({ ref: en.quests.scope, action: "setValue", args: ["all"] });
  await expect.poll(() => stored().allRegions).toBe(true);
  await expect
    .element(errand)
    .toHaveAttribute("aria-description", expect.stringContaining("Fixture Land"));
  await act({ ref: en.quests.scope, action: "setValue", args: ["region"] });
  await expect.poll(() => stored().allRegions).toBe(false);

  await act({ ref: en.quests.hideDone, action: "setChecked", args: [true] });
  await expect.poll(() => stored().hideDone).toBe(true);
  await act({
    ref: fill(en.progress.markQuest, { name: "The Fixture Errand" }),
    action: "setChecked",
    args: [true],
  });
  await expect.element(errand).not.toBeInTheDocument();
  await expect.element(contract).toBeVisible();
  await act({ ref: en.quests.hideDone, action: "setChecked", args: [false] });
  await expect.element(errand).toBeVisible();
});

test("an agent opens the tracked quest's objectives in the journal from the tracker", async () => {
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&quest=${Q1}`);
  await expect.element(questPanel()).not.toBeInTheDocument();
  expect(expectEveryoneNamed()).toContain(en.quests.showAll);
  expect(duplicates()).toEqual([]);
  await act({ ref: en.quests.showAll, action: "press" });
  await expect
    .element(questPanel().getByRole("heading", { name: "The Fixture Errand" }))
    .toBeVisible();
});

// A directory of the origin's private file system holding the generated saves, as the picker's answer.
const saveFolder = async (names: ReadonlyArray<string>) => {
  const root = await navigator.storage.getDirectory();
  await root.removeEntry("agent-saves", { recursive: true }).catch(() => undefined);
  const folder = await root.getDirectoryHandle("agent-saves", { create: true });
  for (const { name, bytes } of fixtureSaves().filter((save) => names.includes(save.name))) {
    const writable = await (await folder.getFileHandle(name, { create: true })).createWritable();
    await writable.write(new Uint8Array(bytes));
    await writable.close();
  }
  return folder;
};

// "Choose save" is also in "Choose save (compact)"; its section tells an agent which.
const PICKER = `${en.save.section} > ${en.save.picker}`;

test("an agent links the save folder, chooses saves, imports one and reaches every save control", async () => {
  await resetSaves();
  const folder = await saveFolder(["fixture-68.sav", "fixture-64-no-playthrough.sav"]);
  vi.stubGlobal("showDirectoryPicker", () => Promise.resolve(folder));
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${CROSSING}`);
  await act({ ref: en.progress.settings, action: "press" });
  const settings = page.getByRole("dialog", { name: en.progress.title });
  await expect.element(settings.getByRole("button", { name: en.save.link })).toBeVisible();
  expect(expectEveryoneNamed()).toEqual(
    expect.arrayContaining([en.save.link, en.save.import, en.progress.reset]),
  );
  await act({ ref: en.save.link, action: "press" });
  await expect.element(settings.getByRole("button", { name: en.save.unlink })).toBeVisible();
  // Latest save (follow) reads the newest save that decodes.
  await expect.poll(() => Effect.runPromise(readSaveSource), { timeout: 10_000 }).toBeDefined();
  const picker = () => onPage().find((entry) => entry.label === en.save.picker);
  await expect.poll(() => picker()?.items?.length).toBe(4);
  // Latest names the save it resolves to.
  await expect
    .poll(() =>
      picker()?.items?.[0]?.label?.startsWith(`${en.save.latest} · ${en.save.kindOther} · `),
    )
    .toBe(true);
  const [, , ...saves] = picker()?.items ?? [];
  const unsupported = saves.find(({ label }) =>
    label.includes(fill(en.save.unsupported, { version: 64 })),
  );
  const readable = saves.find((save) => save !== unsupported);
  if (unsupported === undefined || readable === undefined) throw new Error("Missing a save option");
  const refused = await agent.act({
    steps: [{ ref: PICKER, action: "setValue", args: [unsupported.value] }],
  });
  expect(refused.ok).toBe(false);
  expect(refused.error?.message).toContain("disabled");
  await act({ ref: PICKER, action: "setValue", args: [readable.value] });
  await expect
    .poll(() => JSON.parse(localStorage.getItem("atlas.saveChoice") ?? "{}").mode)
    .toBe("pinned");
  await act({ ref: PICKER, action: "setValue", args: ["manual"] });
  await expect
    .poll(() => JSON.parse(localStorage.getItem("atlas.saveChoice") ?? "{}").mode)
    .toBe("manual");
  await act({ ref: PICKER, action: "setValue", args: ["latest"] });

  const choose = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => undefined);
  await act({ ref: en.save.import, action: "press" });
  expect(choose).toHaveBeenCalled();
  choose.mockRestore();
  const input = settings.element().querySelector<HTMLInputElement>('input[accept=".sav"]');
  if (input === null) throw new Error("Missing save file input");
  await userEvent.upload(
    input,
    new File([new Uint8Array(writeSave(FIXTURE_SAVE))], "QuickSave_imported.sav"),
  );
  await expect
    .poll(() => JSON.parse(localStorage.getItem("atlas.saveChoice") ?? "{}").imported)
    .toBe(true);

  await expect.element(settings.getByRole("button", { name: en.save.unlink })).toBeEnabled();
  await act({ ref: en.save.unlink, action: "press" });
  await expect.element(settings.getByRole("button", { name: en.save.link })).toBeVisible();
  await act({ ref: en.progress.title, action: "press", args: [en.progress.close] });
  await expect.element(settings).not.toBeInTheDocument();

  expect(expectEveryoneNamed()).toEqual(
    expect.arrayContaining([en.save.pickerCompact, en.save.onlyKnown]),
  );
  expect(duplicates()).toEqual([]);
  await act({ ref: en.save.pickerCompact, action: "setValue", args: ["latest"] });
  await expect
    .poll(() => JSON.parse(localStorage.getItem("atlas.saveChoice") ?? "{}").mode)
    .toBe("latest");
  const myMark = fill(en.save.myMarkFor, { name: "Fixture Crossing" });
  // The header's box shows the save's state under a name of its own; only My mark writes.
  const saved = fill(en.progress.savedFor, { name: "Fixture Crossing" });
  expect(expectEveryoneNamed()).toEqual(expect.arrayContaining([saved, myMark]));
  expect(
    bridgeNames().filter(
      (name) => name.startsWith("checkbox ") && name.endsWith("Fixture Crossing"),
    ),
  ).toMatchSnapshot("save-controlled place");
  expect(duplicates()).toEqual([]);
  const readOnly = await agent.act({ steps: [{ ref: saved, action: "setChecked", args: [true] }] });
  expect(readOnly.ok).toBe(false);
  await act({ ref: myMark, action: "setChecked", args: [true] });
  await expect
    .poll(() => JSON.parse(localStorage.getItem("atlas.progress") ?? "{}").entries)
    .toEqual({ [`feature:${CROSSING}`]: { manual: { source: "manual", state: "found" } } });
  await act({ ref: en.save.onlyKnown, action: "setChecked", args: [true] });
  await expect
    .poll(() => JSON.parse(localStorage.getItem("atlas.filters") ?? "{}").onlyKnown)
    .toBe(true);

  await act({ ref: en.progress.settings, action: "press" });
  await act({ ref: en.save.forget, action: "press" });
  // The person confirms forgetting, as clearing progress.
  const forget = await agent.act({ steps: [{ ref: en.save.forgetConfirmed, action: "press" }] });
  expect(forget.ok).toBe(false);
  await settings.getByRole("button", { name: en.save.forgetConfirmed }).click();
  await expect.poll(() => Effect.runPromise(readSaveSource)).toBeUndefined();
  // Forget unlinks the folder as well.
  await expect.element(settings.getByRole("button", { name: en.save.link })).toBeVisible();
});

test("an agent reconnects a save folder that needs permission again", async () => {
  await resetSaves();
  await Effect.runPromise(writeSaveSource(saveSource()));
  const stub = folderStub({ _tag: "NeedsPermission", name: "gamesaves" });
  await openApp("/fixture-land", stubbedRegistry(stub));
  await expect.element(page.getByRole("button", { name: en.save.reconnectOpen })).toBeVisible();
  // The chip's Reconnect opens the dialog, whose button asks for permission.
  await act({ ref: en.save.reconnectOpen, action: "press" });
  const settings = page.getByRole("dialog", { name: en.progress.title });
  await expect.element(settings).toBeVisible();
  await act({ ref: `${en.save.section} > ${en.save.reconnect}`, action: "press" });
  expect(stub.calls.reconnect).toBe(1);
  // The unmatched counts open from their disclosure.
  await act({ ref: fill(en.save.unmatched_other, { number: 6 }), action: "press" });
  await expect.element(settings.getByText(en.save.unmatchedContainers)).toBeVisible();
});

test("an agent follows the player, opens the Character panel's items and filters owned items", async () => {
  await clearSaves();
  serve(SAVE_FILES);
  await storeSave();
  await openRegion("/fixture-land?x=0&y=0&res=1");
  expect(expectEveryoneNamed()).toContain(en.save.followPlayer);
  expect(duplicates()).toEqual([]);
  await act({ ref: en.save.followPlayer, action: "setPressed", args: [true] });
  await expect.poll(() => [param("x"), param("y")]).toEqual([String(PLAYER.x), String(PLAYER.y)]);
  await act({ ref: en.save.followPlayer, action: "setPressed", args: [false] });
  await expect.poll(() => localStorage.getItem("atlas.followPlayer")).toBe("false");

  await act({ ref: en.progress.settings, action: "press" });
  await act({ ref: en.save.character, action: "setOpen", args: [true] });
  const sword = fill(en.catalog.itemIn, { name: "Fixture Sword", section: en.save.slotSteelSword });
  await expect.poll(() => onPage().map((entry) => entry.label)).toContain(sword);
  const misc = en.items.browse.categoryName.misc;
  const group = fill(en.save.groupLabel_other, {
    group: misc,
    where: en.save.inventory,
    formatted: 2,
  });
  await act({ ref: group, action: "setOpen", args: [true] });
  const coin = fill(en.catalog.itemIn, {
    name: "Fixture Coin",
    section: fill(en.save.groupIn, { group: misc, where: en.save.inventory }),
  });
  await expect.poll(() => onPage().map((entry) => entry.label)).toContain(coin);
  expect(duplicates()).toEqual([]);
  await act({ ref: sword, action: "press" });
  await expect.element(page.getByRole("dialog", { name: "Fixture Sword" })).toBeVisible();
  await act({ ref: "Fixture Sword", action: "setOpen", args: [false] });
  await expect.element(page.getByRole("dialog", { name: en.progress.title })).toBeVisible();
  await act({ ref: en.progress.title, action: "setOpen", args: [false] });

  await act({ ref: en.layout.choose, action: "setValue", args: ["items"] });
  expect(expectEveryoneNamed()).toContain(en.items.owned);
  await act({ ref: en.items.owned, action: "setChecked", args: [true] });
  await expect
    .element(page.getByText(fill(en.items.browse.count_other, { formatted: 4 })))
    .toBeVisible();
  await clearSaves();
});

test.each([
  [390, 844],
  [844, 390],
])(
  "below 64 rem (%i × %i) the language switch is a button in the Filters tab, once, not in the attribution",
  async (width, height) => {
    await page.viewport(width, height);
    await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
    await showTab("filters");
    const english = fill(en.language.choose, { name: "English" });
    expect(onPage().filter((entry) => entry.label === english)).toHaveLength(1);
    expect(duplicates()).toEqual([]);
    const trigger = page.getByRole("button", { name: english });
    expect(legend().element().contains(trigger.element())).toBe(true);
    expect(trigger.element().closest("footer")).toBeNull();
  },
);

test("history restores the language of the URL after switching languages", async () => {
  onTestFinished(async () => {
    await i18n.changeLanguage("en");
    document.documentElement.lang = "en";
  });
  const { router } = await openApp("/");
  await expect.element(page.getByRole("link", { name: en.nav.about })).toBeVisible();
  await act({ ref: en.nav.about, action: "press" });
  await expect.poll(() => location.pathname).toBe("/about");
  await act(
    { ref: fill(en.language.choose, { name: "English" }), action: "press" },
    { ref: "Русский", action: "press" },
  );
  await expect.poll(() => location.pathname).toBe("/ru/about");
  router.history.back();
  await expect.poll(() => location.pathname).toBe("/");
  await expect.poll(() => document.documentElement.lang).toBe("en");
  router.history.forward();
  await expect.poll(() => location.pathname).toBe("/ru/about");
  await expect.poll(() => document.documentElement.lang).toBe("ru");
});

test("an agent opens the language menu and picks each language by its own name", async () => {
  onTestFinished(async () => {
    await i18n.changeLanguage("en");
    document.documentElement.lang = "en";
  });
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  const english = fill(en.language.choose, { name: "English" });
  expect(expectEveryoneNamed()).toContain(english);
  await act({ ref: english, action: "press" });
  await expect
    .poll(() => onPage().find((entry) => entry.label === english)?.buttons)
    .toEqual(["English", "Русский"]);
  await act({ ref: "Русский", action: "press" });
  await expect.poll(() => document.documentElement.lang).toBe("ru");
  const russian = fill(ru.language.choose, { name: "Русский" });
  await expect.poll(() => onPage().map((entry) => entry.label)).toContain(russian);
  await act({ ref: russian, action: "press" }, { ref: "English", action: "press" });
  await expect.poll(() => document.documentElement.lang).toBe("en");
  expect(JSON.parse(localStorage.getItem("atlas.locale") ?? "null")).toBe("en");
});

test("an agent copies a link to a place, a quest and the view, each control named once", async () => {
  const written: Array<string> = [];
  const write = vi.spyOn(navigator.clipboard, "writeText").mockImplementation((text) => {
    written.push(text);
    return Promise.resolve();
  });
  const copied = () => new URL(written.at(-1) ?? "").searchParams;
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${CROSSING}&quest=${Q1}`);
  await act({ ref: en.quests.showAll, action: "press" });
  await expect.element(page.getByRole("button", { name: en.share.quest })).toBeVisible();
  const names = expectEveryoneNamed();
  for (const name of [en.share.place, en.share.quest, en.share.view]) expect(names).toContain(name);
  expect(duplicates()).toEqual([]);
  await act({ ref: en.share.place, action: "press" });
  await expect.poll(() => written.length).toBe(1);
  expect(copied().get("sel")).toBe(CROSSING);
  await act({ ref: en.share.quest, action: "press" });
  await expect.poll(() => written.length).toBe(2);
  expect(copied().get("quest")).toBe(Q1);
  await act({ ref: en.share.view, action: "press" });
  await expect.poll(() => written.length).toBe(3);
  expect(copied().get("sel")).toBeNull();
  expect(copied().get("res")).toBe("0.5");

  // The clipboard refuses: the agent finds the link's field and its Hide link by name.
  write.mockRejectedValue(new DOMException("No", "NotAllowedError"));
  await act({ ref: en.share.place, action: "press" });
  await expect.element(page.getByRole("textbox", { name: en.share.manual })).toBeVisible();
  expect(expectEveryoneNamed()).toEqual(expect.arrayContaining([en.share.manual, en.share.hide]));
  expect(duplicates()).toEqual([]);
  await act({ ref: en.share.hide, action: "press" });
  await expect
    .element(page.getByRole("textbox", { name: en.share.manual }))
    .not.toBeInTheDocument();
});

test("an agent copies a link to an item's sources", async () => {
  serve(CATALOG_FILES);
  const written: Array<string> = [];
  vi.spyOn(navigator.clipboard, "writeText").mockImplementation((text) => {
    written.push(text);
    return Promise.resolve();
  });
  await openApp("/fixture-land?item=9000702");
  await expect.element(page.getByRole("button", { name: en.share.item })).toBeVisible();
  expect(expectEveryoneNamed()).toContain(en.share.item);
  expect(duplicates()).toEqual([]);
  await act({ ref: en.share.item, action: "press" });
  await expect.poll(() => written.length).toBe(1);
  expect(new URL(written[0] ?? "").searchParams.get("item")).toBe("9000702");
});

test("an agent copies a link to the set of items shown on the map", async () => {
  serve(CATALOG_FILES);
  const written: Array<string> = [];
  vi.spyOn(navigator.clipboard, "writeText").mockImplementation((text) => {
    written.push(text);
    return Promise.resolve();
  });
  const items = [9000702, 9000703];
  await openApp(
    `/fixture-land?x=30&y=30&res=0.25&items=${encodeURIComponent(JSON.stringify(items))}`,
  );
  await expect.element(page.getByRole("button", { name: en.share.items })).toBeVisible();
  const heading = fill(en.items.set.heading_other, { formatted: String(items.length) });
  const close = fill(en.items.closeLabel, { heading });
  expect(expectEveryoneNamed()).toEqual(expect.arrayContaining([en.share.items, close]));
  expect(duplicates()).toEqual([]);
  await act({ ref: en.share.items, action: "press" });
  await expect.poll(() => written.length).toBe(1);
  expect(new URL(written[0] ?? "").searchParams.get("items")).toBe(JSON.stringify(items));
  await act({ ref: close, action: "press" });
  await expect.poll(() => param("items")).toBeNull();
});

test("an agent copies a link to a quest start from its card", async () => {
  const written: Array<string> = [];
  vi.spyOn(navigator.clipboard, "writeText").mockImplementation((text) => {
    written.push(text);
    return Promise.resolve();
  });
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&start=${Q1}`);
  await expect.element(page.getByRole("region", { name: en.quests.startCard })).toBeVisible();
  expect(expectEveryoneNamed()).toContain(en.share.place);
  expect(duplicates()).toEqual([]);
  await act({ ref: en.share.place, action: "press" });
  await expect.poll(() => written.length).toBe(1);
  expect(new URL(written[0] ?? "").searchParams.get("start")).toBe(Q1);
  await act({ ref: en.feature.close, action: "press" });
  await expect.poll(() => param("start")).toBeNull();
});

test("an agent turns monster pins and a family on and off, and no two names clash", async () => {
  await openRegion("/fixture-land?x=40&y=40&res=0.5");
  await showTab("quests");
  const family = fill(en.monster.familyFilter, { name: "Beasts", id: "fixturebeasts" });
  const other = fill(en.monster.familyFilter, { name: "Necrophages", id: "fixturenecrophages" });
  const row = page.getByRole("button", { name: en.monster.layer, exact: true });
  await expect.element(row).not.toBeInTheDocument();
  expect(expectEveryoneNamed()).not.toContain(family);
  await act({ ref: en.monster.layer, action: "setPressed", args: [true] });
  await expect.element(page.getByRole("button", { name: family })).toHaveAttribute(...SHOWN);
  const labels = expectEveryoneNamed();
  expect(labels).toContain(family);
  expect(labels).toContain(other);
  expect(duplicates()).toEqual([]);
  await act({ ref: other, action: "setPressed", args: [false] });
  await expect.element(page.getByRole("button", { name: other })).toHaveAttribute(...HIDDEN);
  await act({ ref: other, action: "setPressed", args: [true] });
  await act({ ref: family, action: "setPressed", args: [false] });
  await expect.element(page.getByRole("button", { name: family })).toHaveAttribute(...HIDDEN);
  await filterAction(en.filters.showAll);
  await expect.element(row).toHaveAttribute(...SHOWN);
  await expect.element(page.getByRole("button", { name: family })).toHaveAttribute(...HIDDEN);
  await filterAction(en.filters.hideAll);
  await expect.element(row).toHaveAttribute(...HIDDEN);
  await expect.element(page.getByRole("button", { name: family })).not.toBeInTheDocument();
  await filterAction(en.filters.showAll);
  await expect.element(row).toHaveAttribute(...HIDDEN);
  await act({ ref: en.monster.layer, action: "setPressed", args: [true] });
  await expect.element(page.getByRole("button", { name: family })).toHaveAttribute(...HIDDEN);
  await filterAction(en.filters.reset);
  await expect.element(row).toHaveAttribute(...HIDDEN);
  await act({ ref: en.monster.layer, action: "setPressed", args: [true] });
  await expect.element(page.getByRole("button", { name: family })).toHaveAttribute(...SHOWN);
});

test("an agent opens a spawn's bestiary text and shows its spoilers", async () => {
  // With the loot file, so the card lists the spawn's drops and carried trophy.
  serve(FULL_ENTRY_FILES);
  await openRegion(`/fixture-land?x=120&y=-40&res=0.5&sel=${WOLVES}`);
  await showTab("quests");
  const entry = fill(en.monster.entryOf, { name: "Fixture Wolf" });
  await expect.element(page.getByRole("button", { name: entry })).toBeVisible();
  expect(expectEveryoneNamed()).toContain(entry);
  // The spawn's carried trophy is an item line of its own, named by its group.
  const trophy = fill(en.catalog.itemIn, {
    name: "Wolf Trophy",
    section: fill(en.monster.dropGroup, { group: en.monster.full.carries, name: "Fixture Wolf" }),
  });
  expect(expectEveryoneNamed()).toContain(trophy);
  await act({ ref: trophy, action: "setOpen", args: [true] });
  const tip = page.getByRole("dialog", { name: "Wolf Trophy", exact: true });
  await expect.element(tip).toBeVisible();
  await act({ ref: "Wolf Trophy", action: "setOpen", args: [false] });
  await expect.element(tip).not.toBeInTheDocument();
  await act({ ref: entry, action: "press" });
  await expect.element(card().getByText("Wolves hunt in packs.")).toBeVisible();
  const spoilers = fill(en.monster.spoilersOf, { name: "Fixture Wolf" });
  expect(expectEveryoneNamed()).toContain(spoilers);
  expect(duplicates()).toEqual([]);
  await act({ ref: spoilers, action: "press" });
  await expect.element(card().getByText("They fear fire.")).toBeVisible();
  expect(duplicates()).toEqual([]);
  const enlarge = fill(en.monster.pictureEnlarge, { name: "Fixture Wolf" });
  expect(expectEveryoneNamed()).toContain(enlarge);
  await act({ ref: enlarge, action: "press" });
  const picture = page.getByRole("dialog", { name: "Fixture Wolf" });
  await expect.element(picture).toBeVisible();
  const closePicture = fill(en.monster.pictureCloseOf, { name: "Fixture Wolf" });
  expect(expectEveryoneNamed()).toEqual(expect.arrayContaining([closePicture, "Fixture Wolf"]));
  expect(duplicates()).toEqual([]);
  await act({ ref: closePicture, action: "press" });
  await expect.element(picture).not.toBeInTheDocument();
  await act({ ref: enlarge, action: "press" });
  await expect.element(picture).toBeVisible();
  // The footer's Close is the dialog's own press, as in the other dialogs.
  await act({ ref: "Fixture Wolf", action: "press", args: [en.monster.pictureClose] });
  await expect.element(picture).not.toBeInTheDocument();
});

test("an agent filters the Bestiary, opens the monster view and follows its controls", async () => {
  serve(BESTIARY_BROWSER_FILES);
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  const registry = AtomRegistry.make({
    initialValues: [[knownBestiaryAtom, new Set([bestiary.entries[0]!.id])]],
  });
  onTestFinished(registry.mount(knownBestiaryAtom));
  await openApp("/fixture-land?x=120&y=-40&res=0.5", registry);
  await expect.element(page.getByRole("tab", { name: en.monster.browse.tab })).toBeVisible();
  await act({ ref: en.layout.choose, action: "setValue", args: ["bestiary"] });
  const browse = en.monster.browse;
  const name = "Fixture Wolf";
  const choose = fill(browse.choose, { name });
  await expect.element(page.getByRole("button", { name: choose, exact: true })).toBeVisible();
  expect(expectEveryoneNamed()).toEqual(
    expect.arrayContaining([
      browse.nameFilter,
      browse.family,
      browse.weakness,
      browse.region,
      browse.levelFrom,
      browse.levelTo,
      browse.known,
      choose,
    ]),
  );
  expect(duplicates()).toEqual([]);
  for (const [ref, value] of [
    [browse.nameFilter, "wolf"],
    [browse.family, "fixturebeasts"],
    [browse.weakness, "sign:Igni"],
    [browse.region, "other-land"],
    [browse.levelFrom, 5],
    [browse.levelTo, 6],
  ] as const)
    await act({ ref, action: "setValue", args: [value] });
  await act({ ref: browse.known, action: "setChecked", args: [true] });
  await expect.element(page.getByText("1 monster", { exact: true })).toBeVisible();
  await act({ ref: choose, action: "press" });
  const { view } = en.monster;
  const heading = fill(view.heading, { name });
  const panel = page.getByRole("region", { name: heading });
  await expect.element(panel.getByRole("heading", { name: heading })).toBeVisible();
  await expect.element(panel.getByRole("button", { name: view.fit })).toBeVisible();
  const other = fill(view.region, { name: "Other Land", spawns: "1 spawn site" });
  const entry = fill(en.monster.entryOf, { name: fill(view.detailsOf, { name }) });
  const spoilers = fill(en.monster.spoilersOf, { name: fill(view.detailsOf, { name }) });
  const close = fill(view.close, { heading });
  expect(expectEveryoneNamed()).toEqual(
    expect.arrayContaining([view.fit, view.copy, other, entry, close]),
  );
  expect(duplicates()).toEqual([]);
  await act({ ref: entry, action: "press" });
  await expect
    .element(panel.getByRole("button", { name: entry }))
    .toHaveAttribute("aria-expanded", "false");
  await act({ ref: entry, action: "press" });
  await expect.element(panel.getByRole("button", { name: spoilers })).toBeVisible();
  await act({ ref: spoilers, action: "press" });
  await expect.element(panel.getByText("They fear fire.")).toBeVisible();
  await act({ ref: view.fit, action: "press" }, { ref: view.copy, action: "press" });
  await expect
    .poll(() => new URL(write.mock.lastCall?.[0] ?? location.origin).searchParams.get("monster"))
    .toBe(WOLF);
  await act({ ref: other, action: "press" });
  await expect.poll(() => location.pathname).toBe("/other-land");
  await act({ ref: close, action: "press" });
  await expect.poll(() => param("monster")).toBeNull();
});

test("an agent can distinguish two oils with the same name", async () => {
  const journal = FULL_ENTRY_FILES[`/${BESTIARY}`];
  const loot = FULL_ENTRY_FILES[LOOT_REQUEST];
  serve({
    ...FULL_ENTRY_FILES,
    [`/${BESTIARY}`]: {
      ...journal,
      entries: journal.entries.map((entry) =>
        entry.id === WOLF ? { ...entry, oils: ["fixture_oil", "second_oil"] } : entry,
      ),
    },
    [LOOT_REQUEST]: {
      ...loot,
      items: [
        ...loot.items,
        { id: "second_oil", nameStringId: "9001150", quality: 2, category: "oil", quest: false },
      ],
    },
  });
  await openApp("/fixture-land?entity=bestiary/fixture-wolf");
  const labels = [1, 2].map((number) =>
    fill(en.monster.full.oilOf, { oil: `Beast Oil (${number})`, name: "Fixture Wolf" }),
  );
  for (const name of labels) await expect.element(page.getByRole("button", { name })).toBeVisible();
  expect(expectEveryoneNamed()).toEqual(expect.arrayContaining(labels));
  expect(duplicates()).toEqual([]);
  await act({ ref: labels[1]!, action: "press" });
  await expect.poll(() => param("item")).toBe("9001150");
});

test("an agent previews and reads a full entry, then follows the map and oil links", async () => {
  serve(FULL_ENTRY_FILES);
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  await openApp("/fixture-land");
  const { full, browse } = en.monster;
  const name = "Fixture Wolf";
  const preview = fill(full.preview, { name });
  const open = fill(full.openOf, { name });
  const fromPreview = fill(full.openPreview, { name });
  const mapPreview = fill(full.mapPreview, { name });
  const show = fill(full.mapOf, { name });
  const close = fill(full.close, { name });
  const owner = fill(en.monster.entryOf, { name });
  const spoilers = fill(en.monster.spoilersOf, { name: owner });
  const enlarge = fill(en.monster.pictureEnlarge, { name: owner });
  const oil = fill(full.oilOf, { oil: "Beast Oil", name });
  const quest = fill(en.catalog.questLinkOf, { label: "Contract: The Fixture Pack", owner });
  const visible = async (label: string) =>
    expect.element(page.getByRole("button", { name: label, exact: true })).toBeVisible();
  await expect.element(page.getByRole("tab", { name: browse.tab })).toBeVisible();
  await act({ ref: en.layout.choose, action: "setValue", args: ["bestiary"] });
  await visible(preview);
  expect(expectEveryoneNamed()).toContain(preview);
  expect(expectEveryoneNamed()).not.toContain(open);
  expect(duplicates()).toEqual([]);
  await act({ ref: preview, action: "setOpen", args: [true] });
  await visible(fromPreview);
  expect(expectEveryoneNamed()).toEqual(expect.arrayContaining([fromPreview, mapPreview]));
  expect(duplicates()).toEqual([]);
  // The entry's address waits for the published slugs, or for the names they fall back to.
  await expect.element(page.getByRole("button", { name: fromPreview, exact: true })).toBeEnabled();
  await act({ ref: fromPreview, action: "press" });
  await visible(spoilers);
  await visible(oil);

  expect(expectEveryoneNamed()).toEqual(
    expect.arrayContaining([full.copy, close, show, spoilers, enlarge, oil, quest]),
  );
  expect(duplicates()).toEqual([]);
  for (const [title, section] of [
    ["Beast Oil", fill(en.monster.weaknessesOf, { name: owner })],
    ["Wolf Trophy", fill(en.monster.dropGroup, { group: full.carries, name: owner })],
    ["Fixture Sword", fill(en.monster.dropGroup, { group: en.monster.mayDrop, name: owner })],
  ] as const) {
    const ref = fill(en.catalog.itemIn, { name: title, section });
    expect(expectEveryoneNamed()).toContain(ref);
    await act({ ref, action: "setOpen", args: [true] });
    const tip = page.getByRole("dialog", { name: title, exact: true });
    await expect.element(tip).toBeVisible();
    await act({ ref: title, action: "setOpen", args: [false] });
    await expect.element(tip).not.toBeInTheDocument();
  }
  await act({ ref: spoilers, action: "press" });
  await expect.element(page.getByText("They fear fire.")).toBeVisible();
  await act({ ref: enlarge, action: "press" });
  const done = fill(en.monster.pictureCloseOf, { name: owner });
  await visible(done);
  expect(duplicates()).toEqual([]);
  await act({ ref: done, action: "press" });
  await act({ ref: full.copy, action: "press" });
  await expect
    .poll(() => new URL(write.mock.lastCall?.[0] ?? location.origin).pathname)
    .toBe("/bestiary/fixture-wolf");
  await act({ ref: close, action: "press" });
  await expect.poll(() => param("entity")).toBeNull();
  await act({ ref: preview, action: "setOpen", args: [true] });
  await visible(fromPreview);
  await act({ ref: fromPreview, action: "press" });
  await visible(show);
  await act({ ref: show, action: "press" });
  await expect.poll(() => param("monster")).toBe(WOLF);
  await visible(open);
  await act({ ref: open, action: "press" });
  await visible(quest);
  expect(duplicates()).toEqual([]);
  await act({ ref: quest, action: "press" });
  await expect.poll(() => param("quest")).toBe(Q1);
  expect(param("entity")).toBeNull();
  await act({ ref: en.layout.choose, action: "setValue", args: ["bestiary"] });
  await visible(preview);
  await act({ ref: preview, action: "setOpen", args: [true] });
  await visible(mapPreview);
  await act({ ref: mapPreview, action: "press" });
  await expect.poll(() => param("monster")).toBe(WOLF);
  await visible(open);
  await expect.element(page.getByRole("button", { name: open, exact: true })).toBeEnabled();
  await act({ ref: open, action: "press" });
  await visible(oil);
  await act({ ref: oil, action: "press" });
  await expect.poll(() => param("item")).toBe("9001150");
  await expect.element(page.getByRole("heading", { name: "Where to get Beast Oil" })).toBeVisible();
  expect(param("entity")).toBeNull();
});

test("an agent opens a spawn's shared view and chooses one monster search result", async () => {
  serve(BESTIARY_BROWSER_FILES);
  await openRegion(`/fixture-land?x=120&y=-40&res=0.5&sel=${WOLVES}`);
  const name = "Fixture Wolf";
  const showAll = fill(en.monster.showAll, { name });
  await act({ ref: showAll, action: "press" });
  const heading = fill(en.monster.view.heading, { name });
  const close = fill(en.monster.view.close, { heading });
  await expect.element(page.getByRole("region", { name: heading })).toBeVisible();
  expect(duplicates()).toEqual([]);
  await act({ ref: close, action: "press" });
  await act({ ref: en.search.label, action: "setValue", args: ["wolf"] });
  await expect
    .element(page.getByRole("option", { name: "Fixture Wolf, 2 spawn sites" }))
    .toBeVisible();
  await act({ ref: en.search.label, action: "setValue", args: ["monster:0"] });
  await expect.poll(() => param("monster")).toBe(WOLF);
  expect(param("sel")).toBeNull();
});

test("an agent can open same-named nest spawns, monster entries, items and contracts", async () => {
  const wolf = {
    ...bestiaryJson.entries[0]!,
    weaknesses: [{ _tag: "Item", item: "fixture_root" }],
  };
  const variant = { ...wolf, id: bestiaryJson.entries[1]!.id, tag: "FixtureWolfVariant" };
  const [first, second] = monstersJson.spawns;
  const loot = CATALOG_FILES[LOOT_REQUEST] as { tables: ReadonlyArray<unknown> };
  const quantity = { min: 1, max: 1 };
  serve({
    ...CATALOG_FILES,
    [FEATURES]: {
      region: "fixture-land",
      features: [...PLACES, featureJson("fixture_nest", "MonsterNest", -40, 120)],
    },
    [`/${BESTIARY}`]: { ...bestiaryJson, entries: [wolf, variant] },
    [`/data/regions/fixture-land/${MONSTERS}`]: {
      ...monstersJson,
      spawns: [{ ...first, nest: NEST, entries: [...first!.entries, ...second!.entries] }, second],
    },
    [LOOT_REQUEST]: {
      ...loot,
      tables: [
        ...loot.tables,
        {
          id: wolf.drops![0],
          entries: [{ item: "fixture_sword", quantity, odds: { _tag: "Guaranteed" } }],
          rolls: quantity,
          source: 0,
        },
      ],
    },
  });
  await openRegion(`/fixture-land?x=-40&y=120&res=0.5&sel=${NEST}`);
  const name = (number: number) => fill(en.monster.numbered, { name: "Fixture Wolf", number });
  const nest = (number: number) => fill(en.monster.nestLink, { name: name(number) });
  await expect.element(card().getByRole("button", { name: nest(2), exact: true })).toBeVisible();
  expect(duplicates()).toEqual([]);
  await act({ ref: nest(1), action: "press" });
  await expect.poll(() => param("sel")).toBe(WOLVES);

  const entry = (number: number) => fill(en.monster.entryOf, { name: name(number) });
  const weakness = fill(en.catalog.itemIn, {
    name: "Fixture Root",
    section: fill(en.monster.weaknessesOf, { name: name(1) }),
  });
  const drop = fill(en.catalog.itemIn, {
    name: "Fixture Sword",
    section: fill(en.monster.dropGroup, { name: name(2), group: en.catalog.always }),
  });
  await expect.element(card().getByRole("button", { name: drop, exact: true })).toBeVisible();
  expect(duplicates()).toEqual([]);
  await act({ ref: entry(2), action: "press" });
  await expect
    .element(card().getByRole("button", { name: entry(1) }))
    .toHaveAttribute("aria-expanded", "false");
  await expect
    .element(card().getByRole("button", { name: entry(2) }))
    .toHaveAttribute("aria-expanded", "true");
  for (const [ref, title] of [
    [weakness, "Fixture Root"],
    [drop, "Fixture Sword"],
  ] as const) {
    await act({ ref, action: "press" });
    const tip = page.getByRole("dialog", { name: title });
    await expect.element(tip).toBeVisible();
    const opened = onPage().find((component) => component.label === title);
    expect(opened).toBeDefined();
    await act({ ref: opened!.ref, action: "setOpen", args: [false] });
    await expect.element(tip).not.toBeInTheDocument();
  }
  const contract = fill(en.catalog.questLinkOf, {
    label: "Contract: The Fixture Pack",
    owner: name(2),
  });
  await act({ ref: contract, action: "press" });
  await expect.poll(() => param("quest")).toBe(wolf.quests[0]);
});

test("an agent can choose the second of two identically named monsters that drop an item", async () => {
  const loot = CATALOG_FILES[LOOT_REQUEST] as { tables: ReadonlyArray<unknown> };
  const entries = bestiaryWithDropsJson.entries.map((entry) => ({
    ...entry,
    nameStringId: "9001102",
  }));
  serve({
    ...CATALOG_FILES,
    [`/${BESTIARY}`]: { ...bestiaryWithDropsJson, entries },
    [LOOT_REQUEST]: { ...loot, tables: [...loot.tables, ...dropTables] },
  });
  await openApp("/fixture-land?item=9000702");
  await expect.element(page.getByText(en.items.droppedByMonsters)).toBeVisible();
  expect(duplicates()).toEqual([]);
  const name = fill(en.monster.numbered, { name: "Fixture Wolf", number: 2 });
  await act({ ref: fill(en.items.monsterShow, { name }), action: "press" });
  await expect.poll(() => param("monster")).toBe(entries[1]!.id);
});

test("an agent opens a monster that drops an item from the item's view, each name once", async () => {
  const loot = CATALOG_FILES[LOOT_REQUEST] as { tables: ReadonlyArray<unknown> };
  serve({
    ...CATALOG_FILES,
    [`/${BESTIARY}`]: bestiaryWithDropsJson,
    [LOOT_REQUEST]: { ...loot, tables: [...loot.tables, ...dropTables] },
  });
  await openApp("/fixture-land?item=9000702");
  const wolf = fill(en.items.monsterShow, { name: "Fixture Wolf" });
  const drowner = fill(en.items.monsterShow, { name: "FixtureDrowner" });
  await expect.element(page.getByRole("button", { name: wolf })).toBeVisible();
  const labels = expectEveryoneNamed();
  expect(labels).toContain(wolf);
  expect(labels).toContain(drowner);
  expect(duplicates()).toEqual([]);
  await act({ ref: wolf, action: "press" });
  await expect.poll(() => param("monster")).toBe(WOLF);
  await expect
    .element(
      page.getByRole("heading", { name: fill(en.monster.view.heading, { name: "Fixture Wolf" }) }),
    )
    .toBeVisible();
  expect(duplicates()).toEqual([]);
});

const seoPage = (path: string, kind: "region" | "index", heading: string) => ({
  path,
  head: { title: heading, description: heading, lang: "en", alternates: [], jsonLd: [] },
  body: {
    kind,
    heading,
    intro: [`${heading} intro.`],
    facts: [],
    sections: [
      { heading: "Monsters", links: [{ href: "/bestiary/fixture-wolf", text: "Fixture Wolf" }] },
    ],
    breadcrumbs: [
      { href: "/", text: "The Witcher 3 Atlas" },
      { href: path, text: heading },
    ],
  },
});

test("an agent opens a region's guide tab and reads its links, each name once", async () => {
  serve({
    ...FULL_ENTRY_FILES,
    "/pages/fixture-land.json": seoPage("/fixture-land", "region", "Fixture Land map"),
  });
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(page.getByRole("tab", { name: en.seo.guide.tab })).toBeVisible();
  await act({ ref: en.layout.choose, action: "setValue", args: ["guide"] });
  const link = fill(en.seo.followSection, {
    text: "Fixture Wolf",
    section: "Monsters",
    scope: "Fixture Land map",
  });
  await expect.element(page.getByRole("link", { name: link })).toBeVisible();
  expect(expectEveryoneNamed()).toContain(link);
  expect(duplicates()).toEqual([]);
  await act({ ref: link, action: "press" });
  const close = fill(en.monster.full.close, { name: "Fixture Wolf" });
  await expect.element(page.getByRole("button", { name: close })).toBeVisible();
  expect(duplicates()).toEqual([]);
  await act({ ref: close, action: "press" });
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await expect.element(page.getByRole("link", { name: link })).toHaveFocus();
  await showTab("filters");
  await expect.element(legend()).toBeVisible();
});

test("an agent reads the bestiary index and goes home from it", async () => {
  serve({
    ...FILES,
    "/pages/bestiary.json": seoPage("/bestiary", "index", "Bestiary"),
    "/pages/index.json": {
      path: "/",
      head: { title: "Fixture Home", description: "Home", lang: "en", alternates: [], jsonLd: [] },
    },
    "/pages/about.json": {
      path: "/about",
      head: {
        title: "Fixture About",
        description: "About",
        lang: "en",
        alternates: [],
        jsonLd: [],
      },
    },
  });
  await openApp("/bestiary");
  await expect.element(page.getByRole("heading", { level: 1, name: "Bestiary" })).toBeVisible();
  const home = fill(en.seo.follow, { text: "The Witcher 3 Atlas", scope: "Bestiary" });
  const wolf = fill(en.seo.followSection, {
    text: "Fixture Wolf",
    section: "Monsters",
    scope: "Bestiary",
  });
  expect(expectEveryoneNamed()).toEqual(expect.arrayContaining([en.nav.home, home, wolf]));
  expect(duplicates()).toEqual([]);
  await act({ ref: en.nav.home, action: "press" });
  await expect.poll(() => location.pathname).toBe("/");
  const canonical = () => document.querySelector('link[rel="canonical"]')?.getAttribute("href");
  await expect.poll(canonical).toBe(location.origin + "/");
  expect(document.title).toBe("Fixture Home");
  await act({ ref: en.nav.about, action: "press" });
  await expect.poll(canonical).toBe(location.origin + "/about");
  expect(document.title).toBe("Fixture About");
});

test("an agent can distinguish two entries with the same name in one index section", async () => {
  const index = seoPage("/bestiary", "index", "Bestiary");
  index.body.sections[0]!.links.push({ href: "/bestiary/fixture-wolf-2", text: "Fixture Wolf" });
  serve({ ...FILES, "/pages/bestiary.json": index });
  await openApp("/bestiary");
  await expect.element(page.getByRole("heading", { level: 1, name: "Bestiary" })).toBeVisible();
  expect(expectEveryoneNamed().filter((name) => name.includes("Fixture Wolf"))).toHaveLength(2);
  expect(duplicates()).toEqual([]);
});

test("an agent reads an item's entry over the map and closes it, each name once", async () => {
  serve(CATALOG_FILES);
  await openApp("/fixture-land?entity=items/fixture-sword");
  const dialog = page.getByRole("dialog", {
    name: fill(en.items.dialog, { name: "Fixture Sword" }),
  });
  await expect.element(dialog).toBeVisible();
  await expect.poll(() => location.pathname).toBe("/items/fixture-sword");
  const close = fill(en.items.closeLabel, {
    heading: fill(en.items.heading, { name: "Fixture Sword" }),
  });
  await expect.element(page.getByRole("button", { name: close })).toBeVisible();
  expect(expectEveryoneNamed()).toEqual(
    expect.arrayContaining([close, en.share.item, en.items.fit]),
  );
  const copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  await act({ ref: en.share.item, action: "press" });
  await expect.poll(() => copy.mock.lastCall?.[0]).toBe(location.origin + "/items/fixture-sword");
  expect(duplicates()).toEqual([]);
  await act({ ref: close, action: "press" });
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.poll(() => location.pathname).toBe("/fixture-land");
});

test("an agent shows an item's sources on the map from its entry", async () => {
  serve(CATALOG_FILES);
  await openApp("/fixture-land?entity=items/fixture-sword");
  await expect.element(page.getByRole("button", { name: en.items.fit })).toBeVisible();
  await act({ ref: en.items.fit, action: "press" });
  await expect.poll(() => param("item")).toBe("9000702");
  await expect.poll(() => location.pathname).toBe("/fixture-land");
});

// Every view with a framed text button, as the bridge lists it: a restyle must not rename,
// add or drop a control.
const bridgeNames = () =>
  onPage()
    .map((entry) => `${entry.component} ${entry.label ?? ""}`)
    .toSorted();

test("the bridge's names on the quest start card stay the same", async () => {
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&start=${Q1}`);
  await expect.element(page.getByRole("region", { name: en.quests.startCard })).toBeVisible();
  expect(bridgeNames()).toMatchSnapshot();
});

test("the bridge's names on the place card, the Filters tab and the two dialogs stay the same", async () => {
  await resetSaves();
  vi.stubGlobal("showDirectoryPicker", () => Promise.reject(new Error("not picked")));
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  await openRegion(`/fixture-land?x=100&y=50&res=0.5&sel=${CROSSING}`);
  await expect.element(card()).toBeVisible();
  expect(bridgeNames()).toMatchSnapshot("place card");
  await act({ ref: en.progress.settings, action: "press" });
  const settings = page.getByRole("dialog", { name: en.progress.title });
  await expect.element(settings.getByRole("button", { name: en.save.link })).toBeVisible();
  expect(bridgeNames()).toMatchSnapshot("progress settings");
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await act({ ref: en.shortcuts.open, action: "press" });
  await expect.element(helpDialog()).toBeVisible();
  expect(bridgeNames()).toMatchSnapshot("shortcut list");
});

test("the bridge's names in an open quest stay the same", async () => {
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&quest=${Q1}`);
  await showTab("quests");
  await expect.element(questPanel().getByRole("button", { name: en.quests.back })).toBeVisible();
  expect(bridgeNames()).toMatchSnapshot();
});

test("the bridge distinguishes same-name items in the phone tab and the map panel", async () => {
  const strings = "/data/strings/en.cccccccccccccccc.json";
  serve({
    ...CATALOG_FILES,
    [strings]: {
      locale: "en",
      strings: {
        ...(CATALOG_FILES[strings] as { strings: object }).strings,
        "9000701": "Fixture Root",
      },
    },
  });
  await page.viewport(414, 896);
  await openRegion("/fixture-land");
  await act({ ref: en.layout.choose, action: "setValue", args: ["items"] });
  await act({ ref: en.items.browse.filter, action: "setValue", args: ["roo"] });
  await expect
    .poll(() => onPage().filter((entry) => entry.label?.includes("Fixture Root")))
    .toHaveLength(2);
  await act({ ref: en.items.browse.showOnMap, action: "press" });
  await expect.element(page.getByRole("heading", { name: en.items.set.shown })).toBeVisible();
  expect(duplicates()).toEqual([]);
  expect(bridgeNames().filter((name) => name.includes("Fixture Root"))).toMatchSnapshot();
  await act({
    ref: fill(en.items.set.chooseDistinct, {
      name: "Fixture Root",
      distinction: fill(en.items.browse.variant, { number: 2 }),
    }),
    action: "press",
  });
  await expect.poll(() => param("item")).toBe("9000701");
});

test("the bridge's names in an item's view stay the same", async () => {
  serve(CATALOG_FILES);
  await openApp("/fixture-land?item=9000702");
  await expect.element(page.getByRole("button", { name: en.items.fit })).toBeVisible();
  expect(bridgeNames()).toMatchSnapshot();
});

test("the bridge's names in an item's entry stay the same", async () => {
  serve(CATALOG_FILES);
  await openApp("/fixture-land?entity=items/fixture-sword");
  await expect.element(page.getByRole("button", { name: en.items.fit })).toBeVisible();
  expect(bridgeNames()).toMatchSnapshot();
});

test("the bridge's names in a bestiary preview stay the same", async () => {
  serve(FULL_ENTRY_FILES);
  await openApp("/fixture-land");
  await act({ ref: en.layout.choose, action: "setValue", args: ["bestiary"] });
  const name = "Fixture Wolf";
  await act({ ref: fill(en.monster.full.preview, { name }), action: "press" });
  const open = fill(en.monster.full.openPreview, { name });
  await expect.element(page.getByRole("button", { name: open })).toBeVisible();
  expect(bridgeNames()).toMatchSnapshot();
});

test("the bridge's names in a monster's view stay the same", async () => {
  serve(BESTIARY_BROWSER_FILES);
  await openApp(`/fixture-land?x=120&y=-40&res=0.5&monster=${WOLF}`);
  await expect.element(page.getByRole("button", { name: en.monster.view.fit })).toBeVisible();
  expect(bridgeNames()).toMatchSnapshot();
});
