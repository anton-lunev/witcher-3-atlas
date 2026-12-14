/// <reference types="@vitest/browser-playwright" />
// The ways outside the map and the loot tables (docs/ui.md sections 6.22 and 6.25): a diagram
// known from the start, an account reward, an item the files say nothing gives, a herb the map
// does not place, a person's carried item, a New Game+ diagram at its base diagram's places, and
// what quests hand over or put in the world (docs/data-sources.md, Quest givers).
import { openItemDetails } from "./item-map.ts";
import { Schema } from "effect";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { agent } from "../../src/agent.ts";
import { AtlasEntry, SearchFile } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { CATALOG_FILES, LOOT_REQUEST, openRegion, param, prepare } from "../agent/fixture.ts";
import { fill, serve } from "../browser.ts";
import { openApp, restoreUrl } from "../open-app.ts";
import { Q1 } from "../quests/data.ts";

const CATALOG = "data/items/catalog.eeeeeeeeeeeeeeee.json";
const ITEM_STRINGS = "data/strings/items-en.ffffffffffffffff.json";
const THREAD = "9000764";
const SADDLE = "9000767";
const HALBERD = "9000763";
const LOTUS = "9000768";
const PELT = "9000771";
const CUDGEL = "9000762";
const BANDIT = "9000760";
const NGP = "9000766";
const TOWEL = "9000780";
const LANTERN = "9000782";
const NOTE = "9000783";
const POUCH = "9000754";
const QUEST_TITLE = "9000400";
const atlas = Schema.encodeSync(AtlasEntry)(
  Schema.decodeUnknownSync(AtlasEntry)(CATALOG_FILES["/atlas.json"]),
);
const SEARCH = `/${atlas.search ?? ""}`;
const search = Schema.encodeSync(SearchFile)(
  Schema.decodeUnknownSync(SearchFile)(CATALOG_FILES[SEARCH]),
);
const STRINGS = "/data/strings/en.cccccccccccccccc.json";
const strings = CATALOG_FILES[STRINGS] as { readonly strings: Readonly<Record<string, string>> };
// The first item a placed container gives stands for the base diagram.
const baseRow = search.items.findIndex((item) => item.found.length > 0);
const baseName = strings.strings[search.items[baseRow]?.nameStringId ?? ""] ?? "";
const loot = CATALOG_FILES[LOOT_REQUEST] as {
  readonly items: ReadonlyArray<object>;
  readonly tables: ReadonlyArray<object>;
};
const guaranteed = (item: string) => ({
  item,
  quantity: { min: 1, max: 1 },
  odds: { _tag: "Guaranteed" },
});
const catalogItem = (id: string, nameStringId: string, extra: object = {}) => ({
  id,
  nameStringId,
  category: "misc",
  ...extra,
});

const FILES: Readonly<Record<string, unknown>> = {
  ...CATALOG_FILES,
  [STRINGS]: {
    ...strings,
    strings: {
      ...strings.strings,
      [BANDIT]: "Fixture Bandit",
      [NGP]: "Diagram: Fixture Thing (New Game+)",
    },
  },
  // The bandit carries the cudgel, each item given on its own; no placed herb grows the lotus.
  [LOOT_REQUEST]: {
    ...loot,
    items: [
      ...loot.items,
      { id: "fixture_cudgel", nameStringId: CUDGEL, category: "misc", quest: false },
      { id: "fixture_lotus", nameStringId: LOTUS, category: "misc", quest: false },
      { id: "fixture_pelt", nameStringId: PELT, category: "misc", quest: false },
      { id: "fixture_pouch", nameStringId: POUCH, category: "misc", quest: false },
    ],
    tables: [
      ...loot.tables,
      {
        id: `npc ${BANDIT}`,
        entries: [guaranteed("fixture_cudgel")],
        rolls: { min: 1, max: 1 },
        source: 0,
        fixed: true,
        giver: { _tag: "Creature", name: "Fixture Bandit", nameStringId: BANDIT },
      },
      {
        id: "_herb__fixture lotus",
        entries: [guaranteed("fixture_lotus")],
        rolls: { min: 1, max: 1 },
        source: 0,
        giver: { _tag: "Herb" },
      },
      // Quest 1's loot holds the pouch that quest 1 also hands over: one group says so.
      {
        id: "q001_pouch",
        entries: [guaranteed("fixture_pouch")],
        rolls: { min: 1, max: 1 },
        source: 0,
        giver: { _tag: "Quest", quest: Q1 },
      },
      // A second quest table of the pouch names no quest: its line shows beside the named link.
      {
        id: "q002_pouch",
        entries: [guaranteed("fixture_pouch")],
        rolls: { min: 1, max: 1 },
        source: 0,
        giver: { _tag: "Quest" },
      },
      // Two tables of one hound, at two chances: one line, both chances, the widest drops.
      ...[
        ["_monster__Hound_a", 25, 3],
        ["_monster__Hound_b", 35, 2],
      ].map(([id, value, min]) => ({
        id,
        entries: [
          { item: "fixture_pelt", quantity: { min: 1, max: 1 }, odds: { _tag: "Stated", value } },
        ],
        rolls: { min, max: 4 },
        source: 0,
        giver: { _tag: "Creature", name: "Fixture Hound" },
      })),
    ],
  },
  "/atlas.json": {
    ...atlas,
    itemCatalog: CATALOG,
    locales: atlas.locales.map((locale) => ({ ...locale, itemStrings: ITEM_STRINGS })),
  },
  // The New Game+ diagram is found where its base item is: the game swaps it in there.
  [SEARCH]: {
    ...search,
    items: [
      ...search.items,
      {
        nameStringId: NGP,
        category: "crafting_schematic",
        sold: [],
        found: search.items[baseRow]?.found ?? [],
        picked: [],
        ngPlusOf: baseRow,
      },
    ],
  },
  [`/${CATALOG}`]: {
    items: [
      catalogItem("fixture_cudgel", CUDGEL),
      catalogItem("Fixture Halberd", HALBERD, { notGiven: "unlootable" }),
      catalogItem("fixture_lotus", LOTUS),
      catalogItem("fixture_pelt", PELT),
      catalogItem("Fixture Saddle", SADDLE, { account: true }),
      catalogItem("Fixture Thread schematic", THREAD, {
        category: "crafting_schematic",
        known: true,
      }),
      catalogItem("Fixture Towel", TOWEL, { category: "pants", givenBy: [Q1] }),
      catalogItem("Fixture Lantern", LANTERN, { placedBy: [Q1] }),
      catalogItem("Fixture Note", NOTE, { unnamedQuest: "given" }),
      catalogItem("fixture_pouch", POUCH, { givenBy: [Q1] }),
    ],
    quests: [{ id: Q1, titleStringId: QUEST_TITLE }],
  },
  [`/${ITEM_STRINGS}`]: {
    locale: "en",
    strings: {
      [THREAD]: "Diagram: Fixture Thread",
      [SADDLE]: "Fixture Saddle",
      [HALBERD]: "Fixture Halberd",
      [LOTUS]: "Fixture Lotus",
      [PELT]: "Fixture Pelt",
      [CUDGEL]: "Fixture Cudgel",
      [TOWEL]: "Fixture Towel",
      [LANTERN]: "Fixture Lantern",
      [NOTE]: "Fixture Note",
      [POUCH]: "Fixture Pouch",
      [QUEST_TITLE]: "The Fixture Errand",
    },
  },
};

beforeEach(async () => {
  await prepare();
  serve(FILES);
});
afterEach(() => {
  restoreUrl();
});

const panel = () => page.getByRole("region", { name: en.items.browse.heading });
const openTab = async () => {
  await page.getByRole("tab", { name: en.items.browse.heading }).click();
  await expect.element(panel()).toBeVisible();
};
const catalogRow = (name: string) =>
  panel().getByRole("button", { name: fill(en.items.browse.chooseCatalog, { name }) });
const mapRow = (name: string) =>
  panel().getByRole("button", { name: fill(en.items.browse.choose, { name }) });
const viewHeading = (name: string) =>
  page.getByRole("heading", { name: fill(en.items.heading, { name }) });
const noPlace = (way: string) => `${en.items.browse.kind.noPlace} · ${way}`;

test("each row says how an item with no place is had, or that the files show nothing gives it", async () => {
  await openRegion("/fixture-land");
  await openTab();
  await expect
    .element(catalogRow("Diagram: Fixture Thread").getByText(noPlace(en.items.browse.kind.known)))
    .toBeVisible();
  await expect
    .element(catalogRow("Fixture Saddle").getByText(noPlace(en.items.browse.kind.account)))
    .toBeVisible();
  await expect
    .element(catalogRow("Fixture Lotus").getByText(noPlace(en.items.browse.kind.herb)))
    .toBeVisible();
  await expect
    .element(
      catalogRow("Fixture Cudgel").getByText(
        noPlace(fill(en.items.browse.kind.dropped_one, { formatted: "1" })),
      ),
    )
    .toBeVisible();
  await expect
    .element(
      catalogRow("Fixture Halberd").getByText(en.items.browse.kind.notGiven, { exact: true }),
    )
    .toBeVisible();
  await expect
    .element(mapRow("Diagram: Fixture Thing (New Game+)").getByText(/^New Game\+ · /u))
    .toBeVisible();
});

test("an item's view names the way: the carrier, the start, the account, the files, the herb", async () => {
  await openRegion("/fixture-land");
  await openTab();
  await openItemDetails("Fixture Cudgel", true);
  await expect.element(viewHeading("Fixture Cudgel")).toBeVisible();
  await expect.element(page.getByText(en.items.droppedBy, { exact: true })).toBeVisible();
  // A carried item has no drops per kill: the person gives each item once.
  await expect
    .element(page.getByText(`Fixture Bandit · ${en.items.dropAlways}`, { exact: true }))
    .toBeVisible();
  history.back();
  await openItemDetails("Diagram: Fixture Thread", true);
  await expect.element(page.getByText(en.items.known)).toBeVisible();
  history.back();
  await openItemDetails("Fixture Saddle", true);
  await expect.element(page.getByText(en.items.account)).toBeVisible();
  history.back();
  await openItemDetails("Fixture Halberd", true);
  await expect.element(page.getByRole("status").getByText(en.items.notGiven)).toBeVisible();
  history.back();
  await openItemDetails("Fixture Lotus", true);
  await expect.element(page.getByText(en.items.herbUnplaced)).toBeVisible();
});

test("one name's tables are one line, with each chance, and the row counts the name once", async () => {
  await openRegion("/fixture-land");
  await openTab();
  await expect
    .element(
      catalogRow("Fixture Pelt").getByText(
        noPlace(fill(en.items.browse.kind.dropped_one, { formatted: "1" })),
      ),
    )
    .toBeVisible();
  await openItemDetails("Fixture Pelt", true);
  await expect
    .element(
      page.getByText("Fixture Hound · chance 25 or 35 · 2–4 drops per kill", { exact: true }),
    )
    .toBeVisible();
  expect(page.getByRole("listitem").filter({ hasText: "Fixture Hound" }).elements()).toHaveLength(
    1,
  );
});

test("a New Game+ diagram's view says it takes the place of its base item", async () => {
  await openRegion("/fixture-land");
  await openTab();
  await openItemDetails("Diagram: Fixture Thing (New Game+)");
  await expect.element(viewHeading("Diagram: Fixture Thing (New Game+)")).toBeVisible();
  await expect.element(page.getByText(fill(en.items.ngPlus, { base: baseName }))).toBeVisible();
});

const questLink = (owner: string) =>
  fill(en.catalog.questLinkOf, {
    label: fill(en.catalog.questLink, { name: "The Fixture Errand" }),
    owner,
  });

test("a row says an item comes from a quest or turns up during one, and an unnamed quest's is quest loot", async () => {
  await openRegion("/fixture-land");
  await openTab();
  await expect
    .element(catalogRow("Fixture Towel").getByText(noPlace(en.items.browse.kind.given_one)))
    .toBeVisible();
  await expect
    .element(catalogRow("Fixture Lantern").getByText(noPlace(en.items.browse.kind.placed_one)))
    .toBeVisible();
  await expect
    .element(catalogRow("Fixture Note").getByText(noPlace(en.items.browse.kind.givenUnknown)))
    .toBeVisible();
  // Quest 1's loot holds the pouch, so its hand-over in quest 1 is not said again.
  await expect
    .element(catalogRow("Fixture Pouch").getByText(noPlace(en.items.browse.kind.questLoot)))
    .toBeVisible();
});

test("a given item's view links the quest that hands it over, and an agent opens the quest", async () => {
  await openRegion("/fixture-land");
  await openTab();
  await openItemDetails("Fixture Towel", true);
  await expect.element(viewHeading("Fixture Towel")).toBeVisible();
  await expect.element(page.getByRole("status").getByText(en.items.noPlace)).toBeVisible();
  await expect.element(page.getByText(en.items.givenIn, { exact: true })).toBeVisible();
  // The links are in the row type, indented as the creature rows (docs/ui.md section 6.22).
  const heading = viewHeading("Fixture Towel").element();
  const groupHeading = page.getByText(en.items.givenIn, { exact: true }).element();
  const link = page
    .getByRole("button", { name: questLink(en.items.givenIn), exact: true })
    .element();
  const text = document.createRange();
  text.selectNodeContents(link);
  expect(getComputedStyle(link).fontSize).toBe(getComputedStyle(heading).fontSize);
  expect(
    Math.abs(text.getBoundingClientRect().left - groupHeading.getBoundingClientRect().left - 8),
  ).toBeLessThanOrEqual(0.5);
  const given = questLink(en.items.givenIn);
  const named = agent.snapshot().filter((entry) => entry.offPage !== true && entry.label === given);
  expect(named).toHaveLength(1);
  const result = await agent.act({ steps: [{ ref: given, action: "press" }] });
  expect(result.ok, result.error?.message).toBe(true);
  await expect.poll(() => param("quest")).toBe(Q1);
});

test("a placed item's view links its quest apart, an unnamed quest's says so, and quest loot is said once", async () => {
  await openRegion("/fixture-land");
  await openTab();
  await openItemDetails("Fixture Lantern", true);
  await expect.element(page.getByText(en.items.placedIn, { exact: true })).toBeVisible();
  const placed = questLink(en.items.placedIn);
  await expect.element(page.getByRole("button", { name: placed, exact: true })).toBeVisible();
  expect(
    agent.snapshot().filter((entry) => entry.offPage !== true && entry.label === placed),
  ).toHaveLength(1);
  history.back();
  await openItemDetails("Fixture Note", true);
  await expect.element(page.getByText(en.items.givenUnknown)).toBeVisible();
  await expect.element(page.getByText(en.items.questLootUnknown)).not.toBeInTheDocument();
  await expect.element(page.getByRole("status").getByText(en.items.noPlace)).toBeVisible();
  history.back();
  await openItemDetails("Fixture Pouch", true);
  const loot = page.getByRole("button", { name: questLink(en.items.questLoot), exact: true });
  await expect.element(loot).toBeVisible();
  expect(getComputedStyle(loot.element()).fontSize).toBe(
    getComputedStyle(viewHeading("Fixture Pouch").element()).fontSize,
  );
  await expect.element(page.getByText(en.items.givenIn, { exact: true })).not.toBeInTheDocument();
  await expect.element(page.getByText(en.items.questLootUnknown)).toBeVisible();
});

test("a Gwent card's quest reward is a link in the row type, as the other ways are", async () => {
  await openApp("/fixture-land?item=9000901");
  const heading = viewHeading("Fixture Lute Card");
  await expect.element(heading).toBeVisible();
  const link = page
    .getByRole("region", { name: fill(en.items.heading, { name: "Fixture Lute Card" }) })
    .getByRole("button", { name: fill(en.catalog.questLink, { name: "The Fixture Errand" }) });
  await expect.element(link).toBeVisible();
  expect(getComputedStyle(link.element()).fontSize).toBe(
    getComputedStyle(heading.element()).fontSize,
  );
});
