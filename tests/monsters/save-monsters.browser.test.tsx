/// <reference types="@vitest/browser-playwright" />
// A save's bestiary on the monster card, and the item view's links to the monsters that drop it
// (docs/ui.md sections 6.22 and 6.28).
import { Schema } from "effect";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { SaveSnapshot } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { openRegion, param, prepare } from "../agent/fixture.ts";
import { fill, serve } from "../browser.ts";
import { card, openApp, restoreUrl } from "../open-app.ts";
import { clearSaves, SAVE_FILES, saveSource, snapshot, storeSave } from "../saves/save-fixture.ts";
import { FULL_ENTRY_FILES } from "./browser-fixture.ts";
import {
  BESTIARY,
  bestiaryWithDropsJson,
  DROWNER,
  dropTables,
  MONSTERS,
  monstersJson,
  PARAGRAPH_GUIDS,
  WOLF,
  WOLVES,
} from "./data.ts";

const LOOT = "/data/loot.aaaaaaaaaaaaaaaa.json";
const loot = SAVE_FILES[LOOT] as { readonly tables: ReadonlyArray<unknown> };
const WITH_DROPS = {
  ...SAVE_FILES,
  [`/${BESTIARY}`]: bestiaryWithDropsJson,
  [LOOT]: { ...loot, tables: [...loot.tables, ...dropTables] },
};

beforeEach(async () => {
  await prepare();
  await clearSaves();
  serve(SAVE_FILES);
});
afterEach(async () => {
  restoreUrl();
  await clearSaves();
});

const openWolfCard = () => openRegion(`/fixture-land?x=120&y=-40&res=0.5&sel=${WOLVES}`);
const entry = () => card().getByRole("region", { name: "Fixture Wolf" });
const openText = () =>
  card()
    .getByRole("button", { name: fill(en.monster.entryOf, { name: "Fixture Wolf" }) })
    .click();
const hidden = (count: number) =>
  card().getByText(
    fill(en.monster[`hiddenParagraphs_${count === 1 ? "one" : "other"}`], {
      number: count,
    }),
  );

const savedWith = (journal: ReadonlyArray<object>, level: number) =>
  saveSource({
    snapshot: Schema.decodeUnknownSync(SaveSnapshot)({
      ...Schema.encodeSync(SaveSnapshot)(snapshot),
      player: { ...snapshot.player, level },
      journal,
    }),
  });

test("the preview and full entry mark an oil the save holds", async () => {
  serve(FULL_ENTRY_FILES);
  await storeSave(
    saveSource({
      snapshot: Schema.decodeSync(SaveSnapshot)({
        ...Schema.encodeSync(SaveSnapshot)(snapshot),
        inventory: { items: [], equipped: [], stash: [{ item: "fixture_oil", quantity: 1 }] },
      }),
    }),
  );
  await openRegion("/fixture-land");
  await page.getByRole("tab", { name: en.monster.browse.tab }).click();
  await page.getByRole("combobox", { name: en.monster.browse.weakness }).click();
  const option = page.getByRole("option", { name: "Beast Oil", exact: true });
  await expect.element(option).toHaveAccessibleDescription(en.items.inStash);
  await option.click();
  const name = "Fixture Wolf";
  const preview = fill(en.monster.full.preview, { name });
  await page.getByRole("button", { name: preview }).click();
  await expect
    .element(page.getByRole("dialog", { name: preview }).getByText(en.items.inStash))
    .toBeVisible();
  await page.getByRole("button", { name: fill(en.monster.full.openPreview, { name }) }).click();
  const oil = page.getByRole("button", {
    name: fill(en.monster.full.oilOf, { name, oil: "Beast Oil" }),
  });
  await expect.element(oil).toHaveAccessibleDescription(en.items.inStash);
});

test("without a save the card shows the base level and the first paragraph only", async () => {
  await openWolfCard();
  await expect.element(entry().getByText(fill(en.monster.level, { level: "5–7" }))).toBeVisible();
  expect(
    entry()
      .getByText(/with enemy upscaling/u)
      .query(),
  ).toBeNull();
  expect(entry().getByText(en.monster.known).query()).toBeNull();
  await openText();
  await expect.element(card().getByText("Wolves hunt in packs.")).toBeVisible();
  await expect.element(hidden(2)).toBeVisible();
  expect(card().getByText("They fear fire.").query()).toBeNull();
});

test("an unread journal leaves the first paragraph and the player's upscaled level", async () => {
  const { journal: _, ...rest } = savedWith([], 6).snapshot!;
  await storeSave(
    saveSource({ snapshot: { ...rest, unread: [{ part: "journal", reason: "damaged" }] } }),
  );
  await openWolfCard();
  await expect
    .element(entry().getByText(fill(en.monster.levelUpscaled, { level: "5–7", upscaled: "6–7" })))
    .toBeVisible();
  expect(entry().getByText(en.monster.known).query()).toBeNull();
  await openText();
  await expect.element(card().getByText("Wolves hunt in packs.")).toBeVisible();
  await expect.element(hidden(2)).toBeVisible();
});

test("with a save the card shows the paragraphs it unlocked, its known line and the upscaled level", async () => {
  const [, second = "", third = ""] = PARAGRAPH_GUIDS;
  await storeSave(
    savedWith(
      [
        { guid: WOLF, parent: "BE570000-00000000-00000000-000000FF", status: "active" },
        { guid: second, parent: WOLF, status: "active" },
        { guid: third, parent: WOLF, status: "inactive" },
      ],
      6,
    ),
  );
  await openWolfCard();
  // Level 5 to 7 against a level 6 player: upscaling raises the weakest to 6.
  await expect
    .element(entry().getByText(fill(en.monster.levelUpscaled, { level: "5–7", upscaled: "6–7" })))
    .toBeVisible();
  await expect.element(entry().getByText(en.monster.known)).toBeVisible();
  await openText();
  await expect.element(card().getByText("They fear fire.")).toBeVisible();
  // The first paragraph is one this save has not unlocked.
  expect(card().getByText("Wolves hunt in packs.").query()).toBeNull();
  await expect.element(hidden(2)).toBeVisible();
  // Spoilers still reveal the rest for the visit.
  await card()
    .getByRole("button", { name: fill(en.monster.spoilersOf, { name: "Fixture Wolf" }) })
    .click();
  await expect.element(card().getByText("Wolves hunt in packs.")).toBeVisible();
  await expect
    .element(card().getByText("The pack's leader is the fixture's secret."))
    .toBeVisible();
});

test("the monster view and the Bestiary tab read the same save as the card", async () => {
  const [, second = ""] = PARAGRAPH_GUIDS;
  await storeSave(
    savedWith(
      [
        { guid: WOLF, parent: "BE570000-00000000-00000000-000000FF", status: "active" },
        { guid: second, parent: WOLF, status: "active" },
      ],
      30,
    ),
  );
  await openApp(`/fixture-land?x=120&y=-40&res=0.5&monster=${WOLF}`);
  const view = page.getByRole("region", {
    name: fill(en.monster.view.heading, { name: "Fixture Wolf" }),
  });
  await expect.element(view.getByText(/; 30 with enemy upscaling$/u)).toBeVisible();
  await expect.element(view.getByText(en.monster.known)).toBeVisible();
  await expect.element(view.getByText("They fear fire.")).toBeVisible();
  expect(view.getByText("Wolves hunt in packs.").query()).toBeNull();
  const details = fill(en.monster.view.detailsOf, { name: "Fixture Wolf" });
  await view.getByRole("button", { name: fill(en.monster.spoilersOf, { name: details }) }).click();
  await expect.element(view.getByText("Wolves hunt in packs.")).toBeVisible();
  await view
    .getByRole("button", {
      name: fill(en.monster.view.close, {
        heading: fill(en.monster.view.heading, { name: "Fixture Wolf" }),
      }),
    })
    .click();
  await page.getByRole("tab", { name: en.monster.browse.tab }).click();
  const library = page.getByRole("region", { name: en.monster.browse.library });
  const known = library.getByRole("checkbox", { name: en.monster.browse.known });
  await expect.element(known).toBeEnabled();
  await known.click();
  await expect
    .element(
      library.getByRole("button", {
        name: fill(en.monster.browse.choose, { name: "Fixture Wolf" }),
      }),
    )
    .toBeVisible();
  expect(
    library
      .getByRole("button", { name: fill(en.monster.browse.choose, { name: "FixtureDrowner" }) })
      .query(),
  ).toBeNull();
});

test("a save whose player is above the monster raises it to the player's level", async () => {
  await storeSave(savedWith([{ guid: PARAGRAPH_GUIDS[0], parent: WOLF, status: "active" }], 30));
  await openWolfCard();
  await expect
    .element(entry().getByText(fill(en.monster.levelUpscaled, { level: "5–7", upscaled: 30 })))
    .toBeVisible();
  // The wolf's own entry is not in this journal, so the save does not know it.
  expect(entry().getByText(en.monster.known).query()).toBeNull();
});

test("a save whose player is below the monster shows the base level alone, and one that unlocked no paragraph shows none", async () => {
  await storeSave(savedWith([], 4));
  await openWolfCard();
  await expect.element(entry().getByText(fill(en.monster.level, { level: "5–7" }))).toBeVisible();
  await openText();
  await expect.element(hidden(3)).toBeVisible();
  for (const paragraph of [
    "Wolves hunt in packs.",
    "They fear fire.",
    "The pack's leader is the fixture's secret.",
  ]) {
    await expect.element(card().getByText(paragraph)).not.toBeInTheDocument();
  }
});

test("an item's Dropped by links each placed monster to its view, and Back returns to the item", async () => {
  serve({
    ...WITH_DROPS,
    // The drowner is placed nowhere, so its name is text, not a link.
    [`/${BESTIARY}`]: {
      ...bestiaryWithDropsJson,
      entries: bestiaryWithDropsJson.entries.map((each) =>
        each.id === DROWNER ? { ...each, regions: [] } : each,
      ),
    },
  });
  const { router } = await openApp("/fixture-land?x=-100&y=-150&res=0.5&item=9000702");
  const panel = page.getByRole("region", {
    name: fill(en.items.heading, { name: "Fixture Sword" }),
  });
  await expect.element(panel.getByText(en.items.droppedByMonsters)).toBeVisible();
  const wolf = panel.getByRole("button", {
    name: fill(en.items.monsterShow, { name: "Fixture Wolf" }),
  });
  await expect.element(wolf).toBeVisible();
  await expect.element(panel.getByText("FixtureDrowner", { exact: true })).toBeVisible();
  expect(
    panel
      .getByRole("button", { name: fill(en.items.monsterShow, { name: "FixtureDrowner" }) })
      .query(),
  ).toBeNull();
  // Only the drowner's templates may leave it out, so only its row says so.
  expect(panel.getByText(en.items.monsterUncertain).all()).toHaveLength(1);
  await wolf.click();
  await expect.poll(() => param("monster")).toBe(WOLF);
  expect(param("item")).toBeNull();
  await expect
    .element(
      page.getByRole("heading", { name: fill(en.monster.view.heading, { name: "Fixture Wolf" }) }),
    )
    .toBeVisible();
  router.history.back();
  await expect.poll(() => param("item")).toBe("9000702");
  expect(param("monster")).toBeNull();
  await expect.element(panel.getByText(en.items.droppedByMonsters)).toBeVisible();
});

test("a monster placed only in another region still links to its view", async () => {
  serve({
    ...WITH_DROPS,
    [`/${BESTIARY}`]: {
      ...bestiaryWithDropsJson,
      entries: bestiaryWithDropsJson.entries.map((each) =>
        each.id === DROWNER ? { ...each, regions: [{ region: "other-land", spawns: 1 }] } : each,
      ),
    },
    [`/data/regions/fixture-land/${MONSTERS}`]: {
      ...monstersJson,
      spawns: monstersJson.spawns.filter(({ id }) => id === WOLVES),
    },
  });
  await openApp("/fixture-land?x=-100&y=-150&res=0.5&item=9000702");
  const drowner = page.getByRole("button", {
    name: fill(en.items.monsterShow, { name: "FixtureDrowner" }),
  });
  await expect.element(drowner).toBeVisible();
  await drowner.click();
  await expect.poll(() => param("monster")).toBe(DROWNER);
  await expect.element(page.getByText(en.monster.view.noneHere)).toBeVisible();
  await expect.element(page.getByRole("link", { name: "Other Land, 1 spawn site" })).toBeVisible();
});
