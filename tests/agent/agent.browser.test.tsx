import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { merchantsAtom } from "../../src/data/atlas-data.ts";
import { agent } from "../../src/agent.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { fill, settled, requestedUrls, serve, urlOf } from "../browser.ts";
import {
  card,
  categoryFilterName,
  field,
  levelButton,
  HIDDEN,
  map,
  openApp,
  pinFilter,
  pinFilterName,
  restoreUrl,
  SHOWN,
  showing,
} from "../open-app.ts";
import { serveSearch } from "../search-box.tsx";
import { featureJson } from "../builders.ts";
import { Q1, index } from "../quests/data.ts";
import {
  CATALOG_FILES,
  CHEST,
  CROSSING,
  DOOR,
  FILES,
  FIXTURE_LAND,
  FULL_REQUEST,
  LOOT_REQUEST,
  openRegion,
  param,
  PLACES,
  prepare,
} from "./fixture.ts";
import {
  onPage,
  expectNames,
  filterAction,
  setHideCounts,
  setViewOption,
  act,
  press,
  showView,
  groupRows,
  helpDialog,
  singleKeys,
  questTab,
  questPanel,
  legend,
  showTab,
  CATEGORY_HEADERS,
  bridgeNames,
} from "./bridge.ts";

beforeEach(prepare);
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(414, 896);
});

test("every component an agent sees has a name, and the page's controls are listed", async () => {
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}`);
  await expect.element(legend()).toBeVisible();
  expectNames(
    en.search.label,
    en.layout.choose,
    en.shortcuts.open,
    en.feature.goInside,
    en.feature.close,
    en.settings.title,
  );
  // An unnamed entrance is titled by its pin type, which no guide has a page for.
  await expect.element(card().getByRole("link")).not.toBeInTheDocument();
  await showTab("quests");
  await expect.element(questPanel()).toBeVisible();
  expectNames();
});

test("an agent reads a hub's card and opens its region from the world view", async () => {
  await openApp("/");
  await expect
    .element(page.getByRole("navigation", { name: en.home.regions }).getByRole("link"))
    .toHaveTextContent("Fixture Land");
  expectNames("Fixture Land");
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
  await press("Fixture Land");
  await expect.poll(() => location.pathname).toBe("/fixture-land");
  await expect.element(showing(9, 9)).toBeVisible();
});

test("an agent goes back to the world view from a region page", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  expectNames(en.nav.worldMap);
  await press(en.nav.worldMap);
  await expect.poll(() => location.pathname).toBe("/");
});

test("an agent opens the region menu and finds each region named", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  const trigger = fill(en.region.switch, { name: "Fixture Land" });
  expectNames(trigger);
  await press(trigger);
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
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  const overview = page.getByRole("button", { name: en.overview.centre });
  await expect.element(overview).toBeVisible();
  await press(en.overview.centre);
  await expect.poll(() => param("x")).toBe("0");
  await settled();
  await press(en.overview.zoomOut);
  await expect.poll(() => param("res")).toBe("1");
  await press(en.overview.zoomIn);
  await expect.poll(() => param("res")).toBe("0.5");
  await act({ ref: en.overview.show, action: "setPressed", args: [false] });
  await expect.element(overview).not.toBeInTheDocument();
  await expect.poll(() => localStorage.getItem("atlas.overview")).toBe("false");
  await act({ ref: en.overview.show, action: "setPressed", args: [true] });
  await expect.element(overview).toBeVisible();
  await press(en.settings.title);
  expectNames(en.interior.onMap, en.filters.placeNames);
  await act({ ref: en.filters.placeNames, action: "setChecked", args: [false] });
  await expect.poll(() => localStorage.getItem("atlas.placeNames")).toBe("false");
});

test("an agent presses Skip to map, which puts the focus on the map", async () => {
  await openRegion("/fixture-land?x=100&y=50&res=0.5");
  await press(en.region.skipToMap);
  await expect.element(map()).toHaveFocus();
});

test("legend rows have no previous or next buttons, and a row still toggles through the bridge", async () => {
  localStorage.setItem("atlas.interiorsOnMap.2", "true");
  await openRegion("/fixture-land?x=100&y=50&res=0.5");
  const stepper = /^(previous|next) .*\b(pin|start)\b/i;
  expect(expectNames().filter((label) => stepper.test(label))).toEqual([]);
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

  await press(en.shortcuts.open);
  await expect.element(helpDialog()).toBeVisible();
  expectNames(en.shortcuts.heading, en.shortcuts.singleKeys);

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
  await showView();
  expectNames(feature, en.progress.hideFound);
  await act({ ref: feature, action: "setChecked", args: [true] });
  await expect.element(mark(feature)).toBeChecked();
  await expect
    .element(pinFilter("Signpost", "RoadSign"))
    .toHaveAttribute("aria-description", "1 of 1 found");
  await setViewOption(en.progress.hideFound, true);
  await expect.element(showing(8, 9)).toBeVisible();
  await setHideCounts(true);
  await expect.element(pinFilter("Signpost", "RoadSign")).not.toHaveAttribute("aria-description");
  await setViewOption(en.progress.hideFound, false);
  await showTab("quests");
  await act({ ref: quest, action: "setChecked", args: [true] });
  await expect.element(mark(quest)).toBeChecked();
  await press("The Fixture Errand");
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
// The rows of Completion by category, as their category name and "found / total", read from
// the card the agent opens on the completion row and closes again.
const categoryRows = async () => {
  await act({ ref: en.completion.details, action: "setOpen", args: [true] });
  const rows = [...document.querySelectorAll("dl div")].flatMap((row) => {
    const [name, count] = [row.querySelector("dt"), row.querySelector("dd")];
    return name === null || count === null ? [] : [[name.textContent, count.textContent]];
  });
  await act({ ref: en.completion.details, action: "setOpen", args: [false] });
  return rows;
};

test("an agent reads the region's completion and its categories, and a found mark raises both", async () => {
  await openRegion(`/fixture-land?x=100&y=50&res=0.5&sel=${CROSSING}`);
  await expect.element(regionMeter()).toBeVisible();
  const [found, total] = reading();
  expect(found).toBe(0);
  expectNames(en.completion.region, en.completion.details);
  await expect
    .poll(categoryRows)
    .toContainEqual([
      en.filters.group.travel,
      fill(en.progress.foundCount, { found: 0, total: 1 }),
    ]);
  // The categories add up to the region's figure.
  const categories = await categoryRows();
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
      en.filters.group.travel,
      fill(en.progress.foundCount, { found: 1, total: 1 }),
    ]);
  // Hide found and the filters leave the totals as they are, as they leave the badges.
  await setViewOption(en.progress.hideFound, true);
  await filterAction(en.filters.hideAll);
  expect(reading()).toEqual([1, total]);
  await filterAction(en.filters.showAll);
  await setViewOption(en.progress.hideFound, false);
  // Hide counts takes the figure away with the badges.
  await setHideCounts(true);
  await expect.element(regionMeter()).not.toBeInTheDocument();
  await setHideCounts(false);
  await expect.element(regionMeter()).toBeVisible();
});

test("on a phone the Filters tab starts with the region's completion, which a found mark raises", async () => {
  await page.viewport(390, 844);
  await openApp("/fixture-land?x=100&y=50&res=0.5");
  await expect.element(page.getByRole("button", { name: en.layout.handle })).toBeVisible();
  await showTab("filters");
  await expect.element(regionMeter()).toBeVisible();
  const [, total] = reading();
  expectNames();
  // Marked in another tab: the page hears the storage event as it hears its own marks.
  const value = JSON.stringify({
    version: 1,
    entries: { [`feature:${CROSSING}`]: { manual: { source: "manual", state: "found" } } },
  });
  localStorage.setItem("atlas.progress", value);
  dispatchEvent(new StorageEvent("storage", { key: "atlas.progress", newValue: value }));
  await expect.poll(reading).toEqual([1, total]);
  await expect.poll(async () => (await categoryRows()).length).toBeGreaterThan(1);
});

test("a counted file that fails takes the region's figure away rather than drop its groups", async () => {
  const merchantsUrl = "/data/regions/fixture-land/merchants.fedcba9876543210.json";
  const spy = serve(FILES, { [merchantsUrl]: 500 });
  const { registry } = await openApp("/fixture-land?x=100&y=50&res=0.5");
  await expect.element(page.getByRole("button", { name: en.filters.viewOptions })).toBeVisible();
  await expect.poll(() => requestedUrls(spy).includes(merchantsUrl)).toBe(true);
  await expect.poll(() => registry.get(merchantsAtom(FIXTURE_LAND))._tag).toBe("Failure");
  await settled();
  expect(regionMeter().query()).toBeNull();
  expect(page.getByRole("button", { name: en.completion.details }).query()).toBeNull();
});

test("panning keeps container and herb filters active with found places hidden", async () => {
  const requests = serve(CATALOG_FILES);
  await openApp("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(page.getByRole("button", { name: en.catalog.allContainers })).toBeVisible();
  await act({ ref: en.catalog.allContainers, action: "setPressed", args: [true] });
  await expect.poll(() => requestedUrls(requests)).toContain(FULL_REQUEST);
  await press(groupRows(en.catalog.herbs));
  await act({
    ref: fill(en.catalog.herbFilter, { name: "Fixture Moss" }),
    action: "setPressed",
    args: [true],
  });
  await showView();
  await setViewOption(en.progress.hideFound, true);
  await settled();
  map().element().focus();
  await userEvent.keyboard("{ArrowRight}");
  await expect.poll(() => param("x")).not.toBe("-100");
  await settled();
  await expect
    .element(page.getByRole("button", { name: en.catalog.allContainers }))
    .toHaveAttribute(...SHOWN);
  await expect
    .element(
      page.getByRole("button", { name: fill(en.catalog.herbFilter, { name: "Fixture Moss" }) }),
    )
    .toHaveAttribute(...SHOWN);
  await showView();
  await expect.element(page.getByRole("checkbox", { name: en.progress.hideFound })).toBeChecked();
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
  await press(en.progress.settings);
  const settings = page.getByRole("dialog", { name: en.progress.title });
  await expect.element(settings).toBeVisible();
  await expect.element(settings.getByText(en.progress.unreadable)).toBeVisible();
  expectNames(en.progress.title, en.progress.export, en.progress.chooseFile, en.progress.reset);
  // Merge and Replace wait for a backup file.
  expect(bridgeNames()).not.toContain(`button ${en.progress.merge}`);

  const createUrl = vi.spyOn(URL, "createObjectURL");
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  await press(en.progress.export);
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
  await press(en.progress.chooseFile);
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
  await expect.element(settings.getByRole("button", { name: en.progress.merge })).toBeVisible();
  expectNames(en.progress.merge, en.progress.replace);
  await press(en.progress.merge);
  await expect.element(settings.getByText(en.progress.invalid)).toBeVisible();
  await userEvent.upload(
    fileInput,
    new File([new Uint8Array(4 * 1024 * 1024 + 1)], "large.json", { type: "application/json" }),
  );
  await expect.element(settings.getByText(fill(en.progress.tooLarge, { size: 4 }))).toBeVisible();
  await upload(incoming);
  await press(en.progress.merge);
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
  await press(en.progress.reset);
  await expect.element(settings.getByText(en.progress.confirmReset)).toBeVisible();
  expect(Object.keys(stored())).toEqual([`quest:${Q1}`]);
  await press(en.progress.keep);
  await press(en.progress.reset);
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
  expectNames(en.quests.openInJournal, en.feature.close, mark);
  await act({ ref: mark, action: "setChecked", args: [true] });
  await expect.element(page.getByRole("checkbox", { name: mark, exact: true })).toBeChecked();
  await press(en.quests.openInJournal);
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
  expectNames();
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

  await press(en.feature.goInside);
  await expect.poll(() => param("floor")).toBe("house.1");
  await expect.poll(() => Number(param("res"))).toBeLessThanOrEqual(0.5);
  const ground = fill(en.interior.levelGround, { number: 1 });
  const upstairs = fill(en.interior.levelAbove, { number: 2 });
  await expect.element(levelButton(ground)).toHaveAttribute("aria-pressed", "true");
  expect(param("sel")).toBe(DOOR);
  expectNames(ground, upstairs);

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

  await press(en.settings.title);
  await act({ ref: en.interior.onMap, action: "setChecked", args: [true] });
  await act({ ref: en.settings.title, action: "setOpen", args: [false] });
  await expect.element(levels()).toBeVisible();
  expect(localStorage.getItem("atlas.interiorsOnMap.2")).toBe("true");
  expectNames();

  const upstairs = fill(en.interior.levelAbove, { number: 2 });
  await act({ ref: upstairs, action: "toggle" });
  await expect.poll(() => param("floor")).toBe("house.2");
  await expect.element(levelButton(upstairs)).toHaveAttribute("aria-pressed", "true");

  await press(en.settings.title);
  await act({ ref: en.interior.onMap, action: "setChecked", args: [false] });
  await act({ ref: en.settings.title, action: "setOpen", args: [false] });
  await expect.element(levels()).not.toBeInTheDocument();
  await expect.poll(() => param("floor")).toBeNull();
  await settled();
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

test("the bridge lists every legend control, the journal sections and the corner popovers", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  expectNames(
    ...LEGEND_ROWS,
    // A group's eye and fold are parts of its toolbar, pressed by their names.
    ...CATEGORY_HEADERS.map(([name, id]) => categoryFilterName(name, id)),
    ...CATEGORY_HEADERS.map(([name]) => groupRows(name)),
    en.filters.viewOptions,
    en.completion.region,
    en.completion.details,
    en.settings.title,
    en.mapKey.heading,
  );
  await showView();
  expectNames(
    en.filters.groupPins,
    en.progress.hideFound,
    en.filters.hideCounts,
    en.filters.showAll,
    en.filters.hideAll,
    en.filters.reset,
  );
  expect(en.filters.reset).toBe("Reset filters");
  await act({ ref: en.filters.viewOptions, action: "setOpen", args: [false] });
  await press(en.settings.title);
  expectNames(
    en.interior.onMap,
    en.filters.placeNames,
    fill(en.guides.toggle, { wiki: en.guides.fandom }),
    fill(en.guides.toggle, { wiki: en.guides.fextralife }),
  );
  await act({ ref: en.settings.title, action: "setOpen", args: [false] });
  await press(en.mapKey.heading);
  await expect.element(page.getByRole("dialog", { name: en.mapKey.heading })).toBeVisible();
  await act({ ref: en.mapKey.heading, action: "setOpen", args: [false] });
  await showTab("quests");
  expectNames(en.quests.journalGroups);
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
  await toggle.click();
  await toggle.click();
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
  await showTab("filters");
  await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
  await expect.element(legend()).toBeVisible();
});

test("no two components share a name with the level picker shown", async () => {
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}&floor=house.1`);
  await expect.element(levelButton(fill(en.interior.levelGround, { number: 1 }))).toBeVisible();
  expectNames();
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
  expectNames(en.feature.goInside, mark, guide);
  await act({ ref: mark, action: "setChecked", args: [true] });
  await expect.element(card().getByRole("checkbox", { name: mark })).toBeChecked();
  const clicked = vi.fn((event: Event) => event.preventDefault());
  link.element().addEventListener("click", clicked);
  await press(guide);
  expect(clicked).toHaveBeenCalledOnce();
  await press(en.feature.goInside);
  await expect.poll(() => param("floor")).not.toBeNull();
});

test("on a phone an agent uses the top row, the panel tabs and the sheet, and no two components share a name", async () => {
  await page.viewport(390, 844);
  await openApp("/fixture-land?x=-100&y=-150&res=0.5");
  const handle = page.getByRole("button", { name: en.layout.handle });
  await expect.element(handle).toHaveAttribute("data-snap-point", "6.5rem");
  expectNames();
  await showTab("quests");
  await expect
    .element(page.getByRole("tab", { name: en.layout.quests }))
    .toHaveAttribute("aria-selected", "true");
  await expect.element(handle).toHaveAttribute("data-snap-point", "0.5");
  await expect.element(questPanel()).toBeVisible();
  await act({ ref: en.layout.panels, action: "setSnapPoint", args: [1] });
  await expect.element(handle).toHaveAttribute("data-snap-point", "1");
  await showTab("filters");
  await expect.element(showing(9, 9)).toBeVisible();
  expectNames();
  await act({ ref: en.layout.panels, action: "setSnapPoint", args: ["6.5rem"] });
  await expect.element(handle).toHaveAttribute("data-snap-point", "6.5rem");
  await press(en.layout.openSearch);
  await expect.element(field()).toBeVisible();
  expectNames();
  await press(en.layout.closeSearch);
  await expect.element(field()).not.toBeInTheDocument();
});

test("with a phone held sideways an agent uses the side panel's tabs and search, and no two components share a name", async () => {
  await page.viewport(844, 390);
  await openApp("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(page.getByRole("complementary", { name: en.layout.panels })).toBeVisible();
  expectNames();
  expect(onPage().some((entry) => entry.component === "drawer")).toBe(false);
  await showTab("quests");
  await expect.element(questPanel()).toBeVisible();
  expectNames();
  await showTab("filters");
  await expect.element(showing(9, 9)).toBeVisible();
  await press(en.layout.openSearch);
  await expect.element(field()).toBeVisible();
  expectNames();
  await press(en.layout.closeSearch);
  await expect.element(field()).not.toBeInTheDocument();
});

const glCanvases = () =>
  [...document.querySelectorAll(".ol-layers canvas")].filter(
    (canvas) => canvas instanceof HTMLCanvasElement && canvas.getContext("webgl2") !== null,
  ).length;

test("with WebGL2 drawing the map, an agent chooses a pin, its name and a quest and reads them back", async () => {
  Reflect.set(window, "__atlasGlStats", undefined);
  onTestFinished(() => {
    Reflect.deleteProperty(window, "__atlasGlStats");
  });
  await openRegion("/fixture-land?x=100&y=50&res=0.5");
  await expect.poll(glCanvases).toBe(2);
  const drawn = () => {
    const stats: unknown = Reflect.get(window, "__atlasGlStats");
    return typeof stats === "function" ? (stats() as { bytes: number }).bytes : 0;
  };
  await expect.poll(drawn).toBeGreaterThan(0);
  expectNames(en.search.label, en.settings.title);
  await act(
    { ref: en.search.label, action: "setValue", args: ["Crossing"] },
    { ref: en.search.label, action: "setValue", args: ["Fixture Crossing"] },
  );
  await expect.poll(() => param("sel")).toBe(CROSSING);
  await expect.element(card().getByRole("heading", { name: "Fixture Crossing" })).toBeVisible();
  expectNames(en.feature.close);
  await press(en.feature.close);
  await expect.poll(() => param("sel")).toBeNull();
  await act(
    { ref: en.search.label, action: "setValue", args: ["Errand"] },
    { ref: en.search.label, action: "setValue", args: ["The Fixture Errand"] },
  );
  await expect.poll(() => param("quest")).toBe(Q1);
  await expect
    .element(questPanel().getByRole("heading", { name: "The Fixture Errand" }))
    .toBeVisible();
  expectNames(en.quests.back);
  expect(glCanvases()).toBe(2);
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
  await press(en.feature.close);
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
  expectNames(guide);
});

test("an agent expands a tall place card and collapses it again", async () => {
  serve(CATALOG_FILES);
  await openRegion(`/fixture-land?sel=${encodeURIComponent(CHEST)}`);
  await expect.element(card().getByText("Fixture Sword")).toBeVisible();
  // A window this short makes the chest's contents taller than the compact card.
  await page.viewport(1920, 400);
  await expect.element(page.getByRole("button", { name: en.feature.expand })).toBeVisible();
  expectNames(en.feature.expand);
  const compact = card().element().getBoundingClientRect().height;
  await press(en.feature.expand);
  // The name is the action, so the button has no aria-expanded to read it twice.
  const collapse = page.getByRole("button", { name: en.feature.collapse });
  await expect.element(collapse).toBeVisible();
  await expect.element(collapse).not.toHaveAttribute("aria-expanded");
  expectNames(en.feature.collapse);
  await expect.poll(() => card().element().getBoundingClientRect().height).toBeGreaterThan(compact);
  await press(en.feature.collapse);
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
  expectNames();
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
  expectNames(swordTip);
  await press(swordTip);
  const tip = page.getByRole("dialog", { name: "Fixture Sword" });
  await expect.element(tip.getByRole("region", { name: en.catalog.itemDetails })).toBeVisible();
  // Open, the popover takes its title's name.
  expectNames();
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
  expectNames(
    questLink("Fixture Letter"),
    questLink("Fixture Seal"),
    questLink(fill(en.catalog.placedDuring, { quest: "The Fixture Errand" })),
    fill(en.catalog.itemIn, {
      name: "Fixture Map",
      section: fill(en.catalog.placedDuring, { quest: "The Fixture Errand" }),
    }),
  );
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
  expectNames(coin(1), coin(2));
});
