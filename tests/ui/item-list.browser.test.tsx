/// <reference types="@vitest/browser-playwright" />
import { RegistryContext } from "@effect/atom-react";
import { Schema } from "effect";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { DEFAULT_LOCALE, lootAtom, stringsAtom } from "../../src/data/atlas-data.ts";
import { ITEM_DETAIL_SHARDS, itemShard } from "../../src/data/item-details.ts";
import { itemDetailsAtom } from "../../src/data/item-details-data.ts";
import { ItemDetailsFile, LootFile, type QuestId, StringsFile } from "../../src/data/schema.ts";
import { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import "../../src/index.css";
import { OpenQuest } from "../../src/quests/open-quest.ts";
import { ItemLine, ItemTipsProvider } from "../../src/ui/ItemList.tsx";
import { Q1 } from "../quests/data.ts";

const SWORD_ICON = "data/items/fixture_sword_64x128.0000000000000000.webp";
const shards = Array.from(
  { length: ITEM_DETAIL_SHARDS },
  (_, index) => `data/items/details-${index}.0000000000000000.json`,
);
const loot = Schema.decodeSync(LootFile)({
  files: [],
  tables: [],
  items: [
    {
      id: "Fixture Sword",
      nameStringId: "9000702",
      category: "steelsword",
      quality: 4,
      quest: false,
      icon: SWORD_ICON,
    },
    {
      id: "Fixture Sword schematic",
      nameStringId: "9000709",
      category: "crafting_schematic",
      quest: false,
    },
    { id: "Fixture Seal", nameStringId: "9000718", category: "misc", quest: true, questId: Q1 },
  ],
  details: shards,
  labels: {
    requiredLevel: "9000714",
    weight: "9000713",
    rarity: [{ quality: 4, nameStringId: "9000717" }],
  },
  quests: [{ id: Q1, titleStringId: "9000400" }],
});
const swordFacts = {
  typeStringId: "9000715",
  level: 12,
  weight: 3.5,
  price: 120,
  stats: [
    { attribute: "SlashingDamage", nameStringId: "9000711", min: 24, max: 30 },
    {
      attribute: "critical_hit_chance",
      nameStringId: "9000712",
      min: 0.05,
      max: 0.05,
      percent: true,
    },
  ],
  set: {
    bonuses: [
      { pieces: 3, textStringId: "9000719", params: [5, 0] },
      { pieces: 6, textStringId: "9000720", params: [200] },
    ],
    lockedStringId: "9000721",
  },
};
const detailsOf = (id: string) =>
  ({
    "Fixture Sword": { id, ...swordFacts },
    "Fixture Sword schematic": {
      id,
      typeStringId: "9000716",
      price: 40,
      stats: [],
      craft: {
        kind: "Schematic",
        crafted: {
          item: "Fixture Sword",
          nameStringId: "9000702",
          icon: SWORD_ICON,
          quality: 4,
          quantity: 1,
          facts: swordFacts,
        },
        ingredients: [{ item: "Fixture Bolt", nameStringId: "9000707", quantity: 2 }],
      },
    },
  })[id];
const strings = Schema.decodeSync(StringsFile)({
  locale: "en",
  strings: {
    "9000400": "The Fixture Errand",
    "9000702": "Fixture Sword",
    "9000707": "Fixture Bolt",
    "9000709": "Diagram: Fixture Sword",
    "9000711": "Slashing damage",
    "9000712": "Critical hit chance",
    "9000713": "Weight",
    "9000714": "Required Level",
    "9000715": "Steel Sword",
    "9000716": "Crafting Diagram",
    "9000717": "Relic",
    "9000718": "Fixture Seal",
    "9000719": "A new shield may form by $S$% for each piece. Current chance is: $S$%.",
    "9000720": "Shield damage rises by $S$%.",
    "9000721": "Upgrade the piece to unlock its bonuses.",
  },
});
const shardValues = new Map<string, Array<string>>();
for (const id of ["Fixture Sword", "Fixture Sword schematic"]) {
  const path = shards[itemShard(id, ITEM_DETAIL_SHARDS)]!;
  shardValues.set(path, [...(shardValues.get(path) ?? []), id]);
}
const registry = () =>
  AtomRegistry.make({
    initialValues: [
      [stringsAtom(DEFAULT_LOCALE), AsyncResult.success(strings), { skipInitialRun: true }],
      [lootAtom, AsyncResult.success(loot), { skipInitialRun: true }],
      ...[...shardValues].map(
        ([path, ids]) =>
          [
            itemDetailsAtom(path),
            AsyncResult.success(
              Schema.decodeUnknownSync(ItemDetailsFile)({ items: ids.map((id) => detailsOf(id)) }),
            ),
            { skipInitialRun: true },
          ] as const,
      ),
    ],
  });

const SECTION = "Always";
const lines = (opener: (quest: QuestId) => (() => void) | undefined = () => undefined) => (
  <RegistryContext.Provider value={registry()}>
    <OpenQuest value={opener}>
      <div className="w-80">
        <ItemTipsProvider>
          <ul>
            {loot.items.map((item) => (
              <ItemLine
                key={item.id}
                id={item.id}
                item={item}
                loot={loot}
                strings={strings}
                section={SECTION}
              >
                <span>×1</span>
              </ItemLine>
            ))}
          </ul>
        </ItemTipsProvider>
      </div>
    </OpenQuest>
  </RegistryContext.Provider>
);
const trigger = (name: string) =>
  page.getByRole("button", {
    name: en.catalog.itemIn.replace("{{name}}", name).replace("{{section}}", SECTION),
  });

test("an item line shows its icon at a fixed size, lazily, or an empty frame without one", async () => {
  await i18nReady;
  const view = await render(lines());
  const icon = document.querySelector(`img[src$="${SWORD_ICON}"]`);
  expect(icon?.getAttribute("alt")).toBe("");
  expect(icon?.getAttribute("loading")).toBe("lazy");
  expect([icon?.getAttribute("width"), icon?.getAttribute("height")]).toEqual(["32", "32"]);
  // The name keeps its quality colour.
  await expect
    .element(trigger("Fixture Sword").getByText("Fixture Sword"))
    .toHaveClass("text-w3-quality-relic");
  const seal = trigger("Fixture Seal").element();
  expect(seal.querySelector("img")).toBeNull();
  expect(seal.querySelector('span[aria-hidden="true"]')).not.toBeNull();
  await view.unmount();
});

test("hovering a line opens its tooltip beside the list with the item's stats; Escape closes it", async () => {
  await i18nReady;
  const view = await render(lines());
  await userEvent.hover(trigger("Fixture Sword"));
  const tip = page.getByRole("tooltip");
  await expect.element(tip.getByText("Steel Sword")).toBeVisible();
  await expect.element(tip.getByText("Relic")).toBeVisible();
  await expect.element(tip.getByText("Slashing damage")).toBeVisible();
  await expect.element(tip.getByText("24–30")).toBeVisible();
  await expect.element(tip.getByText("+5 %")).toBeVisible();
  await expect.element(tip.getByText("Required Level")).toBeVisible();
  await expect.element(tip.getByText("3.5")).toBeVisible();
  await expect.element(tip.getByText(en.catalog.price)).toBeVisible();
  // The set bonuses, each `$S$` filled in order.
  await expect.element(tip.getByText(en.catalog.setBonuses)).toBeVisible();
  await expect.element(tip.getByText("Upgrade the piece to unlock its bonuses.")).toBeVisible();
  await expect.element(tip.getByText("3 pieces")).toBeVisible();
  await expect
    .element(tip.getByText("A new shield may form by 5% for each piece. Current chance is: 0%."))
    .toBeVisible();
  await expect.element(tip.getByText("Shield damage rises by 200%.")).toBeVisible();
  // The tooltip never covers its line: it starts right of the list.
  const line = trigger("Fixture Sword").element().closest("li")!.getBoundingClientRect();
  const box = tip.element().getBoundingClientRect();
  expect(
    box.left >= line.right - 1 || box.top >= line.bottom - 1 || box.bottom <= line.top + 1,
  ).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.element(tip).not.toBeInTheDocument();
  await view.unmount();
});

test("a diagram's tooltip names what it crafts and the ingredients; focus opens it too", async () => {
  await i18nReady;
  const view = await render(lines());
  // Keyboard focus: the sword's line, then the diagram's.
  await userEvent.tab();
  await userEvent.tab();
  await expect.element(trigger("Diagram: Fixture Sword")).toHaveFocus();
  const tip = page.getByRole("tooltip");
  await expect.element(tip.getByText(en.catalog.crafts)).toBeVisible();
  await expect.element(tip.getByText("Fixture Sword", { exact: true })).toBeVisible();
  await expect.element(tip.getByText(en.catalog.ingredients)).toBeVisible();
  await expect.element(tip.getByText("Fixture Bolt")).toBeVisible();
  await view.unmount();
});

test("a quest item's line opens its quest in the journal", async () => {
  await i18nReady;
  const opened: Array<QuestId> = [];
  const view = await render(lines((quest) => () => opened.push(quest)));
  // By keyboard: the pointer the last test left on the first line opens a tooltip over the others.
  page
    .getByRole("button", { name: en.catalog.questLink.replace("{{name}}", "The Fixture Errand") })
    .element()
    .focus();
  await userEvent.keyboard("{Enter}");
  expect(opened).toEqual([Q1]);
  await view.unmount();
  // Without a journal entry the title stays text.
  const plain = await render(lines());
  await expect
    .element(page.getByText(en.catalog.questLink.replace("{{name}}", "The Fixture Errand")))
    .toBeVisible();
  expect(
    page
      .getByRole("button", { name: en.catalog.questLink.replace("{{name}}", "The Fixture Errand") })
      .query(),
  ).toBeNull();
  await plain.unmount();
});
