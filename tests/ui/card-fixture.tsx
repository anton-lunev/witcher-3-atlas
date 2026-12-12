import { RegistryContext } from "@effect/atom-react";
import { Schema } from "effect";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { page, userEvent } from "vitest/browser";
import { DEFAULT_LOCALE, lootAtom, stringsAtom } from "../../src/data/atlas-data.ts";
import { ITEM_DETAIL_SHARDS, itemShard } from "../../src/data/item-details.ts";
import { itemDetailsAtom } from "../../src/data/item-details-data.ts";
import type { ContainerDetails } from "../../src/data/catalog.ts";
import { ContainersFile, ItemDetailsFile, LootFile, StringsFile } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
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
export const registry = () =>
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

// The place card as the map shell lays it out: a column that caps the card's height. A floating
// card opens at half the window, as the desktop card does.
export const card = (
  left: number,
  options: {
    readonly floating?: boolean;
    readonly maxHeight?: number;
    readonly registry?: AtomRegistry.AtomRegistry;
    readonly short?: boolean;
    readonly title?: string;
    readonly width?: number;
    // The footer's one action; a card with none has no footer (docs/ui.md section 6.8).
    readonly footer?: boolean;
    // Gives the card its found box in the header's top left.
    readonly progressKey?: string;
  } = {},
) => (
  <RegistryContext.Provider value={options.registry ?? registry()}>
    <div
      style={{
        position: "fixed",
        left,
        bottom: 16,
        width: options.width ?? 620,
        maxHeight: options.maxHeight ?? 420,
        display: "flex",
        flexDirection: "column",
      }}
    >
      <FeatureCard
        title={options.title ?? "Barrel, Fixture Tree"}
        floating={options.floating ?? false}
        onGoInside={options.footer === false ? undefined : () => {}}
        onCopyLink={() => {}}
        onClose={() => {}}
        progressKey={options.progressKey}
        details={
          options.short === true ? undefined : (
            <div data-details className="mt-4 grid gap-2 px-3.5 text-w3-body w3-type-counter">
              <ContainerContents details={details} loot={loot} strings={strings} failed={false} />
            </div>
          )
        }
      />
    </div>
  </RegistryContext.Provider>
);

export const row = (name: string) =>
  page.getByRole("button", {
    name: en.catalog.itemIn
      .replace("{{name}}", name)
      .replace("{{section}}", en.catalog.rolls.replace("{{number}}", "1")),
  });
export const scroller = () =>
  document.querySelector<HTMLElement>("section[aria-label] > .overflow-y-auto")!;
export const rect = (element: Element) => element.getBoundingClientRect();
export const hoverEdge = (name: string) => {
  const box = rect(row(name).element());
  return userEvent.hover(row(name), { position: { x: box.width - 6, y: box.height / 2 } });
};
