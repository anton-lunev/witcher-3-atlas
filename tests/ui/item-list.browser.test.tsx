/// <reference types="@vitest/browser-playwright" />
import { RegistryContext } from "@effect/atom-react";
import { Schema } from "effect";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { agent } from "../../src/agent.ts";
import { DEFAULT_LOCALE, lootAtom, stringsAtom } from "../../src/data/atlas-data.ts";
import { ITEM_DETAIL_SHARDS, itemShard } from "../../src/data/item-details.ts";
import { itemDetailsAtom } from "../../src/data/item-details-data.ts";
import { lootIndex } from "../../src/data/loot-contents.ts";
import {
  ItemDetailsFile,
  LootEntry,
  LootFile,
  type QuestId,
  SaveSnapshot,
  type StringId,
  StringsFile,
} from "../../src/data/schema.ts";
import i18n, { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
import "../../src/index.css";
import { AutoLevelCard } from "../../src/items/AutoLevelMark.tsx";
import { OpenItem } from "../../src/items/open-item.ts";
import type { SaveSource } from "../../src/saves/progress.ts";
import { saveChoiceAtom, saveSourceAtom } from "../../src/saves/save-store.ts";
import { saveSource, snapshot } from "../saves/save-fixture.ts";
import { OpenQuest } from "../../src/quests/open-quest.ts";
import { Entries } from "../../src/ui/LootEntries.tsx";
import { ItemLine, ItemTip, ItemTipsProvider, lineContexts } from "../../src/ui/ItemList.tsx";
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
    { id: "Fixture Armor", nameStringId: "9000722", category: "armor", quest: false },
    { id: "Fixture Gloves", nameStringId: "9000723", category: "gloves", quest: false },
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
  category: "steelsword",
  statParts: [
    {
      attribute: "critical_hit_chance",
      nameStringId: "9000712",
      base: { min: 0.05, max: 0.05 },
      mult: { min: 1, max: 1 },
    },
  ],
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
const armorStat = { attribute: "armor", nameStringId: "9000724" };
const detailsOf = (id: string) =>
  ({
    fixture_sword: {
      id,
      category: "steelsword",
      stats: [
        { attribute: "SlashingDamage", nameStringId: "9000711", min: 20, max: 20 },
        {
          attribute: "bleeding_chance",
          nameStringId: "9000725",
          min: 0.15,
          max: 0.15,
          percent: true,
        },
      ],
    },
    "Fixture Sword": { id, ...swordFacts },
    // Its level is drawn from 30–34 in the world; a merchant's copy takes the player's.
    "Fixture Armor": {
      id,
      level: 30,
      levelMax: 34,
      scaling: { where: "merchants", ...armorStat },
      stats: [{ ...armorStat, min: 150, max: 170 }],
    },
    "Fixture Gloves": { id, scaling: { where: "everywhere", ...armorStat }, stats: [] },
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
    "9000722": "Fixture Armor",
    "9000723": "Fixture Gloves",
    "9000724": "Armor",
    "9000725": "Chance to bleed",
  },
});
const shardValues = new Map<string, Array<string>>();
for (const id of [
  "fixture_sword",
  "Fixture Sword",
  "Fixture Sword schematic",
  "Fixture Armor",
  "Fixture Gloves",
]) {
  const path = shards[itemShard(id, ITEM_DETAIL_SHARDS)]!;
  shardValues.set(path, [...(shardValues.get(path) ?? []), id]);
}
const registry = (
  compare = false,
  labels = strings,
  source: SaveSource | undefined = compare ? saveSource() : undefined,
) =>
  AtomRegistry.make({
    initialValues: [
      [saveSourceAtom, AsyncResult.success(source), { skipInitialRun: true }],
      [stringsAtom(DEFAULT_LOCALE), AsyncResult.success(labels), { skipInitialRun: true }],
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

beforeEach(async () => {
  await i18nReady;
});

const SECTION = "Always";
const lines = (
  opener: (quest: QuestId) => (() => void) | undefined = () => undefined,
  stock = false,
  openItem?: (name: StringId) => void,
  store = registry(),
) => (
  <RegistryContext.Provider value={store}>
    <OpenItem value={openItem}>
      <OpenQuest value={opener}>
        <div data-testid="outside" className="h-8" />
        <div className="w-80">
          <ItemTipsProvider stock={stock}>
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
    </OpenItem>
  </RegistryContext.Provider>
);
// A pointer left resting on a line would open that line's popover over a keyboard one.
const pointerAway = () => userEvent.hover(page.getByTestId("outside"));
const trigger = (name: string) =>
  page.getByRole("button", {
    name: en.catalog.itemIn.replace("{{name}}", name).replace("{{section}}", SECTION),
  });

test("the tooltip compares shared stats, new bonuses and a lost equipped bonus", async () => {
  const store = registry(true);
  const unmount = store.mount(saveSourceAtom);
  await render(lines(undefined, false, undefined, store));
  await userEvent.hover(trigger("Fixture Sword"));
  const tip = page.getByRole("dialog", { name: "Fixture Sword" });
  await expect.element(tip.getByText("+4 to +10")).toBeVisible();
  await expect
    .element(tip.getByText("+10 %", { exact: true }).last())
    .toHaveClass("text-w3-quality-set");
  await expect.element(tip.getByText("Chance to bleed")).toBeVisible();
  await expect.element(tip.getByText("−15 %")).toHaveClass("text-w3-loss");
  unmount();
});

test.each([
  ["en", "Resistance to bludgeoning damage"],
  ["ru", "Сопротивление дробящему урону"],
] as const)(
  "a diagram aligns every crafted value and difference in %s",
  async (language, longest) => {
    await page.viewport(1440, 900);
    await i18n.changeLanguage(language);
    const store = registry(
      true,
      Schema.decodeSync(StringsFile)({
        locale: language,
        strings: { ...strings.strings, "9000712": longest },
      }),
    );
    const unmount = store.mount(saveSourceAtom);
    try {
      await render(lines(undefined, false, undefined, store));
      await trigger("Diagram: Fixture Sword").hover();
      const tip = page.getByRole("dialog", { name: "Diagram: Fixture Sword" });
      const label = tip.getByText(longest);
      await expect.element(label).toBeVisible();
      await document.fonts.ready;
      const list = label.element().closest("dl")!;
      const rows = Array.from(list.children);
      const rightEdges = (cells: Element[]) => {
        const edges = cells.map((cell) => {
          const range = document.createRange();
          range.selectNodeContents(cell);
          return range.getBoundingClientRect().right;
        });
        expect(Math.max(...edges) - Math.min(...edges)).toBeLessThanOrEqual(0.5);
      };
      const values = rows.map((row) => row.querySelector("dd")!);
      const differences = Array.from(list.querySelectorAll("dd + dd"));
      expect(values).toHaveLength(6);
      expect(differences).toHaveLength(3);
      expect(values[0]).toHaveTextContent(language === "en" ? "24 to 30" : "24…30");
      expect(tip.element().textContent).toContain(
        language === "en"
          ? "Damage is one value from 24 to 30"
          : "Урон — одно значение от 24 до 30",
      );
      expect(values[1]).toHaveTextContent("+10 %");
      expect(values[2]).toHaveTextContent("—");
      expect(differences[1]).toHaveTextContent("+10 %");
      expect(differences[2]).toHaveTextContent("−15 %");
      rightEdges(values);
      rightEdges(differences);
      const range = document.createRange();
      range.selectNodeContents(label.element());
      expect(range.getClientRects()).toHaveLength(1);
    } finally {
      unmount();
      await i18n.changeLanguage("en");
    }
  },
);

test("an item line shows its icon at a fixed size, lazily, or an empty frame without one", async () => {
  await render(lines());
  const icon = document.querySelector(`img[src$="${SWORD_ICON}"]`);
  expect(icon?.getAttribute("alt")).toBe("");
  expect(icon?.getAttribute("loading")).toBe("lazy");
  expect([icon?.getAttribute("width"), icon?.getAttribute("height")]).toEqual(["32", "32"]);
  // The name keeps its quality colour.
  const sword = trigger("Fixture Sword").getByText("Fixture Sword").element();
  expect(getComputedStyle(sword).color).toBe("rgb(202, 97, 12)");
  const seal = trigger("Fixture Seal").element();
  expect(getComputedStyle(seal).transitionProperty).toContain("background-color");
  expect(seal.querySelector("img")).toBeNull();
  expect(seal.querySelector('span[aria-hidden="true"]')).not.toBeNull();
});

test("hovering a line opens its popover beside the list with the item's stats; Escape closes it", async () => {
  await render(lines());
  await userEvent.hover(trigger("Fixture Sword"));
  const tip = page.getByRole("dialog", { name: "Fixture Sword" });
  await expect.element(tip.getByText("Steel Sword")).toBeVisible();
  await expect.element(tip.getByText("Relic")).toBeVisible();
  await expect.element(tip.getByText("Slashing damage")).toBeVisible();
  await expect.element(tip.getByText("24 to 30")).toBeVisible();
  await expect
    .element(tip.getByText("Damage is one value from 24 to 30; the game shows it ±10 %."))
    .toBeVisible();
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
  // Hovering leaves focus where it was.
  expect(tip.element().contains(document.activeElement)).toBe(false);
  // The popover never covers its line: it starts right of the list.
  const line = trigger("Fixture Sword").element().closest("li")!.getBoundingClientRect();
  const box = tip.element().getBoundingClientRect();
  expect(box.width).toBe(18 * parseFloat(getComputedStyle(document.documentElement).fontSize));
  expect(
    box.left >= line.right - 1 || box.top >= line.bottom - 1 || box.bottom <= line.top + 1,
  ).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.element(tip).not.toBeInTheDocument();
});

test("a diagram's popover names what it crafts and the ingredients; Enter opens it, focus alone does not", async () => {
  await render(lines());
  await pointerAway();
  // Keyboard focus: the sword's line, then the diagram's.
  await userEvent.tab();
  await userEvent.tab();
  await expect.element(trigger("Diagram: Fixture Sword")).toHaveFocus();
  expect(page.getByRole("dialog").query()).toBeNull();
  await userEvent.keyboard("{Enter}");
  const tip = page.getByRole("dialog", { name: "Diagram: Fixture Sword" });
  await expect.element(tip.getByText(en.catalog.crafts)).toBeVisible();
  await expect.element(tip.getByText("Fixture Sword", { exact: true })).toBeVisible();
  await expect.element(tip.getByText(en.catalog.ingredients)).toBeVisible();
  await expect.element(tip.getByText("Fixture Bolt")).toBeVisible();
  await expect.element(tip.getByRole("region", { name: en.catalog.itemDetails })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(tip).not.toBeInTheDocument();
  await expect.element(trigger("Diagram: Fixture Sword")).toHaveFocus();
});

test("a line's Where to get it and a diagram's craft lines open the item view and close the popover", async () => {
  const opened: Array<StringId> = [];
  await render(lines(undefined, false, (name) => opened.push(name)));
  await pointerAway();
  await trigger("Fixture Sword").click();
  const sword = page.getByRole("dialog", { name: "Fixture Sword" });
  await sword.getByRole("button", { name: "Where to get Fixture Sword" }).click();
  await expect.element(sword).not.toBeInTheDocument();
  await trigger("Diagram: Fixture Sword").click();
  const diagram = page.getByRole("dialog", { name: "Diagram: Fixture Sword" });
  await expect
    .element(diagram.getByRole("button", { name: "Where to get Fixture Bolt" }))
    .toBeVisible();
  for (const action of diagram.getByRole("button").elements()) {
    expect(action.getBoundingClientRect().height, action.textContent).toBeGreaterThanOrEqual(24);
  }
  await diagram.getByRole("button", { name: "Where to get Fixture Bolt" }).click();
  await expect.element(diagram).not.toBeInTheDocument();
  await trigger("Diagram: Fixture Sword").click();
  await page
    .getByRole("dialog", { name: "Diagram: Fixture Sword" })
    .getByRole("button", { name: "Where to get Fixture Sword" })
    .click();
  expect(opened).toEqual(["9000702", "9000707", "9000702"]);
});

test("an agent presses a diagram's crafted line by its own name", async () => {
  const opened: Array<StringId> = [];
  await render(lines(undefined, false, (name) => opened.push(name)));
  const act = async (ref: string) => {
    const result = await agent.act({ steps: [{ ref, action: "press" }] });
    expect(result.ok, result.error?.message).toBe(true);
  };
  await act(
    en.catalog.itemIn.replace("{{name}}", "Diagram: Fixture Sword").replace("{{section}}", SECTION),
  );
  await expect.element(page.getByRole("dialog", { name: "Diagram: Fixture Sword" })).toBeVisible();
  await act(en.items.openLabel.replace("{{name}}", "Fixture Bolt"));
  expect(opened).toEqual(["9000707"]);
});

test("in a short window a popover opened by keyboard scrolls with the arrows, Page keys, Home and End", async () => {
  await page.viewport(414, 260);
  await render(lines());
  await pointerAway();
  trigger("Fixture Sword").element().focus();
  await userEvent.keyboard("{Enter}");
  const box = page
    .getByRole("dialog", { name: "Fixture Sword" })
    .getByRole("region", { name: en.catalog.itemDetails });
  await expect.element(box).toHaveFocus();
  const scroll = box.element();
  expect(scroll.scrollHeight).toBeGreaterThan(scroll.clientHeight);
  const end = scroll.scrollHeight - scroll.clientHeight;
  await userEvent.keyboard("{ArrowDown}");
  await expect.poll(() => scroll.scrollTop).toBeGreaterThan(0);
  await userEvent.keyboard("{End}");
  await expect.poll(() => scroll.scrollTop).toBeGreaterThanOrEqual(end - 1);
  await userEvent.keyboard("{Home}");
  await expect.poll(() => scroll.scrollTop).toBe(0);
  await userEvent.keyboard("{PageDown}");
  await expect.poll(() => scroll.scrollTop).toBeGreaterThan(0);
  await userEvent.keyboard("{PageUp}");
  await expect.poll(() => scroll.scrollTop).toBe(0);
  await userEvent.keyboard("{Escape}");
  await expect.element(box).not.toBeInTheDocument();
  await expect.element(trigger("Fixture Sword")).toHaveFocus();
  await page.viewport(414, 896);
});

test("a level-drawn item shows its ranges, and in a merchant's stock that it scales with level", async () => {
  const level = (min: number, max: number) =>
    en.catalog.range.replace("{{min}}", String(min)).replace("{{max}}", String(max));
  const found = await render(lines());
  await pointerAway();
  trigger("Fixture Armor").element().focus();
  await userEvent.keyboard("{Enter}");
  const tip = page.getByRole("dialog", { name: "Fixture Armor" });
  await expect.element(tip.getByText(level(150, 170))).toBeVisible();
  await expect.element(tip.getByText(level(30, 34))).toBeVisible();
  expect(tip.getByText(en.catalog.scalesWithLevel).query()).toBeNull();
  // The auto-level sentence (docs/ui.md 6.25.2): found, held to its levels.
  const range = en.items.autoLevel.explainRange.replace("{{from}}", "30").replace("{{to}}", "34");
  await expect.element(tip.getByText(range)).toBeVisible();
  await userEvent.keyboard("{Escape}");
  // A stat the player's level sets has no number anywhere.
  trigger("Fixture Gloves").element().focus();
  await userEvent.keyboard("{Enter}");
  const gloves = page.getByRole("dialog", { name: "Fixture Gloves" });
  await expect.element(gloves.getByText("Armor")).toBeVisible();
  await expect.element(gloves.getByText(en.catalog.scalesWithLevel).nth(1)).toBeVisible();
  await expect.element(gloves.getByText(en.items.autoLevel.explainEverywhere)).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await found.unmount();
  await render(lines(undefined, true));
  await pointerAway();
  trigger("Fixture Armor").element().focus();
  await userEvent.keyboard("{Enter}");
  const sold = page.getByRole("dialog", { name: "Fixture Armor" });
  await expect.element(sold.getByText("Required Level")).toBeVisible();
  await expect.element(sold.getByText(en.catalog.scalesWithLevel).nth(1)).toBeVisible();
  expect(sold.getByText(level(150, 170)).query()).toBeNull();
  expect(sold.getByText(level(30, 34)).query()).toBeNull();
  await expect.element(sold.getByText(en.items.autoLevel.explainBought)).toBeVisible();
  await userEvent.keyboard("{Escape}");
});

test.each([0, 1])(
  "the item or diagram at index %i shows its own level or the merged row's span",
  async (index) => {
    const levels = (span?: { level: number; levelMax: number }) => (
      <RegistryContext.Provider value={registry()}>
        <ItemTip id={loot.items[index]!.id} secondary {...(span ? { span } : {})} />
      </RegistryContext.Provider>
    );
    const own = await render(levels());
    await expect.element(page.getByText("Required Level")).toBeVisible();
    await expect.element(page.getByText("12", { exact: true })).toBeVisible();
    await own.unmount();
    await render(levels({ level: 10, levelMax: 14 }));
    const range = en.catalog.range.replace("{{min}}", "10").replace("{{max}}", "14");
    await expect.element(page.getByText(range, { exact: true })).toBeVisible();
  },
);

test("a quest item's line opens its quest in the journal", async () => {
  const opened: Array<QuestId> = [];
  const questList = await render(lines((quest) => () => opened.push(quest)));
  // By keyboard: the pointer the last test left on a line may open a popover over the others.
  // The link names its item, so two items of one quest each keep a link of their own.
  const link = en.catalog.questLinkOf
    .replace("{{label}}", en.catalog.questLink.replace("{{name}}", "The Fixture Errand"))
    .replace("{{owner}}", "Fixture Seal");
  page.getByRole("button", { name: link }).element().focus();
  await userEvent.keyboard("{Enter}");
  expect(opened).toEqual([Q1]);
  await questList.unmount();
  // Without a journal entry the title stays text.
  await render(lines());
  await expect
    .element(page.getByText(en.catalog.questLink.replace("{{name}}", "The Fixture Errand")))
    .toBeVisible();
  expect(page.getByRole("button", { name: link }).query()).toBeNull();
});

test("a long list shows its first ten entries and a +N more button that shows the rest in place", async () => {
  const entry = Schema.decodeSync(LootEntry)({
    item: "Fixture Seal",
    quantity: { min: 1, max: 1 },
    odds: { _tag: "Pool" },
  });
  const entries = Array.from({ length: 13 }, () => entry);
  await render(
    <RegistryContext.Provider value={registry()}>
      <ItemTipsProvider>
        <Entries
          entries={entries}
          items={lootIndex(loot).items}
          loot={loot}
          strings={strings}
          section={SECTION}
          contexts={undefined}
        />
      </ItemTipsProvider>
    </RegistryContext.Provider>,
  );
  const rows = () => document.querySelectorAll("li").length;
  const more = page.getByRole("button", {
    name: en.catalog.moreEntriesIn_other
      .replace("{{formatted}}", "3")
      .replace("{{section}}", SECTION),
  });
  await expect.element(more).toHaveTextContent("+3 more");
  expect(rows()).toBe(11);
  await more.click();
  await expect.element(more).not.toBeInTheDocument();
  expect(rows()).toBe(13);
});

test("an item with no name shows the game's word for its kind, numbered when two share it, and a diagram loses its untranslated suffix", async () => {
  const nameless = Schema.decodeSync(LootFile)({
    files: [],
    tables: [],
    items: [
      { id: "Guard Armor 1", kindStringId: "9000725", category: "armor", quest: false },
      { id: "Guard Armor 2", kindStringId: "9000725", category: "armor", quest: false },
      { id: "Odd Stamp", category: "other", quest: false },
      { id: "Fixture Diagram", nameStringId: "9000726", category: "misc", quest: false },
    ],
  });
  const own = Schema.decodeSync(StringsFile)({
    locale: "en",
    strings: { "9000725": "Chest Armor", "9000726": "Trousers diagram - untranslated" },
  });
  const ids = nameless.items.map((item) => item.id);
  const byId = new Map(nameless.items.map((item) => [item.id, item]));
  const contexts = lineContexts([{ section: SECTION, ids }], byId, own)[0] ?? [];
  await render(
    <RegistryContext.Provider value={registry()}>
      <ItemTipsProvider>
        <ul>
          {nameless.items.map((item, at) => (
            <ItemLine
              key={item.id}
              id={item.id}
              item={item}
              loot={nameless}
              strings={own}
              section={SECTION}
              context={contexts[at]}
            />
          ))}
        </ul>
      </ItemTipsProvider>
    </RegistryContext.Provider>,
  );
  const numbered = (number: number) =>
    en.catalog.itemInNumbered
      .replace("{{name}}", "Chest Armor")
      .replace("{{number}}", String(number))
      .replace("{{total}}", "2")
      .replace("{{section}}", SECTION);
  await expect.element(page.getByRole("button", { name: numbered(1) })).toBeVisible();
  await expect.element(page.getByRole("button", { name: numbered(2) })).toBeVisible();
  await expect.element(trigger(en.catalog.itemFallback)).toBeVisible();
  await expect.element(trigger("Trousers diagram")).toBeVisible();
  expect(document.body.textContent).not.toMatch(/Guard Armor|Odd Stamp|untranslated/u);
});

// The sword equipped and a spare, twelve bolts, and the diagram learned (docs/ui.md 6.25).
const holding = saveSource({
  snapshot: Schema.decodeSync(SaveSnapshot)({
    ...Schema.encodeSync(SaveSnapshot)(snapshot),
    inventory: {
      items: [
        { item: "Fixture Sword", quantity: 2 },
        { item: "Fixture Bolt", quantity: 12 },
      ],
      equipped: [{ slot: "steelSword", item: "Fixture Sword", abilities: [] }],
      stash: [],
    },
    knownRecipes: ["Fixture Sword schematic"],
  }),
});
const withOwned = (label: string, owned: string) =>
  en.items.withOwned.replace("{{label}}", label).replace("{{owned}}", owned);
const lineName = (name: string) =>
  en.catalog.itemIn.replace("{{name}}", name).replace("{{section}}", SECTION);
const inInventory = (count: number) =>
  en.items.inInventory_other.replace("{{formatted}}", String(count));

test("a line marks what the save holds or has learned, in its text and its name", async () => {
  const store = registry(false, strings, holding);
  const unmount = store.mount(saveSourceAtom);
  await render(lines(undefined, false, () => {}, store));
  const sword = page.getByRole("button", {
    name: withOwned(lineName("Fixture Sword"), `${en.items.equipped} · ${inInventory(2)}`),
    exact: true,
  });
  await expect.element(sword).toBeVisible();
  // In the quest colour, as the Items tab's rows.
  await expect
    .element(sword.getByText(`${en.items.equipped} · ${inInventory(2)}`))
    .toHaveClass("text-w3-quest");
  const diagram = page.getByRole("button", {
    name: withOwned(lineName("Diagram: Fixture Sword"), en.items.learned),
    exact: true,
  });
  await expect.element(diagram).toBeVisible();
  // An item the save lacks keeps its plain name.
  await expect
    .element(page.getByRole("button", { name: lineName("Fixture Seal"), exact: true }))
    .toBeVisible();
  // The diagram's card: learned under its name, and the bolts it needs counted in the inventory.
  await pointerAway();
  await diagram.click();
  const tip = page.getByRole("dialog", { name: "Diagram: Fixture Sword" });
  await expect
    .element(tip.getByText(en.items.inYourSave.replace("{{owned}}", en.items.learned)))
    .toBeVisible();
  await expect.element(tip.getByText(inInventory(12))).toBeVisible();
  await expect
    .element(
      tip.getByRole("button", {
        name: en.items.openLabel.replace("{{name}}", "Fixture Bolt"),
        exact: true,
      }),
    )
    .toHaveAccessibleDescription(inInventory(12));
  await expect
    .element(tip.getByText(`${en.items.equipped} · ${inInventory(2)}`, { exact: true }))
    .toBeVisible();
  await userEvent.keyboard("{Escape}");
  unmount();
});

test("Russian ownership marks fit a narrow row and the diagram's card", async () => {
  await page.viewport(360, 740);
  const store = registry(false, strings, holding);
  const unmount = store.mount(saveSourceAtom);
  try {
    await i18n.changeLanguage("ru");
    await render(lines(undefined, false, undefined, store));
    const inventory = ru.items.inInventory_few.replace("{{formatted}}", "2");
    const mark = `${ru.items.equipped} · ${inventory}`;
    const sword = page.getByRole("button", { name: /Fixture Sword/u }).filter({ hasText: mark });
    await expect.element(sword).toBeVisible();
    await pointerAway();
    await page.getByRole("button", { name: /Diagram: Fixture Sword/u }).click();
    const tip = page.getByRole("dialog", { name: "Diagram: Fixture Sword" });
    await expect
      .element(tip.getByText(ru.items.inYourSave.replace("{{owned}}", ru.items.learned)))
      .toBeVisible();
    await expect.element(tip.getByText(mark, { exact: true })).toBeVisible();
    await document.fonts.ready;
    for (const node of [sword.element(), tip.element(), tip.getByRole("region").element()]) {
      expect(node.scrollWidth).toBeLessThanOrEqual(node.clientWidth);
    }
  } finally {
    unmount();
    await i18n.changeLanguage("en");
    await page.viewport(1920, 1080);
  }
});

test("Manual marks only and the save's own inventory show no marks", async () => {
  const store = registry(false, strings, holding);
  store.set(saveChoiceAtom, { mode: "manual" });
  const unmount = store.mount(saveSourceAtom);
  const manual = await render(lines(undefined, false, undefined, store));
  await expect.element(trigger("Fixture Sword")).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: lineName("Fixture Sword"), exact: true }))
    .toBeVisible();
  expect(page.getByText(en.items.learned).query()).toBeNull();
  await manual.unmount();
  store.set(saveChoiceAtom, { mode: "latest" });
  await render(
    <RegistryContext.Provider value={store}>
      <ItemTipsProvider owned={false}>
        <ul>
          <ItemLine
            id={loot.items[0]!.id}
            item={loot.items[0]}
            loot={loot}
            strings={strings}
            section={SECTION}
          />
        </ul>
      </ItemTipsProvider>
    </RegistryContext.Provider>,
  );
  await expect
    .element(page.getByRole("button", { name: lineName("Fixture Sword"), exact: true }))
    .toBeVisible();
  expect(page.getByText(en.items.equipped).query()).toBeNull();
  unmount();
  localStorage.removeItem("atlas.saveChoice");
});

test("a single found level reads as one number alongside the buying rule", async () => {
  await render(
    <AutoLevelCard
      detail={{ level: 30, scaling: { where: "merchants" }, stats: [] }}
      stock={false}
    />,
  );
  await expect
    .element(page.getByText(en.items.autoLevel.explainSingle.replace("{{level}}", "30")))
    .toBeVisible();
});

test("the card uses the definition's bounds even with a wider or missing list range", async () => {
  const item = loot.items.find((entry) => entry.id === "Fixture Armor")!;
  for (const span of [{ level: 1, levelMax: 50 }, {}]) {
    const view = await render(
      <RegistryContext.Provider value={registry()}>
        <ItemTip id={item.id} item={item} strings={strings} span={span} secondary />
      </RegistryContext.Provider>,
    );
    const range = en.items.autoLevel.explainRange.replace("{{from}}", "30").replace("{{to}}", "34");
    await expect.element(page.getByText(range)).toBeVisible();
    await view.unmount();
  }
});

test.each([
  ["en", 1440, 900],
  ["ru", 1440, 900],
  ["en", 390, 844],
  ["ru", 390, 844],
] as const)(
  "a long stock line keeps the framed icon in the row in %s at %i px",
  async (language, width, height) => {
    await page.viewport(width, height);
    await i18n.changeLanguage(language);
    const name =
      language === "en"
        ? "Fixture Greaves of the Northern Kingdoms and the Isles"
        : "Поножи из Северных королевств и с островов Скеллиге";
    const labels = Schema.decodeSync(StringsFile)({
      locale: language,
      strings: { "9000722": name },
    });
    const armor = loot.items.find((item) => item.id === "Fixture Armor")!;
    try {
      await render(
        <RegistryContext.Provider value={registry()}>
          <div className="w-80">
            <ItemTipsProvider stock>
              <ul>
                {[armor, { ...armor, scales: "range" as const }].map((item) => (
                  <ItemLine
                    key={item.scales ?? "plain"}
                    id={item.id}
                    item={item}
                    loot={loot}
                    strings={labels}
                    section={item.scales ?? "plain"}
                  />
                ))}
              </ul>
            </ItemTipsProvider>
          </div>
        </RegistryContext.Provider>,
      );
      await document.fonts.ready;
      const [plain, marked] = page.getByRole("listitem").elements();
      const box = (el: Element) => el.getBoundingClientRect();
      const icon = marked!.querySelector("svg")!;
      expect(box(marked!).height).toBe(box(plain!).height);
      expect(box(icon).width).toBeGreaterThan(0);
      expect(box(icon.parentElement!).right).toBeLessThanOrEqual(box(marked!).right);
    } finally {
      await i18n.changeLanguage("en");
      await page.viewport(1920, 1080);
    }
  },
);
