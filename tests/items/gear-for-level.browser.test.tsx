import { AtomRegistry } from "effect/reactivity";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { ITEM_DETAIL_SHARDS, itemShard } from "../../src/data/item-details.ts";
import i18n from "../../src/i18n/i18n.ts";
import { saveChoiceAtom } from "../../src/saves/save-store.ts";
import { LOOT_REQUEST, param, prepare } from "../agent/fixture.ts";
import { requestedUrls, serve } from "../browser.ts";
import { counted, openApp, restoreUrl } from "../open-app.ts";
import { choose, openTab, panel, watchItemMap } from "../routes/item-map.ts";
import {
  CATALOG,
  clearSaves,
  holdFile,
  saveSource,
  snapshot,
  storeSave,
} from "../saves/save-fixture.ts";
import { compareSave, gearFiles, generated } from "./gear-fixture.ts";

let itemMap: ReturnType<typeof watchItemMap>;
beforeEach(prepare);
beforeEach(() => {
  itemMap = watchItemMap();
});
afterEach(async () => {
  restoreUrl();
  await clearSaves();
  if (i18n.language !== "en") await i18n.changeLanguage("en");
});

const button = (name: string) => panel().getByRole("button", { name, exact: true });
const level = () => panel().getByRole("textbox", { name: "Your level" });
const row = (name: string) => button(`Show locations for ${name}`);
const card = (name: string) => page.getByRole("dialog", { name, exact: true });
const openView = async (name: string) => {
  await row(name).hover();
  await card(name)
    .getByRole("button", { name: "Where to get " + name })
    .click();
};
const names = () =>
  panel()
    .getByRole("button", { name: /^Show locations for / })
    .elements()
    .map((el) => el.getAttribute("aria-label")?.slice("Show locations for ".length));
const more = "Show 2 more Steel swords";
const focusGain = {
  attribute: "focus_gain",
  nameStringId: "9300008",
  percent: true,
  min: 0.1,
  max: 0.1,
};
const map = "Show all on the map";
const open = async (files: Readonly<Record<string, unknown>> = gearFiles(), filter = "") => {
  const requests = serve(files);
  const searches = () => requestedUrls(requests).filter((url) => url.startsWith("/data/search."));
  const registry = AtomRegistry.make();
  await openApp("/fixture-land", registry);
  await expect.element(counted()).toBeVisible();
  expect(searches()).toHaveLength(0);
  await openTab();
  if (filter) await panel().getByRole("searchbox").fill(filter);
  await button("Gear for my level").click();
  expect(searches()).toHaveLength(1);
  return registry;
};

test("switching views keeps the filters and level, and the empty panel accepts keyboard input", async () => {
  await open(gearFiles(), "Moss");
  await expect.element(panel().getByText("Enter your level to see gear for it.")).toBeVisible();
  expect(names()).toEqual([]);
  await userEvent.keyboard("{Tab}");
  await expect.element(level()).toHaveFocus();
  await level().fill("24");
  await userEvent.keyboard("{Tab}");
  await expect.element(panel().getByRole("combobox", { name: "Rarity" })).toHaveFocus();
  await userEvent.keyboard("{Tab}");
  await expect.element(button(map)).toHaveFocus();
  await button("All items").click();
  await expect.element(panel().getByRole("searchbox")).toHaveValue("Moss");
  await button("Gear for my level").click();
  await expect.element(level()).toHaveValue("24");
});

test("ranked groups show stats, sources and empty slots, with a separate rarity choice", async () => {
  await open();
  await level().fill("24");
  await expect.element(panel().getByText("Items for levels 22–26")).toBeVisible();
  expect(
    panel()
      .getByRole("heading")
      .elements()
      .slice(0, 6)
      .map((el) => el.textContent),
  ).toEqual([
    "Steel swords",
    "Silver swords",
    "Crossbows",
    "Chest armor — light",
    "Chest armor — medium",
    "Chest armor — heavy",
  ]);
  expect(names()).toEqual(["Sentinel", "North Wind", "Fixture Sword", "Moonlight"]);
  expect(panel().getByText("Compared with your equipped gear").query()).toBeNull();
  expect(row("North Wind").element().textContent).not.toContain("recipe");
  await expect.element(panel().getByText("None at levels 22–26 on the map.").first()).toBeVisible();
  await expect
    .element(row("Moonlight").getByText("Level 21–24 · Damage 312 to 340 · 1 place"))
    .toBeVisible();
  await choose("Rarity", "Magic and better");
  await expect
    .element(row("Scout's Jacket").getByText("Level 22 · Armor 135 · 1 place"))
    .toBeVisible();
});

test("the map gets the visible IDs, and Back from an item preserves expanded groups", async () => {
  await open();
  await level().fill("24");
  await button(map).click();
  await expect.poll(() => param("items")).toBe("[9100000,9100001,9000702,9200000]");
  history.back();
  await button(more).click();
  expect(names()).toEqual([
    "Sentinel",
    "North Wind",
    "Fixture Sword",
    "Falcon",
    "River Guard",
    "Moonlight",
  ]);
  await openView("Falcon");
  await expect.poll(() => param("item")).toBe("9100002");
  history.back();
  await expect.element(level()).toHaveValue("24");
  await expect.element(row("River Guard")).toBeVisible();
  await button(map).click();
  await expect.poll(() => param("items")).toBe("[9100000,9100001,9000702,9100002,9100003,9200000]");
});

test("an expanded list over the map limit explains why it cannot be shown", async () => {
  await open(gearFiles(undefined, 95));
  await level().fill("24");
  await button("Show 97 more Steel swords").click();
  await expect.element(button(map)).toHaveAttribute("aria-disabled", "true");
  await expect.element(button(map)).toHaveAccessibleDescription(/up to 100 items.*101/);
});

const save = (value: number) =>
  storeSave(
    saveSource({
      label: { ...saveSource().label, modified: value },
      snapshot: { ...snapshot, player: { ...snapshot.player!, level: value } },
    }),
  );
test("a new save resets a typed level, and manual mode clears only a save-provided level", async () => {
  await save(24);
  const registry = await open();
  await expect.element(level()).toHaveValue("24");
  await level().fill("26");
  registry.set(saveChoiceAtom, { mode: "manual" });
  await expect.element(level()).toHaveValue("26");
  registry.set(saveChoiceAtom, { mode: "latest" });
  await expect.element(level()).toHaveValue("26");
  await save(31);
  await expect.element(level()).toHaveValue("31");
  registry.set(saveChoiceAtom, { mode: "manual" });
  await expect.element(level()).toHaveValue("");
});

test("a save outside the player level range respects the field bounds", async () => {
  await save(105);
  await open();
  await expect.element(level()).toHaveValue("100");
  await expect.element(panel().getByText("Items for levels 98–100")).toBeVisible();
});

const note = "Not better than your equipped Fixture Sword";
test("the saved copy sets gains, losses and ranges until manual mode", async () => {
  await compareSave();
  const registry = await open(gearFiles(generated));
  await choose("Rarity", "Magic and better");
  const heading = panel().getByText("Compared with your equipped gear");
  await expect.element(heading).toBeVisible();
  await expect.element(panel().getByText("Damage 179–219", { exact: true })).toBeVisible();
  await expect.element(panel().getByText("Silver Blade")).toBeVisible();
  await expect.element(panel().getByText("Fixture Armour", { exact: true })).toBeVisible();
  await expect.element(row("Sentinel").getByText("+48")).toHaveClass("text-w3-quality-set");
  await expect.element(row("Scout's Jacket").getByText("−12")).toHaveClass("text-w3-loss");
  await expect.element(row("Moonlight").getByText("+20 to +48")).toBeVisible();
  await expect
    .element(row("Scout's Jacket").getByText("Not better than your equipped Fixture Armour"))
    .toBeVisible();
  await level().fill("25");
  await level().fill("24");
  registry.set(saveChoiceAtom, { mode: "manual" });
  await expect.element(heading).not.toBeInTheDocument();
  await expect.element(row("Sentinel")).toBeVisible();
  expect(row("Sentinel").element().textContent).not.toContain("+48");
  expect(row("Scout's Jacket").element().textContent).not.toContain("−12");
});

test("a generated equipped sword dims a roll whose low end cannot improve on it", async () => {
  await compareSave(false, 25);
  await open(gearFiles(generated));
  await button(more).click();
  await expect.element(row("Falcon").getByText(note)).toBeVisible();
  await expect.element(row("Falcon")).toHaveAccessibleDescription(/−8 to \+17/);
  expect(Number(getComputedStyle(row("Falcon").element()).opacity)).toBeLessThan(1);
});

test("crossbows compare attack power even though a multiplier has no ordinary stat line", async () => {
  await compareSave();
  await open(gearFiles(generated));
  await level().fill("29");
  await expect.element(panel().getByText("Attack power ×2", { exact: true })).toBeVisible();
  await expect.element(row("School Crossbow").getByText("+0.25")).toBeVisible();
});

const bounded = {
  ...generated,
  autogen: { ...generated.autogen, where: "range", levelMin: 10, levelMax: 22, levelBonus: 1 },
} as const;
test.each([
  ["found", generated, "+24"],
  ["found", bounded, "+16"],
  ["sold", bounded, "+24 to +40"],
  ["both", bounded, "+16 to +40"],
] as const)(
  "the item view matches a scaling sword's sources (%s) at the chosen level",
  async (source, sword, difference) => {
    await compareSave();
    await open(gearFiles(sword, 0, source));
    await button(more).click();
    await expect.element(row("Fixture Sword").getByText(difference, { exact: true })).toBeVisible();
    await row("Fixture Sword").hover();
    const tip = card("Fixture Sword");
    await expect.element(tip.getByText(difference, { exact: true })).toBeVisible();
    expect(tip.element().textContent).not.toContain("Scales with level");
    await tip.getByRole("button", { name: "Where to get Fixture Sword" }).click();
    const view = page.getByRole("region", { name: "Where to get Fixture Sword" });
    await expect.element(view.getByText(difference, { exact: true })).toBeVisible();
  },
);

test("the item view compares the chosen sword to the saved copy", async () => {
  await compareSave();
  await open(gearFiles(generated));
  await openView("Sentinel");
  await expect.element(page.getByText("Variant 1", { exact: true })).toBeVisible();
  await expect.element(page.getByText("Variant 2", { exact: true })).toBeVisible();
  await expect.element(page.getByText("Slashing damage", { exact: true }).first()).toBeVisible();
  await expect
    .element(
      page.getByRole("region", { name: "Where to get Sentinel" }).getByText("+48", { exact: true }),
    )
    .toBeVisible();
});

test("an unknown saved ability leaves its slot undimmed and other slots comparable", async () => {
  await compareSave(true);
  await open();
  await button(more).click();
  await expect.element(row("Moonlight").getByText("+20 to +48")).toBeVisible();
  expect(panel().getByText(note).query()).toBeNull();
  expect(row("Falcon").element().textContent).not.toMatch(/[+−]/);
  expect(getComputedStyle(row("Falcon").element()).opacity).toBe("1");
});

test("an older snapshot keeps badges without assuming the equipped copy has no extra abilities", async () => {
  const inventory = snapshot.inventory!;
  await storeSave(
    saveSource({
      snapshot: {
        ...snapshot,
        player: { ...snapshot.player!, level: 24 },
        inventory: {
          ...inventory,
          equipped: inventory.equipped.map(({ slot, item }) => ({ slot, item })),
        },
      },
    }),
  );
  await open();
  await button(more).click();
  await expect.element(row("Fixture Sword").getByText("Equipped · In inventory")).toBeVisible();
  await expect.element(panel().getByText("Fixture Armour", { exact: true })).toBeVisible();
  expect(panel().getByText(note).query()).toBeNull();
  expect(row("Sentinel").element().textContent).not.toContain("+16");
});

test("a fixed equipped sword dims equal and weaker swords only, and keeps badges", async () => {
  await save(24);
  await open();
  await choose("Rarity", "Magic and better");
  await button(more).click();
  await expect.element(row("Fixture Sword").getByText("Equipped · In inventory")).toBeVisible();
  await expect.element(row("Fixture Sword").getByText(note)).toBeVisible();
  await expect.element(row("Falcon").getByText(note)).toBeVisible();
  await expect.element(row("Sentinel").getByText(note)).not.toBeInTheDocument();
  await expect.element(row("Moonlight").getByText(note)).not.toBeInTheDocument();
  expect(Number(getComputedStyle(row("River Guard").element()).opacity)).toBeLessThan(1);
});

test("a fractional sword tied on displayed damage dims with a zero difference", async () => {
  await save(24);
  await open(gearFiles({ stat: "SlashingDamage", fixed: { min: 231.4, max: 231.4 } }));
  const copy = row("Fixture Sword");
  await expect.element(copy).toHaveAccessibleDescription(/Damage 208–254 0/);
  expect(copy.element()).toHaveClass("opacity-80");
});

test("seed zero resolves a sword's damage in the list, card, differences and dimming", async () => {
  await storeSave(
    saveSource({
      snapshot: {
        ...snapshot,
        player: { ...snapshot.player!, level: 24 },
        inventory: {
          ...snapshot.inventory!,
          equipped: snapshot.inventory!.equipped.map((copy) => ({ ...copy, seed: 0 })),
        },
      },
    }),
  );
  await open(gearFiles({ stat: "SlashingDamage", fixed: { min: 231, max: 244 } }));
  await expect
    .element(button("Equipped Fixture Sword (Steel sword)"))
    .toHaveAccessibleDescription("Damage 215–263");
  await expect.element(row("North Wind")).toHaveAccessibleDescription(/Damage 215–263 0/);
  expect(row("North Wind").element()).toHaveClass("opacity-80");
  await expect.element(row("Sentinel").getByText("+8", { exact: true })).toBeVisible();
  await row("Sentinel").hover();
  const tip = card("Sentinel");
  await expect.element(tip.getByText("215–263", { exact: true })).toBeVisible();
  await expect.element(tip.getByText("+8", { exact: true })).toBeVisible();
  expect(tip.element().textContent).not.toContain("Damage is one value");
});

test("two bonuses displayed as 8% have a zero difference even at a half point", async () => {
  await compareSave();
  const files = gearFiles(generated);
  const details = "/data/items/details-0.0000000000000000.json";
  const items = files[details].items.map((item) =>
    item.id === "sentinel"
      ? {
          ...item,
          stats: item.stats.map((stat) =>
            stat.attribute === "crit_chance" ? { ...stat, min: 0.075, max: 0.075 } : stat,
          ),
        }
      : item,
  );
  await open({ ...files, [details]: { items } });
  await row("Sentinel").hover();
  const tip = card("Sentinel");
  await expect.element(tip.getByText("0 %", { exact: true })).toBeVisible();
  expect(tip.getByText("+8 %", { exact: true }).elements()).toHaveLength(2);
});

test("without a seed a rolled sword compares at both ends and dims only rows surely not better", async () => {
  await save(24);
  await open(gearFiles({ stat: "SlashingDamage", fixed: { min: 231, max: 240 } }));
  await button(more).click();
  await expect.element(row("Fixture Sword").getByText("Equipped · In inventory")).toBeVisible();
  await expect.element(row("North Wind")).toHaveAccessibleDescription(/−1 to \+8/);
  expect(row("North Wind").getByText(note).query()).toBeNull();
  expect(getComputedStyle(row("North Wind").element()).opacity).toBe("1");
  await expect.element(row("Falcon").getByText(note)).toBeVisible();
  expect(row("Falcon").element()).toHaveClass("opacity-80");
  await row("Falcon").hover();
  await row("Sentinel").hover();
  await expect.element(card("Sentinel")).toBeVisible();
  expect(document.activeElement).not.toBe(button("Item details: Falcon").element());
  await expect.element(card("Sentinel").getByText("+7 to +16")).toBeVisible();
  await expect.element(panel().getByText("Damage 231 to 240", { exact: true })).toBeVisible();
  expect(button("Equipped Fixture Sword (Steel sword)").element()).toHaveAccessibleDescription(
    "Damage 231 to 240",
  );
  const saved = card("Sentinel");
  await expect.element(saved.getByText("231 to 240", { exact: true })).toBeVisible();
  await expect.element(saved.getByText("222–272", { exact: true })).toBeVisible();
  await expect
    .element(saved.getByText("Damage is one value from 231 to 240; the game shows it ±10 %."))
    .toBeVisible();
});

test("a scaling equipped sword dims nothing", async () => {
  await save(24);
  await open(
    gearFiles({
      stat: "SlashingDamage",
      autogen: {
        where: "everywhere",
        base: { min: 39, max: 39 },
        perLevel: { min: 8, max: 8 },
        levelBonus: 0,
      },
    }),
  );
  await button(more).click();
  await expect.element(row("Fixture Sword").getByText("Equipped · In inventory")).toBeVisible();
  expect(panel().getByText(note).query()).toBeNull();
  expect(getComputedStyle(row("Falcon").element()).opacity).toBe("1");
});

test("hover shows the candidate, gains, losses, set and the actual saved copy in one popover", async () => {
  await compareSave();
  await open(gearFiles(generated));
  await page.viewport(1280, 900);
  await row("Sentinel").hover();
  const tip = card("Sentinel");
  await expect.element(tip.getByText("+48")).toHaveClass("text-w3-quality-set");
  await expect.element(tip.getByText("−2 %")).toHaveClass("text-w3-loss");
  await expect.element(tip.getByText("+12 %").last()).toHaveClass("text-w3-quality-set");
  await expect.element(tip.getByText("−5 %")).toHaveClass("text-w3-loss");
  await expect.element(tip.getByText("Sign intensity increases by 10%.")).toBeVisible();
  const equipped = tip.getByRole("heading", { name: "Equipped" });
  await expect.element(equipped).toBeVisible();
  await expect.element(tip.getByText("Fixture Sword")).toBeVisible();
  expect(Array.from(tip.element().querySelectorAll("dt"), (el) => el.textContent)).toEqual([
    "Slashing damage",
    "Critical hit chance",
    "Chance to cause burning",
    "Adrenaline gain",
    "Level",
    "3 pieces",
    "Slashing damage",
    "Critical hit chance",
    "Adrenaline gain",
  ]);
  await expect.element(tip.getByText("179–219", { exact: true })).toBeVisible();
  await expect.element(tip.getByText("+8 %")).toBeVisible();
  await expect.element(tip.getByText("+5 %")).toBeVisible();
  expect(equipped.element().getBoundingClientRect().left).toBeGreaterThan(
    tip.getByText("Sentinel", { exact: true }).element().getBoundingClientRect().right,
  );
  const box = tip.element().getBoundingClientRect();
  // Beside the panel's frame, not over its border (docs/ui.md 6.25.1).
  const frame = row("Sentinel").element().closest("[data-item-frame]")!.getBoundingClientRect();
  expect(Math.abs(box.left - (frame.right + 4))).toBeLessThanOrEqual(0.5);
  expect(box.right).toBeLessThanOrEqual(innerWidth);
  const [candidate, saved] = tip.getByRole("region").elements();
  expect(saved).toHaveAccessibleName("Equipped");
  const width = (el: Element | undefined) => el!.getBoundingClientRect().width;
  expect(Math.abs(width(candidate) - width(saved))).toBeLessThanOrEqual(0.5);
  const firstStat = (el: Element | undefined) =>
    el!.querySelector("dt")!.getBoundingClientRect().top;
  expect(Math.abs(firstStat(candidate) - firstStat(saved))).toBeLessThanOrEqual(0.5);
  const rect = row("Sentinel").element().getBoundingClientRect();
  await userEvent.hover(document.documentElement, {
    position: { x: frame.right + 2, y: rect.top + rect.height / 2 },
  });
  await expect.element(tip).toBeVisible();
  await equipped.hover();
  await expect.element(tip).toBeVisible();
});

const openRolledSword = async (seed: number) => {
  await compareSave(false, 21, seed);
  const files = gearFiles(generated);
  const details = "/data/items/details-0.0000000000000000.json";
  const items = files[details].items.map((item) =>
    item.id === "fixture_sword"
      ? { ...item, rolledQuality: { min: 1, max: 3 }, price: 120 }
      : item.id === "sentinel"
        ? { ...item, price: 300 }
        : item,
  );
  await open({ ...files, [details]: { items } });
  await page.viewport(1280, 900);
};

test("a seeded equipped copy shows its own rarity and level, and no price", async () => {
  await openRolledSword(0);
  // Seed 0 rolls t = 0.64: quality 1 + 2t rounds to 2, and 31 + 21 × 8 = 199 damage is level 21.
  const worn = button("Equipped Fixture Sword (Steel sword)");
  await expect.element(worn.getByText("Fixture Sword")).toHaveClass("text-w3-quality-master");
  await row("Sentinel").hover();
  const tip = card("Sentinel");
  const equipped = tip.getByRole("region", { name: "Equipped" });
  await expect.element(equipped.getByText("Master item")).toBeVisible();
  await expect.element(equipped.getByText("Fixture Sword")).toHaveClass("text-w3-quality-master");
  const rows = (region: Element) =>
    Array.from(region.querySelectorAll("dl > div"), (el) =>
      Array.from(el.children, (cell) => cell.textContent),
    );
  expect(rows(equipped.element()).at(-1)).toEqual(["Level", "21"]);
  expect(equipped.getByText("Price").query()).toBeNull();
  const candidate = tip.getByRole("region", { name: "Item details" }).element();
  expect(rows(candidate)).toContainEqual(["Price", "300"]);
});

test("the Russian equipped card uses the rolled magic grade and keeps the price on the candidate", async () => {
  await openRolledSword(5);
  await i18n.changeLanguage("ru");
  await page.getByRole("button", { name: /^Показать на карте «Sentinel»/ }).hover();
  const tip = card("Sentinel");
  const equipped = tip.getByRole("region", { name: "Экипировано" });
  await expect.element(equipped.getByText("Магический предмет")).toBeVisible();
  await expect.element(equipped.getByText("Fixture Sword")).toHaveClass("text-w3-quality-magic");
  await expect.element(equipped.getByText("Уровень", { exact: true })).toBeVisible();
  expect(equipped.getByText("Цена").query()).toBeNull();
  await expect.element(tip.getByText("Цена")).toBeVisible();
});

test("a saved piece with no quality attribute has the common grade", async () => {
  await compareSave();
  await open(gearFiles(generated));
  await page.viewport(1280, 900);
  await row("Moonlight").hover();
  const equipped = card("Moonlight").getByRole("region", { name: "Equipped" });
  await expect.element(equipped.getByText("Silver Blade")).toHaveClass("text-w3-quality-common");
  await expect.element(equipped.getByText("Common item")).toBeVisible();
});

test("a seedless scaling copy keeps its fixed rarity but never borrows a world drop's level", async () => {
  await compareSave();
  const files = gearFiles(bounded);
  const details = "/data/items/details-0.0000000000000000.json";
  const items = files[details].items.map((item) =>
    item.id === "fixture_sword" ? { ...item, level: 30, price: 120 } : item,
  );
  await open({ ...files, [details]: { items } });
  await page.viewport(1280, 900);
  await row("Sentinel").hover();
  const equipped = card("Sentinel").getByRole("region", { name: "Equipped" });
  await expect.element(equipped.getByText("Relic")).toBeVisible();
  await expect.element(equipped.getByText("179–219")).toBeVisible();
  expect(equipped.getByText("Level").query()).toBeNull();
  expect(equipped.getByText("Price").query()).toBeNull();
});

test("the equipped card lists shared stats in the candidate's order, its own after", async () => {
  await compareSave();
  const files = gearFiles(generated);
  const details = "/data/items/details-0.0000000000000000.json";
  const items = files[details].items.map((item) =>
    item.id === "sentinel" ? { ...item, stats: [item.stats[0]!, focusGain, item.stats[2]!] } : item,
  );
  const shards = Array.from(
    { length: ITEM_DETAIL_SHARDS },
    (_, i) => `data/items/details-${i}.0000000000000000.json`,
  );
  const shard = (i: number) => ({
    items: items.filter((item) => itemShard(item.id, shards.length) === i),
  });
  await open({
    ...files,
    [LOOT_REQUEST]: { ...files[LOOT_REQUEST], details: shards },
    ...Object.fromEntries(shards.map((path, i) => [`/${path}`, shard(i)])),
  });
  const candidate = itemShard("sentinel", shards.length);
  const requests = vi.mocked(fetch);
  const answer = holdFile(requests, shards[candidate]!);
  await page.viewport(1280, 900);
  await expect.element(row("Sentinel").getByText("+48")).toBeVisible();
  await row("Sentinel").hover();
  const tip = card("Sentinel");
  const equipped = tip.getByRole("region", { name: "Equipped" });
  await expect.element(equipped.getByText("Fixture Sword")).toBeVisible();
  expect(requestedUrls(requests).filter((url) => url === `/${shards[candidate]}`)).toHaveLength(1);
  expect(equipped.element().querySelector("dt")).toBeNull();
  answer(Response.json(shard(candidate)));
  await expect.element(equipped.getByText("Critical hit chance")).toBeVisible();
  const terms = (region: Element) =>
    Array.from(region.querySelectorAll("dt"), (el) => el.textContent);
  expect(terms(tip.getByRole("region", { name: "Item details" }).element())).toEqual([
    "Slashing damage",
    "Adrenaline gain",
    "Chance to cause burning",
    "Critical hit chance",
    "Level",
    "3 pieces",
  ]);
  expect(terms(equipped.element())).toEqual([
    "Slashing damage",
    "Adrenaline gain",
    "Critical hit chance",
  ]);
});

test("in RTL the candidate stays nearest the panel and Tab reaches the equipped scroll box", async ({
  onTestFinished,
}) => {
  await compareSave();
  await open(gearFiles(generated));
  await page.viewport(1280, 900);
  const dir = document.documentElement.dir;
  document.documentElement.dir = "rtl";
  onTestFinished(() => {
    document.documentElement.dir = dir;
  });
  const trigger = button("Item details: Sentinel");
  await trigger.click();
  const tip = card("Sentinel");
  const candidate = tip.getByRole("region", { name: "Item details" });
  const equipped = tip.getByRole("region", { name: "Equipped" });
  await expect.element(candidate).toHaveFocus();
  const hit = candidate.getByText("222–272", { exact: true });
  await expect.element(hit).toBeVisible();
  const edge = (element: Element, offset: number) => {
    const text = element.firstChild!;
    const range = document.createRange();
    range.setStart(text, offset);
    range.setEnd(text, offset + 1);
    return range.getBoundingClientRect().left;
  };
  expect(edge(hit.element(), 0)).toBeLessThan(edge(hit.element(), 6));
  const gain = candidate.getByText("+48", { exact: true }).element();
  expect(edge(gain, 0)).toBeLessThan(edge(gain, 2));
  const x = trigger.element().getBoundingClientRect().left;
  const distance = (el: Element) => Math.abs(el.getBoundingClientRect().left - x);
  expect(distance(candidate.element())).toBeLessThan(distance(equipped.element()));
  await userEvent.keyboard("{Tab}{Tab}");
  await expect.element(equipped).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(trigger).toHaveFocus();
});

test("a card pressed open after its hover preview gives focus back to its button on Escape", async () => {
  await compareSave();
  await open(gearFiles(generated));
  await page.viewport(1280, 900);
  await expect.element(button("Gear for my level")).toHaveFocus();
  await row("Sentinel").hover();
  const tip = card("Sentinel");
  await expect.element(tip).toBeVisible();
  const trigger = button("Item details: Sentinel");
  await trigger.click();
  await expect.element(tip.getByRole("region", { name: "Item details" })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(tip).not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
});

test("dismissing a preview or moving focus outside a pressed card leaves focus outside", async () => {
  await compareSave();
  await open(gearFiles(generated));
  await page.viewport(1280, 900);
  const outside = button("Gear for my level");
  const tip = card("Sentinel");
  await row("Sentinel").hover();
  await expect.element(tip).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(tip).not.toBeInTheDocument();
  await expect.element(outside).toHaveFocus();
  await button("Item details: Sentinel").click();
  await expect.element(tip.getByRole("region", { name: "Item details" })).toHaveFocus();
  outside.element().focus();
  await expect.element(tip).not.toBeInTheDocument();
  await expect.element(outside).toHaveFocus();
});

test("a diagram's card pairs with the equipped piece its crafted item compares against", async () => {
  await compareSave();
  await open(gearFiles(generated));
  await page.viewport(1280, 900);
  await button("All items").click();
  await panel().getByRole("searchbox").fill("Random diagram");
  await row("Random diagram").hover();
  const tip = card("Random diagram");
  await expect.element(tip.getByRole("heading", { name: "Equipped" })).toBeVisible();
  await expect
    .element(tip.getByRole("region", { name: "Equipped" }).getByText("Fixture Sword"))
    .toBeVisible();
});

test.each(["armor", "misc", undefined])(
  "a catalogue diagram pairs only with a known gear slot (%s)",
  async (category) => {
    await compareSave();
    const files = gearFiles(generated);
    const strings = "/data/strings/en.cccccccccccccccc.json";
    await open({
      ...files,
      [strings]: {
        ...files[strings],
        strings: { ...files[strings].strings, "9400000": "Hidden diagram" },
      },
      [`/${CATALOG}`]: {
        items: [
          { id: "hidden", nameStringId: "9400000", category: "crafting_schematic" },
          { id: "fixture_armor", nameStringId: "9000710", category: "armor" },
          ...(category ? [{ id: "product", category, craftedBy: ["hidden"] }] : []),
        ],
        quests: [],
      },
    });
    await button("All items").click();
    await panel().getByRole("searchbox").fill("Hidden diagram");
    await button("Catalog details: Hidden diagram").click();
    const tip = card("Hidden diagram");
    await expect.element(tip).toBeVisible();
    const equipped = tip.getByRole("region", { name: "Equipped" });
    if (category === "armor")
      await expect.element(equipped.getByText("Fixture Armour")).toBeVisible();
    else expect(equipped.query()).toBeNull();
  },
);

test("All items and mapped items show the saved comparison at the chosen level", async () => {
  await compareSave();
  await open(gearFiles(generated, 0, "sold"));
  await level().fill("25");
  await button("All items").click();
  await panel().getByRole("searchbox").fill("Fixture Sword");
  await row("Fixture Sword").hover();
  const tip = card("Fixture Sword");
  await expect.element(tip.getByText("+32 to +48")).toBeVisible();
  await expect.element(tip.getByText("179–219", { exact: true })).toBeVisible();
  await button("Show on map").click();
  const mapped = page.getByRole("button", { name: "Isolate mapped item Fixture Sword" });
  await mapped.hover();
  await expect.element(tip.getByText("+32 to +48")).toBeVisible();
  await expect.element(tip.getByText("179–219", { exact: true })).toBeVisible();
});

test("a typed level resolves damage without an equipped copy", async () => {
  await open(gearFiles(generated));
  await level().fill("24");
  await button(more).click();
  await row("Fixture Sword").hover();
  const tip = card("Fixture Sword");
  await expect.element(tip.getByText("201–245", { exact: true })).toBeVisible();
  await expect.element(tip.getByText("23", { exact: true })).toBeVisible();
  expect(tip.element().textContent).not.toMatch(/Equipped|Scales with level/);
});

test("unknown saved stats leave the candidate's own numbers unmodified", async () => {
  await compareSave(true);
  await open(gearFiles(generated));
  await row("Sentinel").hover();
  const tip = card("Sentinel");
  await expect.element(tip.getByText("Could not read the equipped item’s stats.")).toBeVisible();
  await expect.element(tip.getByText("222–272", { exact: true })).toBeVisible();
  await expect.element(tip.getByText("Fixture Sword")).toBeVisible();
  expect(tip.element().textContent).not.toMatch(/\+48|−2|−5/);
});

test("an equipped row describes both its damage range and its diagram", async () => {
  await compareSave();
  const files = gearFiles(generated);
  const search = files["/data/search.2222222222222222.json"];
  const diagram = search.items.findIndex((item) => item.nameStringId === "9200002");
  await open({
    ...files,
    ["/data/search.2222222222222222.json"]: {
      ...search,
      items: search.items.map((item) =>
        item.nameStringId === "9000702" ? { ...item, crafted: [diagram] } : item,
      ),
    },
  });
  const trigger = panel().getByRole("button", { name: /^Equipped Fixture Sword/ });
  await trigger.click();
  await expect
    .element(trigger)
    .toHaveAccessibleDescription(/Damage 179–219.*Crafted from Random diagram/);
});

test("the equipped row previews on focus, selects in place and has a separate details control", async () => {
  await compareSave();
  await open(gearFiles(generated));
  button(map).element().focus();
  await userEvent.keyboard("{Tab}");
  const trigger = panel().getByRole("button", { name: /^Equipped Fixture Sword/ });
  await expect.element(trigger).toHaveFocus();
  const tip = card("Fixture Sword");
  await expect.element(tip.getByText("179–219", { exact: true })).toBeVisible();
  await expect.element(trigger).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(trigger).toHaveAttribute("aria-current", "true");
  await expect.poll(itemMap.highlighted).toHaveLength(1);
  await userEvent.keyboard("{Tab}{Enter}");
  await expect.element(tip.getByRole("region", { name: "Item details" })).toHaveFocus();
  await expect.element(tip.getByText("179–219", { exact: true })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(button("Item details: Equipped Fixture Sword (Steel sword)")).toHaveFocus();
  await expect.element(tip).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await expect.poll(itemMap.highlighted).toEqual([]);
});

test("a gear row selects and clears pins in place, with its card one Tab away", async () => {
  await open();
  await level().fill("24");
  await button(more).click();
  const trigger = row("Sentinel");
  await trigger.click();
  await expect.element(trigger).toHaveAttribute("aria-current", "true");
  await expect.poll(itemMap.highlighted).toHaveLength(1);
  await expect.element(row("River Guard")).toBeVisible();
  await trigger.click();
  await expect.poll(() => param("item")).toBeNull();
  await expect.poll(itemMap.highlighted).toEqual([]);
  button(map).element().focus();
  await userEvent.keyboard("{Tab}");
  await expect.element(card("Sentinel")).toBeVisible();
  await expect.element(trigger).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(trigger).toHaveAttribute("aria-current", "true");
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => param("item")).toBeNull();
  await userEvent.keyboard("{Tab}{Enter}");
  await expect
    .element(card("Sentinel").getByRole("region", { name: "Item details" }))
    .toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(button("Item details: Sentinel")).toHaveFocus();
  await trigger.click();
  await level().fill("90");
  await expect.element(trigger).not.toBeInTheDocument();
  await expect.poll(() => param("item")).toBeNull();
});

test("the preview follows focus and hover without leaving an old card or moving focus", async () => {
  await open();
  await level().fill("24");
  button(map).element().focus();
  await userEvent.keyboard("{Tab}");
  await expect.element(card("Sentinel")).toBeVisible();
  await row("North Wind").hover();
  await expect.element(card("North Wind")).toBeVisible();
  await expect.element(card("Sentinel")).not.toBeInTheDocument();
  await expect.element(row("Sentinel")).toHaveFocus();
  await button(map).hover();
  await expect.element(card("North Wind")).not.toBeInTheDocument();
});

test("a short window keeps both cards inside the right edge with room to scroll", async () => {
  await compareSave();
  await open(gearFiles(generated));
  await page.viewport(1280, 280);
  const line = row("Sentinel").element().closest("li")!;
  const tab = line.closest<HTMLElement>('[role="tabpanel"]')!;
  Object.assign(tab.style, { left: "auto", right: "0" });
  await i18n.changeLanguage("ru");
  const trigger = page.getByRole("button", { name: /^Показать на карте «Sentinel»/ });
  await trigger.hover();
  const tip = card("Sentinel");
  await expect.element(tip.getByText("179–219", { exact: true })).toBeVisible();
  const box = tip.element().getBoundingClientRect();
  expect(box.left).toBeGreaterThanOrEqual(0);
  expect(box.right).toBeLessThanOrEqual(line.getBoundingClientRect().left + 1);
  expect(box.top).toBeGreaterThanOrEqual(0);
  expect(box.bottom).toBeLessThanOrEqual(innerHeight);
  const [candidate, saved] = tip.getByRole("region").elements();
  for (const scroll of [candidate!, saved!]) {
    expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
    expect(scroll.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
  }
  // Each card scrolls on its own: reading down the candidate keeps the saved copy's name in view.
  expect(candidate!.scrollHeight).toBeGreaterThan(candidate!.clientHeight);
  candidate!.scrollTop = candidate!.scrollHeight;
  expect(saved!.scrollTop).toBe(0);
  const savedName = tip.getByText("Fixture Sword", { exact: true }).element();
  expect(savedName.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    saved!.getBoundingClientRect().top,
  );
  await tip.getByText("179–219", { exact: true }).hover();
  await expect.element(tip).toBeVisible();
});

test("a phone stacks the saved card below the candidate", async () => {
  await page.viewport(390, 844);
  await save(24);
  await open(gearFiles({ stat: "SlashingDamage", fixed: { min: 231, max: 240 } }));
  await button("Item details: Sentinel").click();
  const tip = card("Sentinel");
  const saved = tip.getByRole("heading", { name: "Equipped" });
  await expect.element(saved).toBeVisible();
  expect(saved.element().getBoundingClientRect().top).toBeGreaterThan(
    tip.getByText("Set bonuses").element().getBoundingClientRect().bottom,
  );
  expect(tip.element().scrollWidth).toBeLessThanOrEqual(tip.element().clientWidth);
  await expect.element(tip.getByText(/Damage is one value from 231 to 240/)).toBeVisible();
  for (const label of tip.getByText("Slashing damage", { exact: true }).elements()) {
    const range = document.createRange();
    range.selectNodeContents(label);
    expect(range.getClientRects()).toHaveLength(1);
  }
});

test("a pinned comparison stacks when the window loses room beside the panel", async () => {
  await compareSave();
  await open(gearFiles(generated));
  await button("Item details: Sentinel").click();
  const tip = card("Sentinel");
  await expect.element(tip.getByRole("region", { name: "Equipped" })).toBeVisible();
  await page.viewport(1024, 720);
  await expect.element(tip.getByRole("heading", { name: "Equipped" })).toBeVisible();
  await expect.poll(() => tip.getByRole("region").elements()).toHaveLength(1);
  expect(tip.getByRole("region").element()).toHaveFocus();
  expect(tip.element().getBoundingClientRect().right).toBeLessThanOrEqual(innerWidth);
});

test("selecting a scrolled gear row preserves its position, filter and expanded slot", async () => {
  await open(gearFiles(undefined, 40));
  await level().fill("24");
  await button("Show 42 more Steel swords").click();
  const sword = row("Sword 25");
  await sword.hover();
  const list = panel().element().closest(".w3-scroll")!;
  const before = list.scrollTop;
  expect(before).toBeGreaterThan(0);
  await sword.click();
  await expect.element(sword).toHaveAttribute("aria-current", "true");
  expect(list.scrollTop).toBe(before);
  await expect.element(level()).toHaveValue("24");
  await expect.poll(itemMap.highlighted).toHaveLength(1);
  await userEvent.keyboard("{Escape}");
  await expect.poll(itemMap.highlighted).toEqual([]);
  expect(list.scrollTop).toBe(before);
});
