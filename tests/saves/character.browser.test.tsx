// The Character panel of Progress settings, and the Items tab's save badges and Owned filter
// (docs/ui.md 6.25 and 6.26).
import { openItemDetails } from "../routes/item-map.ts";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { CHEST, LOOT_REQUEST, openRegion, prepare, SMITH } from "../agent/fixture.ts";
import { fill, settled, requestedUrls, serve } from "../browser.ts";
import { card, field, openApp, openGroup, restoreUrl } from "../open-app.ts";
import { Schema } from "effect";
import { SaveSnapshot } from "../../src/data/schema.ts";
import {
  CATALOG,
  clearSaves,
  holdFile,
  SAVE_FILES,
  saveSource,
  snapshot,
  storeSave,
} from "./save-fixture.ts";

let served: ReturnType<typeof serve>;
beforeEach(async () => {
  await prepare();
  served = serve(SAVE_FILES);
});
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await clearSaves();
  await page.viewport(1920, 1080);
});

const dialog = () => page.getByRole("dialog", { name: en.progress.title });
const character = () => dialog().getByRole("button", { name: en.save.character, exact: true });
const line = (name: string, section: string) =>
  dialog().getByRole("button", { name: fill(en.catalog.itemIn, { name, section }), exact: true });
const group = (name: string, where: string, count: number) =>
  dialog().getByRole("button", {
    name: fill(count === 1 ? en.save.groupLabel_one : en.save.groupLabel_other, {
      group: name,
      where,
      formatted: count,
    }),
    exact: true,
  });
const catalogAsked = () => requestedUrls(served).includes(`/${CATALOG}`);

const openCharacter = async () => {
  await storeSave();
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await page.getByRole("button", { name: en.progress.settings }).click();
  await expect.element(character()).toBeVisible();
  await settled();
  expect(catalogAsked()).toBe(false);
  await character().click();
};

test("the panel lays out the equipped gear in its slots, from the catalogue loaded on opening", async () => {
  await openCharacter();
  await expect.element(line("Fixture Sword", en.save.slotSteelSword)).toBeVisible();
  expect(catalogAsked()).toBe(true);
  // Crafted gear the loot file lacks still has its name and quality from the catalogue.
  const armour = line("Fixture Armour", en.save.slotArmor);
  await expect.element(armour).toBeVisible();
  expect(getComputedStyle(armour.getByText("Fixture Armour").element()).color).toBe(
    "rgb(1, 183, 1)",
  );
  // An item the atlas doesn't know shows by its game name; an empty slot says so.
  const equipped = dialog().getByRole("region", { name: en.save.equipped });
  await expect.element(equipped.getByText("mystery_saddle")).toBeVisible();
  await expect.element(equipped.getByText(en.save.slotGloves)).toBeVisible();
  expect(equipped.getByText(en.save.emptySlot).elements().length).toBe(21);
  // The popover reads the catalogue's item too.
  await armour.click();
  await expect.element(page.getByRole("dialog", { name: "Fixture Armour" })).toBeVisible();
});

test("the inventory and the stash list their items by category, rows of one name added up", async () => {
  await openCharacter();
  const inventory = en.save.inventory;
  const misc = en.items.browse.categoryName.misc;
  await expect.element(group(en.items.browse.categoryName.steelsword, inventory, 1)).toBeVisible();
  await expect.element(group(en.items.browse.categoryName.armor, inventory, 1)).toBeVisible();
  // The coin and the unknown item; the nameless scabbard is left out, as the game's inventory does.
  await group(misc, inventory, 2).click();
  const coin = line("Fixture Coin", fill(en.save.groupIn, { group: misc, where: inventory }));
  await expect.element(coin).toHaveTextContent("Fixture Coin8");
  const section = dialog().getByRole("region", { name: inventory });
  await expect.element(section.getByText("mystery_thing")).toBeVisible();
  await expect.element(section.getByText("fixture_scabbard")).not.toBeInTheDocument();
  const stash = en.save.stash;
  const herbs = en.items.browse.categoryName.alchemy_ingredient;
  await group(herbs, stash, 1).click();
  await expect
    .element(line("Fixture Root", fill(en.save.groupIn, { group: herbs, where: stash })))
    .toHaveTextContent("Fixture Root4");
});

test("Manual marks only hides the panel", async () => {
  localStorage.setItem("atlas.saveChoice", JSON.stringify({ mode: "manual" }));
  await storeSave();
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await page.getByRole("button", { name: en.progress.settings }).click();
  await expect.element(dialog()).toBeVisible();
  await expect
    .element(dialog().getByRole("combobox", { name: en.save.picker }))
    .toHaveTextContent(en.save.manualOnly);
  await settled();
  await expect.element(character()).not.toBeInTheDocument();
});

const itemRow = (name: string) =>
  page.getByRole("button", { name: fill(en.items.browse.choose, { name }), exact: true });
const owned = () => page.getByRole("checkbox", { name: en.items.owned });
const openItemsWithSave = async () => {
  await storeSave();
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await page.getByRole("tab", { name: en.items.browse.tab }).click();
};

test("an unread inventory says unknown in Character and on items, even with a learned recipe", async () => {
  const { inventory: _, ...rest } = Schema.encodeSync(SaveSnapshot)(snapshot);
  await storeSave(
    saveSource({
      snapshot: Schema.decodeSync(SaveSnapshot)({
        ...rest,
        knownRecipes: ["fixture_coin"],
        unread: [{ part: "inventory", reason: "damaged" }],
      }),
    }),
  );
  await openRegion("/fixture-land");
  await page.getByRole("button", { name: en.progress.settings }).click();
  await character().click();
  await expect.element(dialog().getByText("Inventory unknown", { exact: true })).toBeVisible();
  await expect.element(dialog().getByText(en.save.emptySlot)).not.toBeInTheDocument();
  await dialog().getByRole("button", { name: en.progress.closeLabel, exact: true }).click();
  await page.getByRole("tab", { name: en.items.browse.tab }).click();
  await expect.element(itemRow("Fixture Sword")).toHaveAccessibleDescription("Inventory unknown");
  await expect
    .element(itemRow("Fixture Coin"))
    .toHaveAccessibleDescription("Inventory unknown · Learned");
  await expect.element(owned()).not.toBeInTheDocument();
});

test("an unread recipe list preserves inventory badges and suspends the combined Owned filter", async () => {
  await openItemsWithSave();
  await owned().click();
  await expect.element(itemRow("Fixture Moss")).not.toBeInTheDocument();
  await storeSave(
    saveSource({
      syncedAt: 2,
      snapshot: { ...snapshot, unread: [{ part: "recipes", reason: "damaged" }] },
    }),
  );
  await expect.element(page.getByText(en.save.recipesUnknown)).toBeVisible();
  await expect.element(itemRow("Fixture Moss")).toBeVisible();
  await expect.element(itemRow("Fixture Root")).toHaveAccessibleDescription(en.items.inStash);
  await expect.element(owned()).not.toBeInTheDocument();
});

test("the Items tab badges what the save holds, and Owned lists only those items", async () => {
  await openItemsWithSave();
  await expect
    .element(itemRow("Fixture Sword"))
    .toHaveAccessibleDescription(`${en.items.equipped} · ${en.items.inInventory_one}`);
  await expect
    .element(itemRow("Fixture Coin"))
    .toHaveAccessibleDescription(fill(en.items.inInventory_other, { formatted: 8 }));
  await expect.element(itemRow("Fixture Root")).toHaveAccessibleDescription(en.items.inStash);
  await expect.element(itemRow("Fixture Moss")).not.toHaveAccessibleDescription(/./u);
  await owned().click();
  // The equipped armour has no place on the map, so it lists as a catalogue row.
  await expect
    .element(page.getByText(fill(en.items.browse.count_other, { formatted: 4 })))
    .toBeVisible();
  await expect
    .element(
      page.getByRole("button", {
        name: fill(en.items.browse.chooseCatalog, { name: "Fixture Armour" }),
      }),
    )
    .toHaveAccessibleDescription(`${en.items.equipped} · ${en.items.inInventory_one}`);
  await expect.element(itemRow("Fixture Root")).toHaveAccessibleDescription(en.items.inStash);
  await expect.element(itemRow("Fixture Moss")).not.toBeInTheDocument();
});

test("a merged catalogue row includes the second ID's inventory and opens their shared view", async () => {
  const strings = "/data/strings/en.cccccccccccccccc.json";
  const catalog = SAVE_FILES[`/${CATALOG}`] as { items: object[] };
  serve({
    ...SAVE_FILES,
    [strings]: {
      locale: "en",
      strings: {
        ...(SAVE_FILES[strings] as { strings: object }).strings,
        "9000709": "Fixture Armour",
      },
    },
    [`/${CATALOG}`]: {
      ...catalog,
      items: [
        ...catalog.items,
        { id: "other_armour", nameStringId: "9000709", category: "armor", quality: 5 },
      ],
    },
  });
  await openItemsWithSave();
  const armour = page.getByRole("button", {
    name: fill(en.items.browse.chooseCatalog, { name: "Fixture Armour" }),
    exact: true,
  });
  await expect
    .element(armour)
    .toHaveAccessibleDescription(`${en.items.equipped} · ${en.items.inInventory_one}`);
  await owned().click();
  await openItemDetails("Fixture Armour", true);
  await expect.poll(() => new URL(location.href).searchParams.get("item")).toBe("9000709");
  await expect
    .element(
      page.getByRole("heading", { name: fill(en.items.heading, { name: "Fixture Armour" }) }),
    )
    .toBeVisible();
  await expect
    .element(page.getByText(fill(en.items.inYourSave, { owned: equippedOnce }), { exact: true }))
    .toBeVisible();
});

test("the herb filter and selected plant show the stash", async () => {
  await storeSave();
  await openRegion("/fixture-land?sel=fixture-land/W3Herb/fixture_root/-90/-100/-3");
  await expect
    .element(card().getByText(fill(en.items.inYourSave, { owned: en.items.inStash })))
    .toBeVisible();
  await openGroup(en.catalog.herbs);
  const label = fill(en.catalog.herbFilter, { name: "Fixture Root" });
  await expect
    .element(
      page
        .getByRole("button", { name: marked(label, en.items.inStash), exact: true })
        .getByText(en.items.inStash),
    )
    .toBeVisible();
});

test("a set's note marks the items the place gives", async () => {
  await storeSave();
  const items = encodeURIComponent(JSON.stringify([9000702, 9000703]));
  await openApp(`/fixture-land?items=${items}&sel=${CHEST}`);
  const note = fill(en.items.set.note.found, { item: "Fixture Sword" });
  await expect
    .element(card().getByText(`${note} · ${equippedOnce}`, { exact: true }))
    .toBeVisible();
});

test("search marks a grouped item and updates when the save changes", async () => {
  await storeSave();
  await openRegion("/fixture-land");
  await field().fill("Fixture Coin");
  const item = page.getByRole("option", { name: /^Fixture Coin,/u });
  await expect
    .element(item)
    .toHaveAccessibleDescription(fill(en.items.inInventory_other, { formatted: 8 }));
  await storeSave(
    saveSource({
      snapshot: { ...snapshot, inventory: { ...snapshot.inventory!, items: [] } },
      syncedAt: 2,
    }),
  );
  await expect.element(item).not.toHaveAccessibleDescription(/./u);
  await expect.element(item).toBeVisible();
});

test("a catalogue item's diagram shows Learned by ID", async () => {
  const path = `/${CATALOG}`;
  const catalog = SAVE_FILES[path] as { items: { id: string }[] };
  serve({
    ...SAVE_FILES,
    [path]: {
      ...catalog,
      items: [
        ...catalog.items.map((item) =>
          item.id === "fixture_armor" ? { ...item, craftedBy: ["fixture_map"] } : item,
        ),
        { id: "fixture_map", nameStringId: "9000703", category: "crafting_schematic" },
      ],
    },
  });
  await storeSave(
    saveSource({
      snapshot: Schema.decodeSync(SaveSnapshot)({
        ...Schema.encodeSync(SaveSnapshot)(snapshot),
        knownRecipes: ["fixture_map"],
      }),
    }),
  );
  await openApp("/fixture-land?item=9000710");
  const label = fill(en.items.craftedFromItem, { name: "Fixture Map" });
  await expect
    .element(
      page
        .getByRole("button", { name: marked(label, en.items.learned), exact: true })
        .getByText(en.items.learned),
    )
    .toBeVisible();
});

test("Owned waits for the loot file instead of listing every item", async () => {
  const answer = holdFile(served, LOOT_REQUEST);
  await openItemsWithSave();
  await owned().click();
  await expect.element(page.getByText(en.items.ownedLoading)).toBeVisible();
  await expect.element(itemRow("Fixture Moss")).not.toBeInTheDocument();
  answer(new Response(JSON.stringify(SAVE_FILES[LOOT_REQUEST])));
  await expect
    .element(page.getByText(fill(en.items.browse.count_other, { formatted: 4 })))
    .toBeVisible();
});

test("a loot file that fails turns Owned off and says why", async () => {
  vi.restoreAllMocks();
  serve(SAVE_FILES, { [LOOT_REQUEST]: 500 });
  await openItemsWithSave();
  await expect.element(owned()).toBeDisabled();
  await expect.element(owned()).toHaveAccessibleDescription(en.items.ownedFailed);
  expect(getComputedStyle(page.getByText(en.items.owned).element()).color).toBe(
    "rgb(235, 227, 217)",
  );
  await expect.element(itemRow("Fixture Moss")).toBeVisible();
});

test("without a save the Items tab has no badges and no Owned filter", async () => {
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await page.getByRole("tab", { name: en.items.browse.tab }).click();
  await expect.element(itemRow("Fixture Sword")).toBeVisible();
  await expect.element(owned()).not.toBeInTheDocument();
  await expect.element(itemRow("Fixture Sword")).not.toHaveAccessibleDescription(/./u);
});

const equippedOnce = `${en.items.equipped} · ${en.items.inInventory_one}`;
const marked = (label: string, owned: string) => fill(en.items.withOwned, { label, owned });

test("a place's contents mark what the save holds", async () => {
  await storeSave();
  await openRegion(`/fixture-land?sel=${encodeURIComponent(CHEST)}`);
  const sword = page.getByRole("button", {
    name: marked(
      fill(en.catalog.itemIn, { name: "Fixture Sword", section: en.catalog.always }),
      equippedOnce,
    ),
    exact: true,
  });
  await expect.element(sword).toBeVisible();
  await expect.element(sword.getByText(equippedOnce)).toBeVisible();
  // The letter the save lacks keeps its plain name.
  await expect
    .element(
      page.getByRole("button", {
        name: fill(en.catalog.itemIn, { name: "Fixture Letter", section: en.catalog.always }),
        exact: true,
      }),
    )
    .toBeVisible();
});

test("a merchant's stock counts stacks of one ID without marking its namesake", async () => {
  await storeSave();
  await openRegion(`/fixture-land?sel=${SMITH}`);
  await page.getByRole("button", { name: en.catalog.stockGroup.other }).click();
  const coin = (number: number) =>
    fill(en.catalog.itemInNumbered, {
      name: "Fixture Coin",
      section: en.catalog.stockGroup.other,
      number,
      total: 2,
    });
  const coins = fill(en.items.inInventory_other, { formatted: 8 });
  await expect
    .element(page.getByRole("button", { name: marked(coin(1), coins), exact: true }))
    .toBeVisible();
  const other = page.getByRole("button", { name: coin(2), exact: true });
  await expect.element(other).toBeVisible();
  await other.click();
  const tip = page.getByRole("dialog", { name: "Fixture Coin" });
  await expect.element(tip).toBeVisible();
  await expect.element(tip).not.toHaveTextContent(coins);
});

test("switching to manual marks suspends Owned and restores unowned rows", async () => {
  await openItemsWithSave();
  await owned().click();
  await expect.element(itemRow("Fixture Moss")).not.toBeInTheDocument();
  await page.getByRole("tab", { name: en.filters.heading }).click();
  await page.getByRole("combobox", { name: en.save.pickerCompact }).click();
  await page.getByRole("option", { name: en.save.manualOnly }).click();
  await page.getByRole("tab", { name: en.items.browse.tab }).click();
  await expect.element(owned()).not.toBeInTheDocument();
  await expect.element(itemRow("Fixture Moss")).toBeVisible();
  await expect.element(itemRow("Fixture Sword")).not.toHaveAccessibleDescription(/./u);
});

test("a learned recipe reads Learned in the Items tab, and Owned shows for a save without inventory", async () => {
  const { inventory: _, ...rest } = Schema.encodeSync(SaveSnapshot)(snapshot);
  await storeSave(
    saveSource({
      snapshot: Schema.decodeSync(SaveSnapshot)({ ...rest, knownRecipes: ["fixture_map"] }),
    }),
  );
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await page.getByRole("tab", { name: en.items.browse.tab }).click();
  await expect.element(itemRow("Fixture Map")).toHaveAccessibleDescription(en.items.learned);
  await expect.element(itemRow("Fixture Sword")).not.toHaveAccessibleDescription(/./u);
  await owned().click();
  await expect
    .element(page.getByText(fill(en.items.browse.count_one, { formatted: 1 })))
    .toBeVisible();
  await expect.element(itemRow("Fixture Map")).toBeVisible();
});

test("the item view says what the save holds", async () => {
  await openItemsWithSave();
  await openItemDetails("Fixture Sword");
  await expect
    .element(page.getByText(fill(en.items.inYourSave, { owned: equippedOnce }), { exact: true }))
    .toBeVisible();
});

test("the shown items' list says what the save holds", async () => {
  await openItemsWithSave();
  await owned().click();
  await page.getByRole("button", { name: en.items.browse.showOnMap }).click();
  await expect
    .element(
      page.getByRole("button", { name: fill(en.items.set.choose, { name: "Fixture Sword" }) }),
    )
    .toHaveAccessibleDescription(equippedOnce);
  await expect
    .element(
      page.getByRole("button", { name: fill(en.items.set.choose, { name: "Fixture Root" }) }),
    )
    .toHaveAccessibleDescription(en.items.inStash);
});

test("Manual marks only shows no marks on a place's contents", async () => {
  localStorage.setItem("atlas.saveChoice", JSON.stringify({ mode: "manual" }));
  await storeSave();
  await openRegion(`/fixture-land?sel=${encodeURIComponent(CHEST)}`);
  await expect
    .element(
      page.getByRole("button", {
        name: fill(en.catalog.itemIn, { name: "Fixture Sword", section: en.catalog.always }),
        exact: true,
      }),
    )
    .toBeVisible();
  await expect.element(page.getByText(equippedOnce)).not.toBeInTheDocument();
  localStorage.removeItem("atlas.saveChoice");
});
