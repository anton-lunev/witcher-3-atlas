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
import type { ContainerDetails } from "../../src/data/catalog.ts";
import { ContainersFile, ItemDetailsFile, LootFile, StringsFile } from "../../src/data/schema.ts";
import { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import "../../src/index.css";
import { ContainerContents } from "../../src/ui/CatalogDetails.tsx";
import { FeatureCard } from "../../src/ui/FeatureCard.tsx";

const shards = Array.from(
  { length: ITEM_DETAIL_SHARDS },
  (_, index) => `data/items/details-${index}.0000000000000000.json`,
);
const qty = (min: number, max = min) => ({ min, max });
const names = Array.from({ length: 16 }, (_, index) => `Fixture Item ${index + 1}`);
const ids = names.map((_, index) => `item_${index + 1}`);
const entry = (item: string, tag: "Guaranteed" | "Pool" | "Unstated") => ({
  item,
  quantity: qty(1, 3),
  odds: { _tag: tag },
});
const table = (
  id: string,
  items: ReadonlyArray<string>,
  tag: "Guaranteed" | "Pool" | "Unstated",
) => ({
  id,
  entries: items.map((item) => entry(item, tag)),
  rolls: qty(1),
  source: 0,
});
const layer = { bundle: "fixture", depotPath: "fixture.w2l", contentHash: "0000000000000000" };
const loot = Schema.decodeSync(LootFile)({
  files: [layer],
  items: ids.map((id, index) => ({
    id,
    nameStringId: String(9100 + index),
    category: "alchemy_ingredient",
    quality: 1,
    quest: false,
  })),
  tables: [
    table("always", ids.slice(0, 2), "Guaranteed"),
    table("pool", ids.slice(2, 12), "Pool"),
    table("may", ids.slice(12), "Unstated"),
  ],
  details: shards,
  quests: [],
});
const strings = Schema.decodeSync(StringsFile)({
  locale: "en",
  strings: {
    ...Object.fromEntries(names.map((name, index) => [String(9100 + index), name])),
    "9200": "Alchemy Ingredient",
    "9201": "Can be used in alchemy to brew potions and oils.",
  },
});
const containers = Schema.decodeSync(ContainersFile)({
  region: "fixture-land",
  layers: [layer],
  templates: [
    {
      path: "fixture.w2ent",
      params: [
        {
          alwaysPresent: true,
          tables: [{ table: "always" }, { table: "pool" }, { table: "may" }],
        },
      ],
    },
  ],
  floors: [],
  containers: [
    {
      className: "W3AnimatedContainer",
      id: "fixture-land/W3AnimatedContainer/fixture_barrel",
      kind: "barrel",
      position: { x: 0, y: 0, z: 0 },
      source: { layer: 0, chunk: 0 },
      template: 0,
    },
  ],
});
const details: ContainerDetails = { file: containers, container: containers.containers[0]! };
const registry = () =>
  AtomRegistry.make({
    initialValues: [
      [stringsAtom(DEFAULT_LOCALE), AsyncResult.success(strings), { skipInitialRun: true }],
      [lootAtom, AsyncResult.success(loot), { skipInitialRun: true }],
      ...shards.map((path) => {
        const items = ids.filter((id) => shards[itemShard(id, ITEM_DETAIL_SHARDS)] === path);
        return [
          itemDetailsAtom(path),
          AsyncResult.success(
            Schema.decodeSync(ItemDetailsFile)({
              items: items.map((id) => ({
                id,
                typeStringId: "9200",
                price: 25,
                descriptionStringId: "9201",
                stats: [],
              })),
            }),
          ),
          { skipInitialRun: true },
        ] as const;
      }),
    ],
  });

// The place card as the map shell lays it out: a column that caps the card's height.
const card = (left: number) => (
  <RegistryContext.Provider value={registry()}>
    <div
      style={{
        position: "fixed",
        left,
        bottom: 16,
        width: 620,
        maxHeight: 420,
        display: "flex",
        flexDirection: "column",
      }}
    >
      <FeatureCard
        title="Barrel, Fixture Tree"
        onGoInside={undefined}
        onClose={() => {}}
        details={
          <div data-details className="mt-4 grid gap-2 px-3.5 text-w3-body w3-type-counter">
            <ContainerContents details={details} loot={loot} strings={strings} failed={false} />
          </div>
        }
      />
    </div>
  </RegistryContext.Provider>
);

const row = (name: string) =>
  page.getByRole("button", {
    name: en.catalog.itemIn
      .replace("{{name}}", name)
      .replace("{{section}}", en.catalog.rolls.replace("{{number}}", "1")),
  });
const scroller = () =>
  document.querySelector<HTMLElement>("section[aria-label] > .overflow-y-auto")!;
const rect = (element: Element) => element.getBoundingClientRect();
const hoverEdge = (name: string) => {
  const box = rect(row(name).element());
  return userEvent.hover(row(name), { position: { x: box.width - 6, y: box.height / 2 } });
};

test("a container's contents are always shown, with no disclosure to open", async () => {
  await i18nReady;
  await page.viewport(1280, 800);
  const view = await render(card(500));
  await expect.element(page.getByRole("heading", { name: en.catalog.always })).toBeVisible();
  await expect
    .element(page.getByRole("heading", { name: en.catalog.rolls.replace("{{number}}", "1") }))
    .toBeVisible();
  await expect.element(page.getByRole("heading", { name: en.catalog.may })).toBeVisible();
  expect(page.getByText("Possible contents").query()).toBeNull();
  expect(
    document.querySelector("[data-details] button[aria-expanded]:not([aria-label])"),
  ).toBeNull();
  await view.unmount();
});

test("the card's title stays put and a group heading sticks under it while the rows scroll", async () => {
  await i18nReady;
  await page.viewport(1280, 800);
  const view = await render(card(500));
  const title = page.getByRole("heading", { name: "Barrel, Fixture Tree" }).element();
  const pool = page
    .getByRole("heading", { name: en.catalog.rolls.replace("{{number}}", "1") })
    .element();
  const body = scroller();
  expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
  const titleTop = rect(title).top;
  body.scrollTop = rect(pool).top - rect(body).top + body.scrollTop + 150;
  await expect.poll(() => body.scrollTop).toBeGreaterThan(0);
  // The title has not moved; the group's heading sits at the top of the scrolling body, under it.
  expect(rect(title).top).toBe(titleTop);
  expect(Math.abs(rect(pool).top - rect(body).top)).toBeLessThanOrEqual(1);
  expect(rect(pool).top).toBeGreaterThanOrEqual(rect(title).bottom - 1);
  // The first group's heading scrolled away with its rows.
  const always = page.getByRole("heading", { name: en.catalog.always }).element();
  expect(rect(always).bottom).toBeLessThanOrEqual(rect(body).top + 1);
  // The heading's fill is solid, so rows do not show through it.
  expect(getComputedStyle(pool).backgroundColor).not.toMatch(/rgba\(.*, 0(\.\d+)?\)$/u);
  await view.unmount();
});

test("the hover target is the whole row, and the hover card opens at once, to the left of the card", async () => {
  await i18nReady;
  await page.viewport(1280, 800);
  const view = await render(card(500));
  const trigger = row("Fixture Item 3");
  const line = trigger.element().closest("li")!;
  expect(rect(trigger.element()).left).toBe(rect(line).left);
  expect(rect(trigger.element()).right).toBe(rect(line).right);
  // The empty space at the row's far end opens it, with no delay: the card is there as soon as the
  // pointer is (the old delay was 350 ms).
  await hoverEdge("Fixture Item 3");
  const tip = page.getByRole("dialog", { name: "Fixture Item 3" });
  await expect.poll(() => tip.query(), { timeout: 150, interval: 10 }).not.toBeNull();
  const panel = rect(document.querySelector("section[aria-label]")!);
  const box = rect(tip.element());
  expect(box.right).toBeLessThanOrEqual(panel.left);
  // Aligned with the hovered row.
  expect(Math.abs(box.top - rect(line).top)).toBeLessThanOrEqual(2);
  // Leaving closes it at once.
  await userEvent.hover(page.getByRole("heading", { name: "Barrel, Fixture Tree" }));
  await expect.poll(() => tip.query(), { timeout: 300 }).toBeNull();
  await view.unmount();
});

test("the hover card flips to the right of the card only where the left has no room", async () => {
  await i18nReady;
  await page.viewport(1280, 800);
  const view = await render(card(40));
  await hoverEdge("Fixture Item 3");
  const tip = page.getByRole("dialog", { name: "Fixture Item 3" });
  await expect.element(tip).toBeVisible();
  const panel = rect(document.querySelector("section[aria-label]")!);
  const box = rect(tip.element());
  expect(box.left).toBeGreaterThanOrEqual(panel.right);
  expect(box.right).toBeLessThanOrEqual(window.innerWidth);
  await view.unmount();
});

test("a normal item's hover card has no scrollbar, also on a row low in the window", async () => {
  await i18nReady;
  await page.viewport(1280, 800);
  const view = await render(card(500));
  const body = scroller();
  body.scrollTop = body.scrollHeight;
  await hoverEdge("Fixture Item 12");
  const tip = page.getByRole("dialog", { name: "Fixture Item 12" });
  await expect.element(tip.getByText("Alchemy Ingredient")).toBeVisible();
  const details = tip.getByRole("region", { name: en.catalog.itemDetails }).element();
  // The whole card fits, and in the window.
  expect(details.scrollHeight).toBeLessThanOrEqual(details.clientHeight + 1);
  const box = rect(tip.element());
  expect(box.top).toBeGreaterThanOrEqual(0);
  expect(box.bottom).toBeLessThanOrEqual(window.innerHeight);
  await view.unmount();
});
