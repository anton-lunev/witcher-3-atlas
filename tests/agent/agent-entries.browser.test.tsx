import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import i18n from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
import { fill, recordImages, requestedUrls, serve } from "../browser.ts";
import { card, HIDDEN, openApp, restoreUrl, SHOWN } from "../open-app.ts";
import { AtomRegistry } from "effect/reactivity";
import { featureJson } from "../builders.ts";
import { resetSaves } from "../saves/folder-stub.ts";
import { Q1, Q2 } from "../quests/data.ts";
import {
  CATALOG_FILES,
  CROSSING,
  FILES,
  FEATURED_REQUEST,
  LOOT_REQUEST,
  openRegion,
  param,
  PLACES,
  prepare,
} from "./fixture.ts";
import { clearSaves, storeSave } from "../saves/save-fixture.ts";
import { headShardUrl } from "../../src/seo/shards.ts";
import { gearFiles } from "../items/gear-fixture.ts";
import {
  BESTIARY,
  bestiary,
  WOLF,
  bestiaryJson,
  bestiaryWithDropsJson,
  dropTables,
  MONSTERS,
  monstersJson,
  NEST,
  WOLF_ICON,
  WOLVES,
} from "../monsters/data.ts";
import { knownBestiaryAtom } from "../../src/saves/save-view.ts";
import { BESTIARY_BROWSER_FILES, FULL_ENTRY_FILES } from "../monsters/browser-fixture.ts";
import {
  onPage,
  expectNames,
  filterAction,
  act,
  press,
  helpDialog,
  questPanel,
  legend,
  showTab,
  bridgeNames,
  FEATURES,
} from "./bridge.ts";

beforeEach(prepare);
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(414, 896);
});

const clipboard = () => {
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  const copied = async (count: number) => {
    await expect.poll(() => write.mock.calls.length).toBe(count);
    return new URL(write.mock.calls[count - 1]![0]).searchParams;
  };
  return { write, copied };
};

test("an agent copies a link to a place, a quest and the view, each control named once", async () => {
  const { write, copied } = clipboard();
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${CROSSING}&quest=${Q1}`);
  await press(en.quests.showAll);
  await expect.element(page.getByRole("button", { name: en.share.quest })).toBeVisible();
  expectNames(en.share.place, en.share.quest, en.share.view);
  await press(en.share.place);
  expect((await copied(1)).get("sel")).toBe(CROSSING);
  await press(en.share.quest);
  expect((await copied(2)).get("quest")).toBe(Q1);
  await press(en.share.view);
  const view = await copied(3);
  expect(view.get("sel")).toBeNull();
  expect(view.get("res")).toBe("0.5");

  // The clipboard refuses: the agent finds the link's field and its Hide link by name.
  write.mockRejectedValue(new DOMException("No", "NotAllowedError"));
  await press(en.share.place);
  await expect.element(page.getByRole("textbox", { name: en.share.manual })).toBeVisible();
  expectNames(en.share.manual, en.share.hide);
  await press(en.share.hide);
  await expect
    .element(page.getByRole("textbox", { name: en.share.manual }))
    .not.toBeInTheDocument();
});

test("an agent copies a link to an item's sources", async () => {
  serve(CATALOG_FILES);
  const { copied } = clipboard();
  await openApp("/fixture-land?item=9000702");
  await expect.element(page.getByRole("button", { name: en.share.item })).toBeVisible();
  expectNames(en.share.item);
  await press(en.share.item);
  expect((await copied(1)).get("item")).toBe("9000702");
});

test("an agent copies a link to the set of items shown on the map", async () => {
  serve(CATALOG_FILES);
  const { copied } = clipboard();
  const items = [9000702, 9000703];
  await openApp(
    `/fixture-land?x=30&y=30&res=0.25&items=${encodeURIComponent(JSON.stringify(items))}`,
  );
  await expect.element(page.getByRole("button", { name: en.share.items })).toBeVisible();
  const heading = fill(en.items.set.heading_other, { formatted: String(items.length) });
  const close = fill(en.items.closeLabel, { heading });
  expectNames(en.share.items, close);
  await press(en.share.items);
  expect((await copied(1)).get("items")).toBe(JSON.stringify(items));
  await press(close);
  await expect.poll(() => param("items")).toBeNull();
});

test("an agent copies a link to a quest start from its card", async () => {
  const { copied } = clipboard();
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&start=${Q1}`);
  await expect.element(page.getByRole("region", { name: en.quests.startCard })).toBeVisible();
  expectNames(en.share.place);
  await press(en.share.place);
  expect((await copied(1)).get("start")).toBe(Q1);
  await press(en.feature.close);
  await expect.poll(() => param("start")).toBeNull();
});

test("an agent turns monster pins and a family on and off, and no two names clash", async () => {
  await openRegion("/fixture-land?x=40&y=40&res=0.5");
  await showTab("quests");
  const family = fill(en.monster.familyFilter, { name: "Beasts", id: "fixturebeasts" });
  const other = fill(en.monster.familyFilter, { name: "Necrophages", id: "fixturenecrophages" });
  const row = page.getByRole("button", { name: en.monster.layer, exact: true });
  await expect.element(row).not.toBeInTheDocument();
  expect(expectNames()).not.toContain(family);
  await act({ ref: en.monster.layer, action: "setPressed", args: [true] });
  await expect.element(page.getByRole("button", { name: family })).toHaveAttribute(...SHOWN);
  expectNames(family, other);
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
  expectNames(entry);
  // The spawn's carried trophy is an item line of its own, named by its group.
  const trophy = fill(en.catalog.itemIn, {
    name: "Wolf Trophy",
    section: fill(en.monster.dropGroup, { group: en.monster.full.carries, name: "Fixture Wolf" }),
  });
  expectNames(trophy);
  await act({ ref: trophy, action: "setOpen", args: [true] });
  const tip = page.getByRole("dialog", { name: "Wolf Trophy", exact: true });
  await expect.element(tip).toBeVisible();
  await act({ ref: "Wolf Trophy", action: "setOpen", args: [false] });
  await expect.element(tip).not.toBeInTheDocument();
  await press(entry);
  await expect.element(card().getByText("Wolves hunt in packs.")).toBeVisible();
  const spoilers = fill(en.monster.spoilersOf, { name: "Fixture Wolf" });
  expectNames(spoilers);
  await press(spoilers);
  await expect.element(card().getByText("They fear fire.")).toBeVisible();
  expectNames();
  const enlarge = fill(en.monster.pictureEnlarge, { name: "Fixture Wolf" });
  expectNames(enlarge);
  await press(enlarge);
  const picture = page.getByRole("dialog", { name: "Fixture Wolf" });
  await expect.element(picture).toBeVisible();
  const closePicture = fill(en.monster.pictureCloseOf, { name: "Fixture Wolf" });
  expectNames(closePicture, "Fixture Wolf");
  await press(closePicture);
  await expect.element(picture).not.toBeInTheDocument();
  await press(enlarge);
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
  await showTab("bestiary");
  const browse = en.monster.browse;
  const name = "Fixture Wolf";
  const choose = fill(browse.choose, { name });
  await expect.element(page.getByRole("button", { name: choose, exact: true })).toBeVisible();
  expectNames(
    browse.nameFilter,
    browse.family,
    browse.weakness,
    browse.region,
    browse.levelFrom,
    browse.levelTo,
    browse.known,
    choose,
  );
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
  await press(choose);
  const { view } = en.monster;
  const heading = fill(view.heading, { name });
  const panel = page.getByRole("region", { name: heading });
  await expect.element(panel.getByRole("heading", { name: heading })).toBeVisible();
  await expect.element(panel.getByRole("button", { name: view.fit })).toBeVisible();
  const other = fill(view.region, { name: "Other Land", spawns: "1 spawn site" });
  const entry = fill(en.monster.entryOf, { name: fill(view.detailsOf, { name }) });
  const spoilers = fill(en.monster.spoilersOf, { name: fill(view.detailsOf, { name }) });
  const close = fill(view.close, { heading });
  expectNames(view.fit, view.copy, other, entry, close);
  await press(entry);
  await expect
    .element(panel.getByRole("button", { name: entry }))
    .toHaveAttribute("aria-expanded", "false");
  await press(entry);
  await expect.element(panel.getByRole("button", { name: spoilers })).toBeVisible();
  await press(spoilers);
  await expect.element(panel.getByText("They fear fire.")).toBeVisible();
  await act({ ref: view.fit, action: "press" }, { ref: view.copy, action: "press" });
  await expect
    .poll(() => new URL(write.mock.lastCall?.[0] ?? location.origin).searchParams.get("monster"))
    .toBe(WOLF);
  await press(other);
  await expect.poll(() => location.pathname).toBe("/other-land");
  await press(close);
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
  expectNames(...labels);
  await press(labels[1]!);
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
  await showTab("bestiary");
  await visible(preview);
  expect(expectNames(preview)).not.toContain(open);
  await act({ ref: preview, action: "setOpen", args: [true] });
  await visible(fromPreview);
  expectNames(fromPreview, mapPreview);
  // The entry's address waits for the published slugs, or for the names they fall back to.
  await expect.element(page.getByRole("button", { name: fromPreview, exact: true })).toBeEnabled();
  await press(fromPreview);
  await visible(spoilers);
  await visible(oil);

  expectNames(full.copy, close, show, spoilers, enlarge, oil, quest);
  for (const [title, section] of [
    ["Beast Oil", fill(en.monster.weaknessesOf, { name: owner })],
    ["Wolf Trophy", fill(en.monster.dropGroup, { group: full.carries, name: owner })],
    ["Fixture Sword", fill(en.monster.dropGroup, { group: en.monster.mayDrop, name: owner })],
  ] as const) {
    const ref = fill(en.catalog.itemIn, { name: title, section });
    expectNames(ref);
    await act({ ref, action: "setOpen", args: [true] });
    const tip = page.getByRole("dialog", { name: title, exact: true });
    await expect.element(tip).toBeVisible();
    await act({ ref: title, action: "setOpen", args: [false] });
    await expect.element(tip).not.toBeInTheDocument();
  }
  await press(spoilers);
  await expect.element(page.getByText("They fear fire.")).toBeVisible();
  await press(enlarge);
  const done = fill(en.monster.pictureCloseOf, { name: owner });
  await visible(done);
  expectNames();
  await press(done);
  await press(full.copy);
  await expect
    .poll(() => new URL(write.mock.lastCall?.[0] ?? location.origin).pathname)
    .toBe("/bestiary/fixture-wolf");
  await press(close);
  await expect.poll(() => param("entity")).toBeNull();
  await act({ ref: preview, action: "setOpen", args: [true] });
  await visible(fromPreview);
  await press(fromPreview);
  await visible(show);
  await press(show);
  await expect.poll(() => param("monster")).toBe(WOLF);
  await visible(open);
  await press(open);
  await visible(quest);
  expectNames();
  await press(quest);
  await expect.poll(() => param("quest")).toBe(Q1);
  expect(param("entity")).toBeNull();
  await showTab("bestiary");
  await visible(preview);
  await act({ ref: preview, action: "setOpen", args: [true] });
  await visible(mapPreview);
  await press(mapPreview);
  await expect.poll(() => param("monster")).toBe(WOLF);
  await visible(open);
  await expect.element(page.getByRole("button", { name: open, exact: true })).toBeEnabled();
  await press(open);
  await visible(oil);
  await press(oil);
  await expect.poll(() => param("item")).toBe("9001150");
  await expect.element(page.getByRole("heading", { name: "Where to get Beast Oil" })).toBeVisible();
  expect(param("entity")).toBeNull();
});

test("an agent opens a spawn's shared view and chooses one monster search result", async () => {
  serve(BESTIARY_BROWSER_FILES);
  await openRegion(`/fixture-land?x=120&y=-40&res=0.5&sel=${WOLVES}`);
  const name = "Fixture Wolf";
  const showAll = fill(en.monster.showAll, { name });
  await press(showAll);
  const heading = fill(en.monster.view.heading, { name });
  const close = fill(en.monster.view.close, { heading });
  await expect.element(page.getByRole("region", { name: heading })).toBeVisible();
  expectNames();
  await press(close);
  await act({ ref: en.search.label, action: "setValue", args: ["wolf"] });
  await expect
    .element(page.getByRole("option", { name: "Fixture Wolf, 2 spawn sites" }))
    .toBeVisible();
  await act({ ref: en.search.label, action: "setValue", args: ["monster:0"] });
  await expect.poll(() => param("monster")).toBe(WOLF);
  expect(param("sel")).toBeNull();
});

test("a Guarded Treasure shows its guardians above Contents, each quest-bound one's quest, and an agent opens the spawn", async () => {
  const pin = featureJson("fixture_treasure", "BossAndTreasure", 30, 30);
  const images = recordImages();
  const featured = CATALOG_FILES[FEATURED_REQUEST] as { containers: object[] };
  const [wolf, drowner] = monstersJson.spawns;
  const pack = [wolf!.entries[0], drowner!.entries[0]];
  serve({
    ...CATALOG_FILES,
    [FEATURES]: { region: "fixture-land", features: [...PLACES, pin] },
    [FEATURED_REQUEST]: {
      ...featured,
      containers: [{ ...featured.containers[0], pins: [pin.id] }],
    },
    [`/data/regions/fixture-land/${MONSTERS}`]: {
      ...monstersJson,
      spawns: [
        { ...wolf, guards: [pin.id], entries: pack },
        {
          ...drowner,
          guards: [pin.id],
          entries: [drowner!.entries[0], { entry: WOLF, level: 9 }],
          guardQuest: { quest: Q1, titleStringId: "9000400", when: "after" },
        },
      ],
    },
  });
  await openRegion(`/fixture-land?x=30&y=30&res=0.5&sel=${pin.id}`);
  const guardians = card().getByRole("region", { name: en.monster.guardedBy });
  const contents = card().getByRole("region", { name: en.catalog.contents });
  await expect
    .element(guardians.getByRole("heading", { name: en.monster.guardedBy }))
    .toBeVisible();
  await expect.element(contents).toBeVisible();
  expect(
    contents.element().getBoundingClientRect().top -
      guardians.element().getBoundingClientRect().bottom,
  ).toBeCloseTo(10);
  const rows = guardians.getByRole("button");
  expect(rows.elements().map((row) => row.textContent)).toEqual([
    "Fixture WolfLevel 5–7",
    "FixtureDrownerLevel 3",
    "FixtureDrownerLevel 3After The Fixture Errand",
    "Fixture WolfLevel 9After The Fixture Errand",
  ]);
  const first = rows.first();
  await expect.element(first.getByText("Fixture Wolf")).toBeVisible();
  await expect.element(first.getByText("Level 5–7")).toBeVisible();
  const after = rows.nth(2).getByText("After The Fixture Errand");
  await expect.element(after).toBeVisible();
  expect(after.element().className).toBe(rows.nth(2).getByText("Level 3").element().className);
  expect(first.element().querySelector("img")).toBeVisible();
  expect(images).toContain(`/${WOLF_ICON}`);
  expectNames();
  expect(bridgeNames().filter((name) => name.startsWith("button Open guardian"))).toMatchSnapshot();
  await press("Open guardian Fixture Wolf (Level 5–7)");
  await expect.poll(() => param("sel")).toBe(WOLVES);
  await expect.element(card().getByText(/^Out at night, /u)).toBeVisible();
});

test("Russian guardian rows wrap the quest title and keep distinct spawns when titles are missing", async () => {
  onTestFinished(async () => {
    await i18n.changeLanguage("en");
    document.documentElement.lang = "en";
  });
  const pin = featureJson("fixture_treasure", "BossAndTreasure", 30, 30);
  const atlas = CATALOG_FILES["/atlas.json"] as { locales: object[] };
  const strings = "data/strings/ru.cccccccccccccccc.json";
  const title = "Загадка заброшенной мельницы за дальним перевалом";
  const wolf = { ...monstersJson.spawns[0], guards: [pin.id] };
  const during = { quest: Q1, titleStringId: "9000400", when: "during" };
  serve({
    ...CATALOG_FILES,
    "/atlas.json": { ...atlas, locales: [...atlas.locales, { tag: "ru", table: "ru", strings }] },
    [`/${strings}`]: {
      locale: "ru",
      strings: { "9001102": "Волк", "9000400": `<b>${title}</b>`, "9000401": "<br/> " },
    },
    [FEATURES]: { region: "fixture-land", features: [pin] },
    [`/data/regions/fixture-land/${MONSTERS}`]: {
      ...monstersJson,
      spawns: [
        { ...wolf, guardQuest: during },
        { ...wolf, id: `${WOLVES}2`, guardQuest: during },
        {
          ...wolf,
          id: `${WOLVES}3`,
          guardQuest: { quest: Q2, titleStringId: "9000401", when: "after" },
        },
        {
          ...wolf,
          id: `${WOLVES}4`,
          guardQuest: {
            quest: "A0000000-00000000-00000000-00000003",
            titleStringId: "9999999",
            when: "after",
          },
        },
        { ...wolf, id: `${WOLVES}5` },
      ],
    },
  });
  await openRegion(`/fixture-land?x=30&y=30&res=0.5&sel=${pin.id}`);
  await press(fill(en.language.choose, { name: "English" }));
  await press("Русский");
  await expect.poll(() => document.documentElement.lang).toBe("ru");
  await page.viewport(414, 896);
  const guardians = page.getByRole("region", { name: ru.monster.guardedBy });
  const timing = `Только во время задания «${title}»`;
  const line = guardians.getByText(timing);
  await expect.element(line).toBeVisible();
  const rows = guardians.getByRole("button");
  expect(rows.elements().map((row) => row.textContent)).toEqual([
    `ВолкУровень 5–7${timing}`,
    "ВолкУровень 5–7",
    "ВолкУровень 5–7",
    "ВолкУровень 5–7",
  ]);
  expect(rows.first().element().scrollWidth).toBeLessThanOrEqual(
    rows.first().element().clientWidth,
  );
  const label = `Открыть стража Волк (Уровень 5–7, ${timing})`;
  expectNames(label);
  await press(label);
  await expect.poll(() => param("sel")).toBe(WOLVES);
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
  expectNames();
  await press(nest(1));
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
  expectNames();
  await press(entry(2));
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
    await press(ref);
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
  await press(contract);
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
  expectNames();
  const name = fill(en.monster.numbered, { name: "Fixture Wolf", number: 2 });
  await press(fill(en.items.monsterShow, { name }));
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
  expectNames(wolf, drowner);
  await press(wolf);
  await expect.poll(() => param("monster")).toBe(WOLF);
  await expect
    .element(
      page.getByRole("heading", { name: fill(en.monster.view.heading, { name: "Fixture Wolf" }) }),
    )
    .toBeVisible();
  expectNames();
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
  expectNames(link);
  await press(link);
  const close = fill(en.monster.full.close, { name: "Fixture Wolf" });
  await expect.element(page.getByRole("button", { name: close })).toBeVisible();
  expectNames();
  await press(close);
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
  expectNames(en.nav.home, home, wolf);
  await press(en.nav.home);
  await expect.poll(() => location.pathname).toBe("/");
  const canonical = () => document.querySelector('link[rel="canonical"]')?.getAttribute("href");
  await expect.poll(canonical).toBe(location.origin + "/");
  expect(document.title).toBe("Fixture Home");
  await press(en.nav.about);
  await expect.poll(canonical).toBe(location.origin + "/about");
  expect(document.title).toBe("Fixture About");
});

test("an agent reads the home page's guide and opens a region from its link", async () => {
  const spy = serve({
    ...FILES,
    "/pages/index.json": {
      path: "/",
      head: { title: "Fixture Home", description: "Home", lang: "en", alternates: [], jsonLd: [] },
      body: {
        kind: "home",
        heading: en.seo.home.heading,
        intro: ["Fixture intro."],
        facts: [],
        sections: [
          {
            heading: "Fixture Land",
            text: "Fixture Land text.",
            links: [{ href: "/fixture-land", text: "Fixture Land map" }],
          },
        ],
        breadcrumbs: [],
      },
    },
  });
  await openApp("/");
  await expect
    .element(page.getByRole("heading", { level: 1, name: en.seo.home.heading }))
    .toBeVisible();
  // The home page's own heading replaces the app's hidden one.
  expect(document.querySelectorAll("h1")).toHaveLength(1);
  const region = fill(en.seo.followSection, {
    text: "Fixture Land map",
    section: "Fixture Land",
    scope: en.seo.home.heading,
  });
  expectNames(region);
  const manifests = () => requestedUrls(spy).filter((url) => url.includes("/regions/"));
  expect(manifests()).toEqual([]);
  await userEvent.hover(page.getByRole("link", { name: region }));
  await expect
    .poll(manifests)
    .toEqual(["/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json"]);
  expect(location.pathname).toBe("/");
  await press(region);
  await expect.poll(() => location.pathname).toBe("/fixture-land");
});

test("an agent can distinguish two entries with the same name in one index section", async () => {
  const index = seoPage("/bestiary", "index", "Bestiary");
  index.body.sections[0]!.links.push({ href: "/bestiary/fixture-wolf-2", text: "Fixture Wolf" });
  serve({ ...FILES, "/pages/bestiary.json": index });
  await openApp("/bestiary");
  await expect.element(page.getByRole("heading", { level: 1, name: "Bestiary" })).toBeVisible();
  expect(expectNames().filter((name) => name.includes("Fixture Wolf"))).toHaveLength(2);
});

test.for(["region", "trail"] as const)(
  "an agent follows the %s link under an item's entry without reloading the app",
  async (which) => {
    const path = "/items/fixture-sword";
    const heading = fill(en.seo.entry.more, { name: "Fixture Sword" });
    serve({
      ...CATALOG_FILES,
      "/pages/items.json": seoPage("/items", "index", "Items"),
      [headShardUrl("/", { lang: "en", type: "items", slug: "fixture-sword" })]: {
        "fixture-sword": {
          path,
          map: "fixture-land",
          head: { title: "Sword", description: "Sword", lang: "en", alternates: [], jsonLd: [] },
          body: {
            kind: "entry",
            heading,
            intro: [],
            facts: [],
            sections: [
              { heading: "Regions", links: [{ href: "/fixture-land", text: "Fixture Land" }] },
            ],
            breadcrumbs: [
              { href: "/", text: "The Witcher 3 Atlas" },
              { href: "/items", text: "Items" },
              { href: path, text: "Fixture Sword" },
            ],
          },
        },
      },
    });
    await openApp(`/fixture-land?entity=items/fixture-sword`);
    const region = fill(en.seo.followSection, {
      text: "Fixture Land",
      section: "Regions",
      scope: heading,
    });
    await expect.element(page.getByRole("link", { name: region })).toBeVisible();
    const items = fill(en.seo.follow, { text: "Items", scope: heading });
    expectNames(region, items);
    // A full page load would lose this, and in a test take the runner's frame with it.
    const kept = Symbol.for("atlas.test.kept");
    Object.assign(window, { [kept]: true });
    await press(which === "region" ? region : items);
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    await expect
      .poll(() => location.pathname)
      .toBe(which === "region" ? "/fixture-land" : "/items");
    expect(Reflect.get(window, kept)).toBe(true);
  },
);

test("an agent reads an item's entry over the map and closes it, each name once", async () => {
  serve(CATALOG_FILES);
  const swordPath = "/items/fixture-sword";
  const { router } = await openApp(
    `/fixture-land?entity=items/fixture-sword&quest=${Q1}&sel=${CROSSING}`,
  );
  const dialog = page.getByRole("dialog", {
    name: fill(en.items.dialog, { name: "Fixture Sword" }),
  });
  await expect.element(dialog).toBeVisible();
  await expect.poll(() => location.pathname).toBe(swordPath);
  const close = fill(en.items.closeLabel, {
    heading: fill(en.items.heading, { name: "Fixture Sword" }),
  });
  await expect.element(page.getByRole("button", { name: close })).toBeVisible();
  expectNames(close, en.share.item, en.items.fit);
  const copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  await press(en.share.item);
  await expect.poll(() => copy.mock.lastCall?.[0]).toBe(location.origin + swordPath);
  expectNames();
  // LanguageSwitch replaces only the public URL, carrying this visit's state.
  router.history.replace(`/ru${swordPath}`, router.history.location.state);
  await expect.poll(() => router.state.location.maskedLocation?.publicHref).toBe(`/ru${swordPath}`);
  expect(location.pathname + location.search).toBe(`/ru${swordPath}`);
  expect(router.state.location.search).toMatchObject({ quest: Q1, sel: CROSSING });
  await press(close);
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.poll(() => location.pathname).toBe("/fixture-land");
  expect([param("quest"), param("sel")]).toEqual([Q1, CROSSING]);
  history.replaceState(history.state, "", swordPath);
  await expect.element(dialog).toBeVisible();
  expect(router.state.location.search.quest).toBeUndefined();
  expect(router.state.location.search.sel).toBeUndefined();
});

test("an agent shows an item's sources on the map from its entry", async () => {
  serve(CATALOG_FILES);
  await openApp("/fixture-land?entity=items/fixture-sword");
  await expect.element(page.getByRole("button", { name: en.items.fit })).toBeVisible();
  await press(en.items.fit);
  await expect.poll(() => param("item")).toBe("9000702");
  await expect.poll(() => location.pathname).toBe("/fixture-land");
});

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
  await press(en.progress.settings);
  const settings = page.getByRole("dialog", { name: en.progress.title });
  await expect.element(settings.getByRole("button", { name: en.save.link })).toBeVisible();
  expect(bridgeNames()).toMatchSnapshot("progress settings");
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await press(en.shortcuts.open);
  await expect.element(helpDialog()).toBeVisible();
  expect(bridgeNames()).toMatchSnapshot("shortcut list");
});

test("the bridge's names in an open quest stay the same", async () => {
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&quest=${Q1}`);
  await showTab("quests");
  await expect.element(questPanel().getByRole("button", { name: en.quests.back })).toBeVisible();
  expect(bridgeNames()).toMatchSnapshot();
});

test("an agent ranks gear, expands a slot and maps the visible items", async () => {
  await clearSaves();
  onTestFinished(clearSaves);
  await storeSave();
  serve(gearFiles());
  await openRegion("/fixture-land");
  await showTab("items");
  const { all, view, level, rarity, map } = en.items.gear;
  await expect.element(page.getByRole("button", { name: view })).toBeVisible();
  expectNames(all, view);
  await page.getByRole("button", { name: view }).hover();
  await press(view);
  await act(
    { ref: level, action: "setValue", args: [24] },
    { ref: rarity, action: "setValue", args: ["magic"] },
  );
  const more = "Show 2 more Steel swords";
  await expect.element(page.getByRole("button", { name: more })).toBeVisible();
  expectNames(all, view, level, rarity, map, more);
  await expect.element(page.getByText("+16", { exact: true })).toBeVisible();
  expect(bridgeNames()).toMatchSnapshot("gear for my level");
  const worn = "Equipped Fixture Sword (Steel sword)";
  await press(worn);
  await expect
    .element(page.getByRole("button", { name: worn, exact: true }))
    .toHaveAttribute("aria-current", "true");
  await press(fill(en.items.dialog, { name: worn }));
  await expect.element(page.getByRole("dialog", { name: "Fixture Sword" })).toBeVisible();
  expectNames("Fixture Sword");
  const equipped = onPage().find((entry) => entry.label === "Fixture Sword")!;
  await act({ ref: equipped.ref, action: "setOpen", args: [false] });
  await press(more);
  const choose = fill(en.items.browse.choose, { name: "Falcon" });
  expectNames(choose);
  await press(choose);
  await expect.poll(() => param("item")).toBe("9100002");
  await expect
    .element(page.getByRole("button", { name: choose }))
    .toHaveAttribute("aria-current", "true");
  await press(fill(en.items.dialog, { name: "Falcon" }));
  const show = fill(en.items.openLabel, { name: "Falcon" });
  await expect.element(page.getByRole("button", { name: show, exact: true })).toBeVisible();
  expectNames(show);
  await press(show);
  await expect.element(page.getByRole("region", { name: show })).toBeVisible();
  history.back();
  await expect.element(page.getByRole("button", { name: all })).toBeVisible();
  await press(all);
  await press(view);
  await press(map);
  await expect
    .poll(() => param("items"))
    .toBe("[9100000,9100001,9000702,9100002,9100003,9200000,9200001]");
});

test("the phone keeps the gear and map actions distinct", async () => {
  serve(gearFiles());
  await page.viewport(390, 844);
  await openRegion("/fixture-land");
  await showTab("items");
  await press(en.items.gear.view);
  await act({ ref: en.items.gear.level, action: "setValue", args: [24] });
  await press(en.items.gear.map);
  await expect.element(page.getByRole("heading", { name: en.items.set.shown })).toBeVisible();
  expectNames(en.items.fit, en.items.gear.mapListed);
  await press(en.items.gear.mapListed);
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
  await showTab("items");
  await page.getByRole("searchbox").hover();
  await act({ ref: en.items.browse.filter, action: "setValue", args: ["roo"] });
  await expect
    .poll(() =>
      onPage().filter(
        (entry) => entry.component === "button" && entry.label?.includes("Fixture Root"),
      ),
    )
    .toHaveLength(2);
  await press(en.items.browse.showOnMap);
  await expect.element(page.getByRole("heading", { name: en.items.set.shown })).toBeVisible();
  expectNames();
  expect(bridgeNames().filter((name) => name.includes("Fixture Root"))).toMatchSnapshot();
  await press(fill(en.items.set.details, { name: "Fixture Root (Variant 2)" }));
  await expect.element(page.getByRole("dialog", { name: "Fixture Root" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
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
  await expect.element(page.getByRole("tab", { name: en.monster.browse.tab })).toBeVisible();
  await showTab("bestiary");
  const name = "Fixture Wolf";
  const preview = fill(en.monster.full.preview, { name });
  await expect.element(page.getByRole("button", { name: preview, exact: true })).toBeVisible();
  await act({ ref: preview, action: "setOpen", args: [true] });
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
