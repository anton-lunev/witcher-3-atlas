/// <reference types="@vitest/browser-playwright" />
import { RegistryContext } from "@effect/atom-react";
import { Schema } from "effect";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import type { ReactNode } from "react";
import { expect, onTestFinished, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import {
  bestiaryStringsAtom,
  catalogStringsAtom,
  DEFAULT_LOCALE,
  itemCatalogAtom,
  lootAtom,
} from "../../src/data/atlas-data.ts";
import { ItemCatalogFile, LootFile, type BestiaryId } from "../../src/data/schema.ts";
import i18n, { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
import "../../src/index.css";
import { MonsterCard } from "../../src/monsters/MonsterCard.tsx";
import { bestiaryIndex } from "../../src/monsters/model.ts";
import { NestMonsters } from "../../src/monsters/NestMonsters.tsx";
import { revealedEntriesAtom } from "../../src/state/preferences.ts";
import { fill } from "../browser.ts";
import {
  bestiary,
  bestiaryStrings,
  monsterStrings,
  monsters,
  PARAGRAPH_GUIDS,
  WOLF,
  WOLF_TROPHY,
} from "./data.ts";

const index = bestiaryIndex(bestiary);
const [wolves, drowners] = monsters.spawns as [
  (typeof monsters.spawns)[number],
  (typeof monsters.spawns)[number],
];
const qty = { min: 1, max: 1 };
const loot = Schema.decodeSync(LootFile)({
  files: [{ bundle: "fixture", depotPath: "fixture.w2l", contentHash: "0000000000000000" }],
  items: [
    { id: "fixture_oil", nameStringId: "9001150", category: "oil", quality: 2, quest: false },
    { id: "wolf_pelt", nameStringId: "9001151", category: "crafting", quality: 1, quest: false },
    { id: WOLF_TROPHY, nameStringId: "9001152", category: "trophy", quality: 2, quest: true },
  ],
  tables: [
    {
      id: "_monster__Fixture wolf",
      entries: [{ item: "wolf_pelt", quantity: qty, odds: { _tag: "Guaranteed" } }],
      rolls: qty,
      source: 0,
    },
  ],
  details: [],
  quests: [],
});
const strings = {
  ...monsterStrings,
  strings: {
    ...monsterStrings.strings,
    "9001150": "Beast Oil",
    "9001151": "Wolf Pelt",
    "9001152": "Wolf Trophy",
  },
} as typeof monsterStrings;

const registry = (
  descriptions = AsyncResult.success<typeof bestiaryStrings | undefined>(bestiaryStrings),
) =>
  AtomRegistry.make({
    initialValues: [
      [lootAtom, AsyncResult.success(loot), { skipInitialRun: true }],
      [bestiaryStringsAtom(DEFAULT_LOCALE), descriptions, { skipInitialRun: true }],
    ],
  });

const shell = (children: ReactNode, value = registry()) => (
  <RegistryContext.Provider value={value}>
    <div style={{ position: "fixed", left: 40, top: 16, width: 420 }}>{children}</div>
  </RegistryContext.Provider>
);

const clock = (hour: number) =>
  new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(
    hour * 3_600_000,
  );
const entryTrigger = () =>
  page.getByRole("button", { name: fill(en.monster.entryOf, { name: "Fixture Wolf" }) });
const spoilers = () =>
  page.getByRole("button", { name: fill(en.monster.spoilersOf, { name: "Fixture Wolf" }) });

test("the card says when and where the spawn is out, then the entry's level, weaknesses, drops and contracts", async () => {
  await i18nReady;
  const view = await render(shell(<MonsterCard spawn={wolves} index={index} strings={strings} />));
  await expect
    .element(
      page.getByText(fill(en.monster.when.nightFromStart, { begin: clock(21), end: clock(5) })),
    )
    .toBeVisible();
  await expect.element(page.getByText(fill(en.monster.area, { metres: 280 }))).toBeVisible();
  const entry = page.getByRole("region", { name: "Fixture Wolf" });
  await expect.element(entry.getByRole("heading", { name: "Fixture Wolf" })).toBeVisible();
  await expect.element(entry.getByText("Beasts", { exact: true })).toBeVisible();
  await expect.element(entry.getByText(fill(en.monster.level, { level: "5–7" }))).toBeVisible();
  await expect.element(entry.getByText(fill(en.monster.limit_other, { number: 4 }))).toBeVisible();
  const weak = page.getByRole("region", {
    name: fill(en.monster.weaknessesOf, { name: "Fixture Wolf" }),
  });
  await expect.element(weak.getByText("Beast Oil")).toBeVisible();
  await expect.element(weak.getByText("Igni Sign")).toBeVisible();
  await expect.element(weak.getByText("Aard", { exact: true })).toBeVisible();
  const drops = page.getByRole("region", {
    name: fill(en.monster.dropsOf, { name: "Fixture Wolf" }),
  });
  await expect.element(drops.getByText("Wolf Pelt")).toBeVisible();
  // Item names take the game's quality colour (docs/ui.md 2.2), as in every item line: a Master
  // oil the tooltip's #2b7bff, a common pelt #a2a2a2, each readable on the panel.
  const colour = (text: string) => getComputedStyle(page.getByText(text).element()).color;
  expect(colour("Beast Oil")).toBe("rgb(43, 123, 255)");
  expect(colour("Wolf Pelt")).toBe("rgb(162, 162, 162)");
  for (const name of ["Beast Oil", "Wolf Pelt", "Wolf Trophy"]) {
    const link = getComputedStyle(entry.getByText(name, { exact: true }).element());
    expect(link.textDecorationLine).toBe("underline");
    expect(link.textDecorationColor).toBe("rgb(157, 155, 153)");
  }
  expect(getComputedStyle(weak.getByText("Igni Sign").element()).textDecorationLine).toBe("none");
  const luminance = (rgb: string) => {
    const [r = 0, g = 0, b = 0] = (rgb.match(/\d+/gu) ?? []).map((each) => {
      const c = Number(each) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  // The panel's fill, #0e0d0c, at its darkest.
  const panel = luminance("rgb(14, 13, 12)");
  for (const text of ["Beast Oil", "Wolf Pelt"]) {
    expect((luminance(colour(text)) + 0.05) / (panel + 0.05)).toBeGreaterThanOrEqual(4.5);
  }
  await expect
    .element(
      page
        .getByRole("region", { name: fill(en.monster.contractsOf, { name: "Fixture Wolf" }) })
        .getByText("Contract: The Fixture Pack"),
    )
    .toBeVisible();
  // No save: neither the known line nor an upscaled level.
  expect(page.getByText(en.monster.known).query()).toBeNull();
  await view.unmount();
});

test("the card uses the spawn's drops and certainty together, falling back only for older files", async () => {
  await i18nReady;
  const wolf = bestiary.entries[0]!;
  const uncertain = bestiaryIndex({
    ...bestiary,
    entries: [{ ...wolf, uncertainDrops: wolf.drops }],
  });
  const value = registry();
  const card = (entry: (typeof wolves.entries)[number]) =>
    shell(
      <MonsterCard spawn={{ ...wolves, entries: [entry] }} index={uncertain} strings={strings} />,
      value,
    );
  const drops = page.getByRole("region", {
    name: fill(en.monster.dropsOf, { name: "Fixture Wolf" }),
  });
  const [legacy] = wolves.entries;
  const view = await render(card(legacy));
  await expect.element(drops.getByText(en.monster.mayDrop, { exact: true })).toBeVisible();
  await view.rerender(card({ ...legacy, drops: wolf.drops }));
  await expect.element(drops.getByText(en.catalog.always, { exact: true })).toBeVisible();
  await view.rerender(card({ ...legacy, drops: wolf.drops, uncertainDrops: wolf.drops }));
  await expect.element(drops.getByText(en.monster.mayDrop, { exact: true })).toBeVisible();
  await view.rerender(card({ ...legacy, drops: [] }));
  await expect.element(drops.getByText("Wolf Trophy")).toBeVisible();
  expect(drops.getByText("Wolf Pelt").query()).toBeNull();
  await view.unmount();
});

test("an item the loot file leaves unnamed takes its name, icon and quest title from the item catalogue", async () => {
  await i18nReady;
  const OIL_ICON = "data/items/fixture_oil.0123456789abcdef.webp";
  const questId = "A0000000-00000000-00000000-00000010";
  const catalog = Schema.decodeSync(ItemCatalogFile)({
    items: [
      { id: "fixture_oil", nameStringId: "9001160", category: "oil", icon: OIL_ICON },
      { id: "wolf_pelt", nameStringId: "9001161", category: "crafting", questId },
    ],
    quests: [{ id: questId, titleStringId: "9001162" }],
  });
  const value = AtomRegistry.make({
    initialValues: [
      [
        lootAtom,
        // No oil, and the pelt without a name, as a creature-only item is in the real loot file.
        AsyncResult.success({
          ...loot,
          items: [{ id: loot.items[1]!.id, category: "crafting", quality: 1, quest: false }],
        }),
        { skipInitialRun: true },
      ],
      [itemCatalogAtom, AsyncResult.success(catalog), { skipInitialRun: true }],
      [
        catalogStringsAtom(DEFAULT_LOCALE),
        AsyncResult.success({
          locale: "en",
          strings: {
            "9001160": "Catalogue Oil",
            "9001161": "Catalogue Pelt",
            "9001162": "The Lost Pelt",
          },
        }),
        { skipInitialRun: true },
      ],
    ],
  });
  const view = await render(
    shell(<MonsterCard spawn={wolves} index={index} strings={strings} />, value),
  );
  const weak = page.getByRole("region", {
    name: fill(en.monster.weaknessesOf, { name: "Fixture Wolf" }),
  });
  await expect.element(weak.getByText("Catalogue Oil")).toBeVisible();
  const icon = weak.getByRole("listitem").first().element().querySelector("img");
  expect(icon?.getAttribute("src")).toMatch(/fixture_oil\.0123456789abcdef\.webp$/);
  const drops = page.getByRole("region", {
    name: fill(en.monster.dropsOf, { name: "Fixture Wolf" }),
  });
  await expect.element(drops.getByText("Catalogue Pelt")).toBeVisible();
  await expect
    .element(drops.getByText(fill(en.catalog.questLink, { name: "The Lost Pelt" })))
    .toBeVisible();
  await view.unmount();
});

test("a story spawn without a slot says it comes later, and a save's upscaled level joins the base", async () => {
  await i18nReady;
  const view = await render(
    shell(
      <MonsterCard
        spawn={drowners}
        index={index}
        strings={strings}
        known={new Set<BestiaryId>([drowners.entries[0].entry])}
        playerLevel={12}
      />,
    ),
  );
  await expect.element(page.getByText(en.monster.when.later)).toBeVisible();
  expect(page.getByText(/ m around/u).query()).toBeNull();
  await expect
    .element(page.getByText(fill(en.monster.levelUpscaled, { level: 3, upscaled: 12 })))
    .toBeVisible();
  await expect.element(page.getByText(en.monster.known)).toBeVisible();
  // An entry with no text or picture has no bestiary disclosure.
  expect(page.getByRole("button", { name: /Bestiary entry/u }).query()).toBeNull();
  await view.unmount();
});

test("the card localizes the clock, sign fallback and distinct effect names", async () => {
  await i18nReady;
  const original = i18n.language;
  onTestFinished(async () => {
    await i18n.changeLanguage(original);
  });
  const localized = {
    ...strings,
    strings: { ...strings.strings, "9001192": " <b> </b> ", "9001193": "Сильный удар" },
  };
  await render(shell(<MonsterCard spawn={wolves} index={index} strings={localized} />));
  await expect
    .element(
      page.getByText(fill(en.monster.when.nightFromStart, { begin: "9:00 PM", end: "5:00 AM" })),
    )
    .toBeVisible();
  await i18n.changeLanguage("ru");
  await expect
    .element(page.getByText(fill(ru.monster.when.nightFromStart, { begin: "21:00", end: "5:00" })))
    .toBeVisible();
  expect(page.getByText(ru.monster.sign.Aard).query()).not.toBeNull();
  await expect.element(page.getByText("Igni Sign")).toBeVisible();
  await expect
    .element(
      page.getByText(
        `${ru.monster.effect.Knockdown}, Сильный удар и ${ru.monster.effect.Burning}`,
        { exact: true },
      ),
    )
    .toBeVisible();
});

test("only identical resistance ranges share a row and a range ending at 100% is not immunity", async () => {
  await i18nReady;
  const spawn = {
    ...wolves,
    entries: [
      {
        ...wolves.entries[0],
        resistances: [
          { type: "Force", value: 0, valueMax: 1 },
          { type: "Will", value: 0, valueMax: 0.5 },
          { type: "Shock", value: 0, valueMax: 1 },
          { type: "Burning", value: 0.25, valueMax: 0.5 },
        ],
      },
    ],
  } as const;
  await render(shell(<MonsterCard spawn={spawn} index={index} strings={strings} />));
  const rows = page.getByRole("row").elements();
  expect(rows.map((row) => [...row.children].map((cell) => cell.textContent))).toEqual([
    ["Force and Shock", "0%–100%"],
    ["Will", "0%–50%"],
    ["Burning", "25%–50%"],
  ]);
});

test("without a save the bestiary text shows its first paragraph until spoilers are shown", async () => {
  await page.viewport(1280, 1440);
  onTestFinished(() => page.viewport(414, 896));
  await i18nReady;
  const value = registry();
  const view = await render(
    shell(<MonsterCard spawn={wolves} index={index} strings={strings} />, value),
  );
  await expect.element(entryTrigger()).toHaveAttribute("aria-expanded", "false");
  expect(page.getByText("Wolves hunt in packs.").query()).toBeNull();
  await entryTrigger().click();
  await expect.element(page.getByText("Wolves hunt in packs.")).toBeVisible();
  await expect
    .element(
      page.getByRole("button", { name: fill(en.monster.pictureEnlarge, { name: "Fixture Wolf" }) }),
    )
    .toBeInTheDocument();
  expect(page.getByText("They fear fire.").query()).toBeNull();
  await expect
    .element(page.getByText(fill(en.monster.hiddenParagraphs_other, { number: 2 })))
    .toBeVisible();
  await spoilers().click();
  await expect.element(page.getByText("They fear fire.")).toBeVisible();
  await expect.element(page.getByText("The pack's leader is the fixture's secret.")).toBeVisible();
  expect(spoilers().query()).toBeNull();
  // The choice lasts the visit: the atom holds the entry.
  expect(value.get(revealedEntriesAtom).has(WOLF)).toBe(true);
  await view.unmount();
});

test("with a save the bestiary text shows the paragraphs it unlocked", async () => {
  await i18nReady;
  const view = await render(
    shell(
      <MonsterCard
        spawn={wolves}
        index={index}
        strings={strings}
        unlocked={new Set([PARAGRAPH_GUIDS[1]!])}
      />,
    ),
  );
  await entryTrigger().click();
  await expect.element(page.getByText("They fear fire.")).toBeVisible();
  expect(page.getByText("Wolves hunt in packs.").query()).toBeNull();
  await expect
    .element(page.getByText(fill(en.monster.hiddenParagraphs_other, { number: 2 })))
    .toBeVisible();
  await view.unmount();
});

test("a locale without a bestiary text file shows unavailable when the disclosure opens", async () => {
  await i18nReady;
  const value = registry(AsyncResult.success(undefined));
  await render(shell(<MonsterCard spawn={wolves} index={index} strings={strings} />, value));
  await entryTrigger().click();
  await expect.element(page.getByRole("status")).toHaveTextContent(en.catalog.unavailable);
  await expect.element(spoilers()).not.toBeInTheDocument();
});

test("a nest's card links the spawns it holds", async () => {
  await i18nReady;
  const onSelect = vi.fn();
  const view = await render(
    shell(<NestMonsters spawns={[drowners]} index={index} strings={strings} onSelect={onSelect} />),
  );
  await expect.element(page.getByRole("heading", { name: en.monster.nest })).toBeVisible();
  await page
    .getByRole("button", { name: fill(en.monster.nestLink, { name: "FixtureDrowner" }) })
    .click();
  expect(onSelect).toHaveBeenCalledWith(drowners);
  await view.unmount();
});

test("a sign's name lines up with the items' names, its row as tall, and the entry's lines share one edge", async () => {
  await i18nReady;
  const view = await render(shell(<MonsterCard spawn={wolves} index={index} strings={strings} />));
  const weak = page.getByRole("region", {
    name: fill(en.monster.weaknessesOf, { name: "Fixture Wolf" }),
  });
  const item = weak.getByText("Beast Oil").element();
  const sign = weak.getByText("Igni Sign").element();
  const box = (element: Element) => element.getBoundingClientRect();
  expect(Math.abs(box(sign).left - box(item).left)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(box(sign).height - box(item).height)).toBeLessThanOrEqual(0.5);
  const row = (element: Element) => box(element.closest("li")!);
  expect(Math.abs(row(sign).height - row(item).height)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(row(sign).left - row(item).left)).toBeLessThanOrEqual(0.5);
  const entry = page.getByRole("region", { name: "Fixture Wolf" });
  const lefts = [
    entry.getByRole("heading", { name: "Fixture Wolf" }).element(),
    entry.getByText("Beasts", { exact: true }).element(),
    entry.getByText(fill(en.monster.level, { level: "5–7" })).element(),
  ].map((element) => box(element).left);
  for (const left of lefts) expect(Math.abs(left - lefts[0]!)).toBeLessThanOrEqual(0.5);
  await view.unmount();
});

test("the card adds the spawn's health type, flight, resistances by value, immunities and carried items", async () => {
  await i18nReady;
  const view = await render(
    shell(
      <>
        <MonsterCard spawn={wolves} index={index} strings={strings} />
        <MonsterCard spawn={drowners} index={index} strings={strings} />
      </>,
    ),
  );
  const resistances = (name: string) =>
    page.getByRole("region", { name: fill(en.monster.resistancesOf, { name }) });
  const rows = (name: string) =>
    [...resistances(name).element().querySelectorAll("tr")].map((row) =>
      [...row.children].map((cell) => cell.textContent),
    );
  expect(rows("Fixture Wolf")).toEqual([
    ["Force", "2.8%–4.2%"],
    ["Fire", "-20%"],
  ]);
  // Types that share a value share a row; 100% says the monster is immune.
  expect(rows("FixtureDrowner")).toEqual([
    ["Poison and Bleeding", fill(en.monster.immuneValue, { value: "100%" })],
    ["Force", "1.4%"],
  ]);
  const immune = (name: string) =>
    page.getByRole("region", { name: fill(en.monster.immuneOf, { name }) });
  await expect
    .element(immune("Fixture Wolf").getByText("Knock-down and Burning", { exact: true }))
    .toBeVisible();
  await expect
    .element(immune("FixtureDrowner").getByText("Poison, Bleeding, and Burning", { exact: true }))
    .toBeVisible();
  // The wolves' templates mix health types, so their card names none.
  const drowner = page.getByRole("region", { name: "FixtureDrowner" });
  await expect
    .element(drowner.getByText(`${en.monster.health.Essence} · ${en.monster.full.flies}`))
    .toBeVisible();
  expect(
    page
      .getByRole("region", { name: "Fixture Wolf" })
      .getByText(en.monster.health.Vitality)
      .query(),
  ).toBeNull();
  const drops = page.getByRole("region", {
    name: fill(en.monster.dropsOf, { name: "Fixture Wolf" }),
  });
  await expect.element(drops.getByText(en.monster.full.carries, { exact: true })).toBeVisible();
  const trophy = drops.getByText("Wolf Trophy").element();
  const pelt = drops.getByText("Wolf Pelt").element();
  // A carried item is an item line like the drops', in its quality's colour.
  expect(getComputedStyle(trophy).color).toBe("rgb(43, 123, 255)");
  const box = (element: Element) => element.getBoundingClientRect();
  const line = (element: Element) => box(element.closest("li")!);
  expect(Math.abs(box(trophy).left - box(pelt).left)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(line(trophy).height - line(pelt).height)).toBeLessThanOrEqual(0.5);
  // The new sections' headings share the card's heading edge, their rows the item lines' edges,
  // and the immunities start where the resistance names do.
  const entry = page.getByRole("region", { name: "Fixture Wolf" });
  const headings = [
    en.monster.weaknesses,
    en.monster.full.resistances,
    en.monster.full.immune,
    en.monster.drops,
  ].map((name) => box(entry.getByRole("heading", { name, exact: true }).element()).left);
  for (const left of headings) expect(Math.abs(left - headings[0]!)).toBeLessThanOrEqual(0.5);
  const row = box(resistances("Fixture Wolf").element().querySelector("tr")!);
  expect(Math.abs(row.left - line(pelt).left)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(row.right - line(pelt).right)).toBeLessThanOrEqual(0.5);
  const text = (element: Element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getBoundingClientRect();
  };
  // Names and effects start where the items' names do, as a sign's name does.
  // The last span of each holds the words; the first is the icon's empty slot.
  const name = text(
    resistances("Fixture Wolf").element().querySelector("th > span > span:last-child")!,
  );
  const effects = text(immune("Fixture Wolf").element().querySelector("p > span:last-child")!);
  const oil = box(entry.getByText("Beast Oil").element());
  expect(Math.abs(name.left - oil.left)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(effects.left - oil.left)).toBeLessThanOrEqual(0.5);
  // A one-line row is as tall as an item line, its name and value on one baseline, and the value
  // ends one list inset from the row's edge, as the icon slot starts one inset from its left.
  const first = resistances("Fixture Wolf").element().querySelector("tr")!;
  expect(Math.abs(box(first).height - line(pelt).height)).toBeLessThanOrEqual(0.5);
  const value = text(first.querySelector("td > span")!);
  const forceName = text(first.querySelector("th > span > span:last-child")!);
  expect(Math.abs(value.bottom - forceName.bottom)).toBeLessThanOrEqual(0.5);
  const sign = entry.getByText("Aard", { exact: true }).element().closest("li")!;
  const icon = box(sign.querySelector("[aria-hidden]")!);
  expect(Math.abs(row.right - value.right - (icon.left - row.left))).toBeLessThanOrEqual(0.5);
  await view.unmount();
  // Six types that share a value stay one row: the names wrap, the value keeps to their first line.
  const [drownerEntry] = drowners.entries;
  const physical = [
    "Physical",
    "Slashing",
    "Piercing",
    "Bludgeoning",
    "Rending",
    "Elemental",
  ] as const;
  const wide = await render(
    shell(
      <MonsterCard
        spawn={{
          ...drowners,
          entries: [
            { ...drownerEntry!, resistances: physical.map((type) => ({ type, value: 0.25 })) },
          ],
        }}
        index={index}
        strings={strings}
      />,
    ),
  );
  const rowsOf = resistances("FixtureDrowner").element().querySelectorAll("tr");
  expect(rowsOf).toHaveLength(1);
  const words = rowsOf[0]!.querySelector("th > span > span:last-child")!;
  expect(words.textContent).toBe(
    "Physical, Slashing, Piercing, Bludgeoning, Monster, and Elemental",
  );
  expect(rowsOf[0]!.querySelector("td")?.textContent).toBe("25%");
  const range = document.createRange();
  range.selectNodeContents(words);
  const lines = [...new Set([...range.getClientRects()].map(({ bottom }) => Math.round(bottom)))];
  expect(lines.length).toBeGreaterThan(1);
  const firstLine = [...range.getClientRects()][0]!;
  const share = text(rowsOf[0]!.querySelector("td > span")!);
  expect(Math.abs(share.bottom - firstLine.bottom)).toBeLessThanOrEqual(0.5);
  expect(
    Math.abs(share.right - (box(rowsOf[0]!).right - (icon.left - row.left))),
  ).toBeLessThanOrEqual(0.5);
  await wide.unmount();
});
