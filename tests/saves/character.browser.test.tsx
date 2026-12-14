// The Character panel of Progress settings, and the Items tab's save badges and Owned filter
// (docs/ui.md 6.25 and 6.26).
import { openItemDetails } from "../routes/item-map.ts";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { CHEST, LOOT_REQUEST, openRegion, prepare, SMITH } from "../agent/fixture.ts";
import { fill, quiet, requestedUrls, serve } from "../browser.ts";
import { restoreUrl } from "../open-app.ts";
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
  await quiet();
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
  await quiet();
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

test("a merchant's stock marks what the save holds, every item of a name added up", async () => {
  await storeSave();
  await openRegion(`/fixture-land?sel=${SMITH}`);
  await page.getByRole("button", { name: en.catalog.stockGroup.other }).click();
  // Two coin items share the name; the save's five and three count as one name's eight.
  const coins = fill(en.items.inInventory_other, { formatted: 8 });
  const coin = (number: number) =>
    page.getByRole("button", {
      name: marked(
        fill(en.catalog.itemInNumbered, {
          name: "Fixture Coin",
          section: en.catalog.stockGroup.other,
          number,
          total: 2,
        }),
        coins,
      ),
      exact: true,
    });
  await expect.element(coin(1)).toBeVisible();
  await expect.element(coin(2)).toBeVisible();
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
