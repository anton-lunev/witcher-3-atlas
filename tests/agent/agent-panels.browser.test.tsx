import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { agent } from "../../src/agent.ts";
import i18n from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
import { fill, settled, requestedUrls, serve } from "../browser.ts";
import {
  card,
  categoryFilter,
  categoryFilterName,
  expectObjectivePush,
  HIDDEN,
  map,
  openApp,
  openGroup,
  pinFilter,
  repeatUntil,
  restoreUrl,
  SHOWN,
  showing,
} from "../open-app.ts";
import { resultOption } from "../search-box.tsx";
import { Effect, Schema } from "effect";
import { Merchant, MerchantsFile } from "../../src/data/schema.ts";
import { featureJson } from "../builders.ts";
import { FIXTURE_SAVE, fixtureSaves, writeSave } from "../../tools/fixtures/save.ts";
import { readSaveSource, writeSaveSource } from "../../src/saves/save-store.ts";
import {
  folderStub,
  readListing,
  resetSaves,
  saveSource,
  stubbedRegistry,
} from "../saves/folder-stub.ts";
import { merchants } from "../merchants/data.ts";
import { Q1, Q2 } from "../quests/data.ts";
import {
  CATALOG_FILES,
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
  onPage,
  expectNames,
  filterAction,
  setHideCounts,
  setViewOption,
  act,
  press,
  showView,
  groupRows,
  questPanel,
  legend,
  showTab,
  bridgeNames,
  CATEGORY_HEADERS,
  FEATURES,
} from "./bridge.ts";

beforeEach(prepare);
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(414, 896);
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
  await expect.element(card().getByRole("button", { name: other, exact: true })).toBeVisible();
  await press(other);
  // Same-named stock lines.
  await expect.element(page.getByRole("button", { name: coin(2) })).toBeVisible();
  expectNames(coin(1), coin(2));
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
  expectNames(gwentQuest, cardQuest);
  await expect.element(questPanel()).toBeVisible();
  expectNames();
});

test("an agent uses the left panel's tabs, ticks and chooses a Gwent card, and every control is named once", async () => {
  serve(CATALOG_FILES);
  await openRegion("/fixture-land");
  const gwentTab = page.getByRole("tab", { name: en.gwent.checklist.heading });
  await showTab("gwent");
  await expect.element(gwentTab).toHaveAttribute("aria-expanded", "true");
  const lute = "Fixture Lute Card";
  const owned = fill(en.gwent.checklist.owned, { name: lute });
  const choose = fill(en.gwent.checklist.choose, { name: lute });
  await expect.element(page.getByRole("checkbox", { name: owned })).toBeVisible();
  await act({ ref: owned, action: "setChecked", args: [true] });
  await expect.element(page.getByRole("checkbox", { name: owned })).toBeChecked();
  const details = fill(en.gwent.checklist.details, { name: lute });
  expectNames(
    en.layout.choose,
    en.gwent.checklist.filter,
    en.gwent.checklist.hideOwned,
    en.gwent.checklist.groups,
    owned,
    details,
    choose,
  );
  // The card's info button opens the whole card, named by its title, and closes it again.
  await press(details);
  await expect.element(page.getByRole("dialog", { name: lute, exact: true })).toBeVisible();
  expectNames();
  await act({ ref: lute, action: "setOpen", args: [false] });
  await expect
    .element(page.getByRole("dialog", { name: lute, exact: true }))
    .not.toBeInTheDocument();
  // The card is selected in place: the tab stays and a second press clears it.
  await press(choose);
  await expect.poll(() => param("item")).toBe("9000901");
  await expect.element(gwentTab).toHaveAttribute("aria-selected", "true");
  await expect
    .element(page.getByRole("button", { name: choose }))
    .toHaveAttribute("aria-current", "true");
  await press(details);
  const show = fill(en.items.openLabel, { name: lute });
  await expect.element(page.getByRole("button", { name: show, exact: true })).toBeVisible();
  expectNames(show);
  await press(show);
  await expect.element(page.getByRole("region", { name: show })).toBeVisible();
  history.back();
  await expect
    .element(page.getByRole("button", { name: choose }))
    .toHaveAttribute("aria-current", "true");
  expectNames();
  await press(choose);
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
  await expect.element(page.getByRole("tablist", { name: en.layout.choose })).toBeVisible();
  await showTab("gwent");
  await expect
    .element(page.getByRole("region", { name: en.gwent.checklist.heading }))
    .toBeVisible();
  await expect
    .element(
      page.getByRole("region", { name: fill(en.items.heading, { name: "Fixture Lute Card" }) }),
    )
    .toBeVisible();
  expectNames();
});

test.each([
  ["barrel", en.catalog.allContainers, 2],
  ["chest", en.catalog.notableFilter, 1],
] as const)(
  "a marked %s counts towards %s without loading all containers",
  async (kind, name, total) => {
    const key = `container:fixture-land/W3AnimatedContainer/fixture_${kind}`;
    const entry = { manual: { source: "manual", state: "found" } };
    localStorage.setItem(
      "atlas.progress",
      JSON.stringify({ version: 1, entries: { [key]: entry } }),
    );
    const requests = serve(CATALOG_FILES);
    await openRegion("/fixture-land");
    await expect
      .element(page.getByRole("button", { name }))
      .toHaveAccessibleDescription(fill(en.progress.foundDescription, { found: 1, total }));
    expect(requestedUrls(requests)).not.toContain(FULL_REQUEST);
  },
);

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
  await openGroup(en.catalog.herbs);
  const moss = page.getByRole("button", {
    name: fill(en.catalog.herbFilter, { name: "Fixture Moss" }),
  });
  await moss.click();
  await expect.element(moss).toHaveAttribute(...SHOWN);

  await screen.unmount();
  await openApp("/fixture-land");
  await expect.element(all).toHaveAttribute(...SHOWN);
  await expect.element(barrel).toHaveAttribute(...HIDDEN);
  // The open Herbs group is remembered with the other filters.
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
  await press(groupRows(en.catalog.herbs));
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
  await press(en.guides.settings);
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
  expectNames(label);
  await expect
    .element(card().getByRole("link", { name: label }))
    .toHaveAttribute("target", "_blank");
  await expect
    .element(card().getByRole("link", { name: label }))
    .toHaveAttribute("rel", "noopener noreferrer");
  expectNames();
});

test("an agent opens the map key, and Escape closes the guide links and leaves focus on their toggle", async () => {
  await openRegion("/fixture-land");
  await press(en.mapKey.heading);
  await expect.element(page.getByText(en.mapKey.objective)).toBeVisible();
  await expect.element(page.getByText(en.mapKey.area)).toBeVisible();
  await press(en.guides.settings);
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
  await press(en.feature.goInside);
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
  await press(fill(en.catalog.onMap, { name: "Place 1" }));
  await expect.poll(() => param("sel")).toMatch(/fixture_herbalist\/phase\/1$/u);
  await press(fill(en.catalog.onMap, { name: en.catalog.defaultPosition }));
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
    await act({ ref, action: "setPressed", args: [false] });
    await expect.element(categoryFilter(name, id)).toHaveAttribute(...HIDDEN);
    await expect.element(showing(id === "general" ? 8 : 7, 9)).toBeVisible();

    await act({ ref, action: "setPressed", args: [true] });
    await expect.element(categoryFilter(name, id)).toHaveAttribute(...SHOWN);
    await expect.element(showing(9, 9)).toBeVisible();
  }
  expect(location.search).toBe(url);
});

const FILTER_GROUP_FILES = {
  ...CATALOG_FILES,
  [FEATURES]: {
    region: "fixture-land",
    features: [
      ...PLACES,
      featureJson("tree", "HollowTree", 20, 30),
      featureJson("player", "GwentPlayer", 25, 35),
      featureJson("stone", "Whetstone", 30, 40),
      featureJson("bed", "Bed", 35, 45),
      featureJson("rift", "Rift", 40, 50),
    ],
  },
};
const FILTER_GROUPS = [
  "general",
  "exploration",
  "quests",
  "expansions",
  "loot",
  "containers",
  "herbs",
  "merchants",
  "buffs",
  "monsters",
  "other",
  "hidden",
] as const;
const openFilterGroups = async () => {
  serve(FILTER_GROUP_FILES);
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(page.getByRole("button", { name: en.catalog.allContainers })).toBeVisible();
};

test("the Filters groups come in order, and an agent opens and closes View", async () => {
  await openFilterGroups();
  const groups = [...document.querySelectorAll<HTMLElement>("[data-group]")];
  expect(groups.map((group) => group.dataset["group"])).toEqual([...FILTER_GROUPS]);
  await press(en.filters.viewOptions);
  await expect.element(page.getByRole("checkbox", { name: en.filters.groupPins })).toBeVisible();
  await press(en.filters.viewOptions);
  await expect
    .element(page.getByRole("checkbox", { name: en.filters.groupPins }))
    .not.toBeInTheDocument();
  expectNames();
});

// One group per test: twelve groups of map-filtering presses outran the test time on a loaded run.
test.each(FILTER_GROUPS)(
  "an agent folds and unfolds the %s Filters group, and shows and hides it",
  async (id) => {
    await openFilterGroups();
    const name = document.querySelector(`[data-group="${id}"]`)!.getAttribute("aria-label")!;
    const fold = page.getByRole("button", { name: groupRows(name), exact: true });
    const eye = categoryFilter(name, id);
    const open = fold.element().getAttribute("aria-expanded");
    await press(groupRows(name));
    await expect.element(fold).not.toHaveAttribute("aria-expanded", open);
    await press(groupRows(name));
    await expect.element(fold).toHaveAttribute("aria-expanded", open);
    await expect.element(eye).toBeEnabled();
    const shown = eye.element().getAttribute("aria-pressed");
    const ref = categoryFilterName(name, id);
    await act({ ref, action: "setPressed", args: [shown !== "true"] });
    await expect.element(eye).toHaveAttribute("aria-pressed", String(shown !== "true"));
    if (shown !== "mixed") {
      await act({ ref, action: "setPressed", args: [shown === "true"] });
      await expect.element(eye).toHaveAttribute("aria-pressed", shown);
    }
    expectNames();
  },
);

test("an agent can hide all pins, show them again, hide counts and reset", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  const entrance = pinFilter("Entrance", "Entrance");
  await filterAction(en.filters.hideAll);
  await expect.element(showing(0, 9)).toBeVisible();
  await filterAction(en.filters.showAll);
  await expect.element(showing(9, 9)).toBeVisible();
  await setHideCounts(true);
  await expect.element(entrance).not.toHaveAttribute("aria-description");
  await setHideCounts(false);
  await expect.element(entrance).toHaveAccessibleDescription("0 of 2 found");
  await setHideCounts(true);
  await filterAction(en.filters.reset);
  await expect.element(entrance).toHaveAccessibleDescription("0 of 2 found");
});

test("an agent opens a quest from the journal and goes back to all quests", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  await press("The Fixture Errand");
  await expect.poll(() => param("quest")).toBe(Q1);
  const back = questPanel().getByRole("button", { name: en.quests.back });
  await expect.element(back).toBeVisible();

  await expectObjectivePush(
    () => act({ ref: "Read the notice at the crossing.", action: "press" }),
    "60",
    "-60",
  );
  await press(en.quests.reveal);
  for (const [name, x, y] of [
    ["Search the old orchard.", "120", "-80"],
    ["Find the strongbox in the vault.", "170", "-170"],
    ["Talk to the courier.", "110", "-100"],
    ["Open the sealed door.", "180", "-160"],
  ] as const) {
    await expect.element(questPanel().getByRole("button", { name })).toBeVisible();
    await expectObjectivePush(() => act({ ref: name, action: "press" }), x, y);
  }

  await press(en.quests.back);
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
  await press("The Fixture Contract");
  await expect.poll(() => param("quest")).toBe(Q2);
  await expectObjectivePush(() => act({ ref: "Track the beast.", action: "press" }), "130", "-140");
});

test("an agent turns Group nearby pins on and off", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  await showView();
  const groupPins = page.getByRole("checkbox", { name: en.filters.groupPins });
  await expect.element(groupPins).not.toBeChecked();
  await setViewOption(en.filters.groupPins, true);
  await expect.element(groupPins).toBeChecked();
  expect(localStorage.getItem("atlas.groupPins.2")).toBe("true");
  await setViewOption(en.filters.groupPins, false);
  await expect.element(groupPins).not.toBeChecked();
  expect(localStorage.getItem("atlas.groupPins.2")).toBe("false");
});

const TWIN = "fixture-land/Entrance/door_two";

test("an agent chooses a place from the card of pins at one spot, and no two names clash", async () => {
  // Two doors at one spot: at the deepest zoom a click on the spot opens their card. Signposts
  // never stack (docs/ui.md section 7.2). Grouping starts off.
  localStorage.setItem("atlas.groupPins.2", "true");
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
  await settled();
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
  expectNames(...rows, ...marks);
  for (const mark of marks) {
    await act({ ref: mark, action: "setChecked", args: [true] });
    await expect.element(stack.getByRole("checkbox", { name: mark })).toBeChecked();
  }
  await press(fill(en.map.cluster.row, { name: doors[1]! }));
  await expect.poll(() => param("sel")).toBe(TWIN);
  await expect.element(stack).not.toBeInTheDocument();
});

test("an agent filters and orders the journal, hides done quests and lists every region", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  await showTab("quests");
  expectNames(en.quests.filter, en.quests.order, en.quests.scope, en.quests.hideDone);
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
  expectNames(en.quests.showAll);
  await press(en.quests.showAll);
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
  await press(en.progress.settings);
  const settings = page.getByRole("dialog", { name: en.progress.title });
  await expect.element(settings.getByRole("button", { name: en.save.link })).toBeVisible();
  expectNames(en.save.link, en.save.import, en.progress.reset);
  await press(en.save.link);
  await expect.element(settings.getByRole("button", { name: en.save.unlink })).toBeVisible();
  // Latest save (follow) reads the newest save that decodes.
  await expect.poll(() => Effect.runPromise(readSaveSource)).toBeDefined();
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
  await press(en.save.import);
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
  await press(en.save.unlink);
  await expect.element(settings.getByRole("button", { name: en.save.link })).toBeVisible();
  await act({ ref: en.progress.title, action: "press", args: [en.progress.close] });
  await expect.element(settings).not.toBeInTheDocument();

  await showView();
  expectNames(en.save.pickerCompact, en.save.onlyKnown);
  await act({ ref: en.save.pickerCompact, action: "setValue", args: ["latest"] });
  await expect
    .poll(() => JSON.parse(localStorage.getItem("atlas.saveChoice") ?? "{}").mode)
    .toBe("latest");
  const myMark = fill(en.save.myMarkFor, { name: "Fixture Crossing" });
  // The header's box shows the save's state under a name of its own; only My mark writes.
  const saved = fill(en.progress.savedFor, { name: "Fixture Crossing" });
  expectNames(saved, myMark);
  expect(
    bridgeNames().filter(
      (name) => name.startsWith("checkbox ") && name.endsWith("Fixture Crossing"),
    ),
  ).toMatchSnapshot("save-controlled place");
  expectNames();
  const readOnly = await agent.act({ steps: [{ ref: saved, action: "setChecked", args: [true] }] });
  expect(readOnly.ok).toBe(false);
  await act({ ref: myMark, action: "setChecked", args: [true] });
  await expect
    .poll(() => JSON.parse(localStorage.getItem("atlas.progress") ?? "{}").entries)
    .toEqual({ [`feature:${CROSSING}`]: { manual: { source: "manual", state: "found" } } });
  await setViewOption(en.save.onlyKnown, true);
  await expect
    .poll(() => JSON.parse(localStorage.getItem("atlas.filters") ?? "{}").onlyKnown)
    .toBe(true);

  await press(en.progress.settings);
  await press(en.save.forget);
  // The person confirms forgetting, as clearing progress.
  const forget = await agent.act({ steps: [{ ref: en.save.forgetConfirmed, action: "press" }] });
  expect(forget.ok).toBe(false);
  await settings.getByRole("button", { name: en.save.forgetConfirmed }).click();
  await expect.poll(() => Effect.runPromise(readSaveSource)).toBeUndefined();
  // Forget unlinks the folder as well.
  await expect.element(settings.getByRole("button", { name: en.save.link })).toBeVisible();
});

test("an agent opens the invitation's file picker without folder access", async () => {
  await resetSaves();
  vi.stubGlobal("showDirectoryPicker", undefined);
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  await openRegion("/fixture-land");
  expectNames(en.save.invite.file, en.save.invite.linkLabel, en.save.invite.dismiss);
  const click = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => undefined);
  await press(en.save.invite.linkLabel);
  expect(click).toHaveBeenCalledTimes(1);
  click.mockRestore();
});

test("an agent links a save from the Filters tab's invitation, and dismisses the invitation", async () => {
  await resetSaves();
  localStorage.removeItem("atlas.saveInvite.dismissed");
  onTestFinished(() => localStorage.removeItem("atlas.saveInvite.dismissed"));
  const folder = await saveFolder(["fixture-68.sav"]);
  const picker = vi.fn(() => Promise.resolve(folder));
  vi.stubGlobal("showDirectoryPicker", picker);
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5`);
  expectNames(en.save.invite.linkLabel, en.save.invite.dismiss);
  await press(en.save.invite.linkLabel);
  expect(picker).toHaveBeenCalledTimes(1);
  await expect.poll(() => Effect.runPromise(readSaveSource)).toBeDefined();
  // The chip takes the invitation's place.
  await expect.poll(() => onPage().map(({ label }) => label)).toContain(en.save.pickerCompact);
  expect(onPage().map(({ label }) => label)).not.toContain(en.save.invite.linkLabel);

  await press(en.progress.settings);
  await press(en.save.forget);
  const settings = page.getByRole("dialog", { name: en.progress.title });
  await settings.getByRole("button", { name: en.save.forgetConfirmed }).click();
  await expect.poll(() => Effect.runPromise(readSaveSource)).toBeUndefined();
  await act({ ref: en.progress.title, action: "setOpen", args: [false] });
  await expect.poll(() => onPage().map(({ label }) => label)).toContain(en.save.invite.dismiss);
  await expect.element(page.getByText(en.save.syncing)).not.toBeInTheDocument();
  await press(en.save.invite.dismiss);
  await expect
    .poll(() => onPage().map(({ label }) => label))
    .not.toContain(en.save.invite.linkLabel);
  expect(localStorage.getItem("atlas.saveInvite.dismissed")).toBe("true");
});

test("the bridge identifies unknown save progress separately from an editable manual pin mark", async () => {
  await resetSaves();
  onTestFinished(clearSaves);
  const partial = saveSource({}, { unread: [{ part: "mapPins", reason: "damaged" }] });
  const stub = folderStub({ _tag: "Watching", name: "gamesaves", mode: "observe" }, () => partial);
  stub.setList([readListing(partial)]);
  await openApp(`/fixture-land?sel=${CROSSING}`, stubbedRegistry(stub));
  await expect.element(page.getByRole("button", { name: en.progress.settings })).toBeVisible();
  await press(en.progress.settings);
  await expect
    .poll(() =>
      onPage()
        .find((entry) => entry.label === en.save.picker)
        ?.items?.some((item) => item.label.includes("Partially read")),
    )
    .toBe(true);
  const option = onPage()
    .find((entry) => entry.label === en.save.picker)!
    .items!.find((item) => item.label.includes("Partially read"))!;
  await act({ ref: PICKER, action: "setValue", args: [option.value] });
  await act({ ref: en.progress.title, action: "setOpen", args: [false] });
  const mark = fill(en.progress.markFeature, { name: "Fixture Crossing" });
  const label = `${mark} · Save progress unknown`;
  await expect.poll(() => onPage().map((entry) => entry.label)).toContain(label);
  await expect
    .element(card().getByText(en.save.stateNotFound, { exact: false }))
    .not.toBeInTheDocument();
  await act({ ref: label, action: "setChecked", args: [true] });
  await expect.element(card().getByRole("checkbox", { name: label })).toBeChecked();
  await showView();
  await setViewOption(en.save.onlyQuestStarts, true);
  await expect.element(page.getByRole("checkbox", { name: en.save.onlyQuestStarts })).toBeChecked();
  await Effect.runPromise(
    writeSaveSource(saveSource({}, { unread: [{ part: "journal", reason: "damaged" }] })),
  );
  await expect.poll(() => onPage().map((entry) => entry.label)).toContain(en.save.onlyActivities);
  await setViewOption(en.save.onlyActivities, false);
  await expect
    .element(page.getByRole("checkbox", { name: en.save.onlyActivities }))
    .not.toBeChecked();
});

test("the bridge names editable quest, objective and card marks when their save parts are unknown", async () => {
  await resetSaves();
  onTestFinished(clearSaves);
  serve(CATALOG_FILES);
  await storeSave(
    saveSource(
      {},
      {
        unread: [
          { part: "journal", reason: "damaged" },
          { part: "gwent", reason: "damaged" },
        ],
      },
    ),
  );
  await openRegion("/fixture-land");
  const mark = async (name: string) => {
    const label = fill(en.save.unknownMark, { label: name });
    const checkbox = page.getByRole("checkbox", { name: label, exact: true });
    await expect.element(checkbox).toBeEnabled();
    expectNames(label);
    await act({ ref: label, action: "setChecked", args: [true] });
    await expect.element(checkbox).toBeChecked();
  };
  await showTab("quests");
  await mark(fill(en.progress.markQuest, { name: "The Fixture Errand" }));
  await press("The Fixture Errand");
  await mark(
    fill(en.progress.markObjective, { name: "Read the notice at the crossing.", number: 1 }),
  );
  await showTab("gwent");
  await mark(fill(en.gwent.checklist.owned, { name: "Fixture Lute Card" }));
});

test("an agent reconnects a save folder that needs permission again", async () => {
  await resetSaves();
  await Effect.runPromise(writeSaveSource(saveSource()));
  const stub = folderStub({ _tag: "NeedsPermission", name: "gamesaves" });
  await openApp("/fixture-land", stubbedRegistry(stub));
  await expect.element(page.getByRole("button", { name: en.save.reconnectOpen })).toBeVisible();
  // The chip's Reconnect opens the dialog, whose button asks for permission.
  await press(en.save.reconnectOpen);
  const settings = page.getByRole("dialog", { name: en.progress.title });
  await expect.element(settings).toBeVisible();
  await press(`${en.save.section} > ${en.save.reconnect}`);
  expect(stub.calls.reconnect).toBe(1);
  // The unmatched counts open from their disclosure.
  await press(fill(en.save.unmatched_other, { number: 6 }));
  await expect.element(settings.getByText(en.save.unmatchedContainers)).toBeVisible();
});

test("an agent follows the player, opens the Character panel's items and filters owned items", async () => {
  await clearSaves();
  serve(SAVE_FILES);
  await storeSave();
  await openRegion("/fixture-land?x=0&y=0&res=1");
  expectNames(en.save.followPlayer);
  await act({ ref: en.save.followPlayer, action: "setPressed", args: [true] });
  await expect.poll(() => [param("x"), param("y")]).toEqual([String(PLAYER.x), String(PLAYER.y)]);
  await act({ ref: en.save.followPlayer, action: "setPressed", args: [false] });
  await expect.poll(() => localStorage.getItem("atlas.followPlayer")).toBe("false");

  await press(en.progress.settings);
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
  expectNames();
  await press(sword);
  await expect.element(page.getByRole("dialog", { name: "Fixture Sword" })).toBeVisible();
  await act({ ref: "Fixture Sword", action: "setOpen", args: [false] });
  await expect.element(page.getByRole("dialog", { name: en.progress.title })).toBeVisible();
  await act({ ref: en.progress.title, action: "setOpen", args: [false] });

  await showTab("items");
  expectNames(en.items.owned);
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
    expectNames();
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
  await press(en.nav.about);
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
  expectNames(english);
  await press(english);
  await expect
    .poll(() => onPage().find((entry) => entry.label === english)?.buttons)
    .toEqual(["English", "Русский"]);
  await press("Русский");
  await expect.poll(() => document.documentElement.lang).toBe("ru");
  const russian = fill(ru.language.choose, { name: "Русский" });
  await expect.poll(() => onPage().map((entry) => entry.label)).toContain(russian);
  await act({ ref: russian, action: "press" }, { ref: "English", action: "press" });
  await expect.poll(() => document.documentElement.lang).toBe("en");
  expect(JSON.parse(localStorage.getItem("atlas.locale") ?? "null")).toBe("en");
});
