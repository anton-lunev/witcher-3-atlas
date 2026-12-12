/// <reference types="@vitest/browser-playwright" />
import { RegistryContext } from "@effect/atom-react";
import { Schema } from "effect";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { DEFAULT_LOCALE, lootAtom, stringsAtom } from "../../src/data/atlas-data.ts";
import {
  ContainersFile,
  LootFile,
  type QuestId,
  StringId,
  StringsFile,
} from "../../src/data/schema.ts";
import { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import "../../src/index.css";
import { lootWays } from "../../src/items/loot-ways.ts";
import { LootSources } from "../../src/items/LootSources.tsx";
import { OpenQuest } from "../../src/quests/open-quest.ts";
import { ContainerContents } from "../../src/ui/CatalogDetails.tsx";

const QUEST = "A0000000-00000000-00000000-00000001";
const fill = (text: string, values: Record<string, string>) =>
  Object.entries(values).reduce((out, [key, value]) => out.replace(`{{${key}}}`, value), text);
const layer = { bundle: "fixture", depotPath: "fixture.w2l", contentHash: "0000000000000000" };
const guaranteed = (item: string) => ({
  item,
  quantity: { min: 1, max: 1 },
  odds: { _tag: "Guaranteed" as const },
});
const loot = Schema.decodeSync(LootFile)({
  files: [layer],
  items: [
    { id: "report", nameStringId: "9301", category: "misc", quest: false },
    { id: "bread", nameStringId: "9302", category: "edibles", quest: true },
  ],
  tables: [
    {
      id: "placed shelf",
      entries: [guaranteed("report")],
      rolls: { min: 1, max: 1 },
      source: 0,
      placed: true,
      giver: { _tag: "Quest" },
    },
    {
      id: "placed shelf~2",
      entries: [guaranteed("bread"), guaranteed("report")],
      rolls: { min: 2, max: 2 },
      source: 0,
      placed: true,
      giver: { _tag: "Quest", quest: QUEST },
    },
  ],
  quests: [{ id: QUEST, titleStringId: "9300" }],
});
const strings = Schema.decodeSync(StringsFile)({
  locale: "en",
  strings: { "9300": "The Fixture Errand", "9301": "Fixture Report", "9302": "Fixture Bread" },
});
// A shelf with no loot of its own, which two quests fill.
const file = Schema.decodeSync(ContainersFile)({
  region: "fixture-land",
  layers: [layer],
  templates: [{ path: "shelf.w2ent", params: [] }],
  floors: [],
  containers: [
    {
      className: "W3AnimatedContainer",
      id: "fixture-land/W3AnimatedContainer/fixture_shelf",
      kind: "other",
      position: { x: 0, y: 0, z: 0 },
      source: { layer: 0, chunk: 0 },
      template: 0,
      placed: ["placed shelf", "placed shelf~2"],
    },
  ],
});

test("a container shows what each quest puts in it, under the quest's link when the atlas names it", async () => {
  await i18nReady;
  const opened: Array<QuestId> = [];
  const registry = AtomRegistry.make({
    initialValues: [
      [stringsAtom(DEFAULT_LOCALE), AsyncResult.success(strings), { skipInitialRun: true }],
      [lootAtom, AsyncResult.success(loot), { skipInitialRun: true }],
    ],
  });
  const view = await render(
    <RegistryContext.Provider value={registry}>
      <OpenQuest value={(quest) => () => opened.push(quest)}>
        <ContainerContents
          details={{ file, container: file.containers[0]! }}
          loot={loot}
          strings={strings}
          failed={false}
        />
      </OpenQuest>
    </RegistryContext.Provider>,
  );
  const headings = page.getByRole("heading", { name: en.catalog.placed, exact: true });
  await expect.element(headings.nth(1)).toBeVisible();
  expect(page.getByText(en.catalog.empty).query()).toBeNull();
  expect(page.getByRole("heading", { name: en.catalog.always }).query()).toBeNull();
  // The named quest's group links its quest, named after the group.
  const link = page.getByRole("button", {
    name: fill(en.catalog.questLinkOf, {
      label: fill(en.catalog.questLink, { name: "The Fixture Errand" }),
      owner: fill(en.catalog.placedDuring, { quest: "The Fixture Errand" }),
    }),
  });
  // A pointer left over the first item opens its popover over the next group's quest link.
  await headings.first().hover();
  await link.click();
  expect(opened).toEqual([QUEST]);
  // Each line's name says which quest put it there, so the report in both groups differs.
  const line = (section: string) =>
    page.getByRole("button", {
      name: fill(en.catalog.itemIn, { name: "Fixture Report", section }),
    });
  await expect.element(line(en.catalog.placed)).toBeVisible();
  await expect
    .element(line(fill(en.catalog.placedDuring, { quest: "The Fixture Errand" })))
    .toBeVisible();
  await expect.element(page.getByText("Fixture Bread")).toBeVisible();
  await view.unmount();
});

test("the item view names the quests that put the item in a container, and says when one is unnamed", async () => {
  await i18nReady;
  const ways = lootWays(loot, Schema.decodeSync(StringId)("9301"));
  const view = await render(
    <OpenQuest value={(quest) => () => quest}>
      <LootSources ways={ways} strings={strings} soldOnMap={false} heldOnMap />
    </OpenQuest>,
  );
  await expect.element(page.getByRole("heading", { name: en.items.placedIn })).toBeVisible();
  await expect
    .element(
      page.getByRole("button", {
        name: fill(en.catalog.questLinkOf, {
          label: fill(en.catalog.questLink, { name: "The Fixture Errand" }),
          owner: en.items.placedIn,
        }),
      }),
    )
    .toBeVisible();
  await expect.element(page.getByText(en.items.placedUnknown)).toBeVisible();
  expect(page.getByRole("heading", { name: en.items.questLoot }).query()).toBeNull();
  await view.unmount();
});

test("two quests without a journal title each get a numbered group, so no name repeats", async () => {
  await i18nReady;
  const other = "A0000000-00000000-00000000-00000002";
  const third = "A0000000-00000000-00000000-00000003";
  const untitled = Schema.decodeSync(LootFile)({
    ...Schema.encodeSync(LootFile)(loot),
    tables: [
      { ...Schema.encodeSync(LootFile)(loot).tables[0]!, giver: { _tag: "Quest", quest: other } },
      { ...Schema.encodeSync(LootFile)(loot).tables[1]!, giver: { _tag: "Quest", quest: third } },
    ],
    quests: [{ id: other }, { id: third }],
  });
  const view = await render(
    <OpenQuest value={(quest) => () => quest}>
      <ContainerContents
        details={{ file, container: file.containers[0]! }}
        loot={untitled}
        strings={strings}
        failed={false}
      />
    </OpenQuest>,
  );
  const section = (number: string) =>
    fill(en.quests.numbered, {
      name: fill(en.catalog.placedDuring, { quest: en.gwent.unnamedQuest }),
      number,
    });
  for (const number of ["1", "2"]) {
    await expect
      .element(
        page.getByRole("button", {
          name: fill(en.catalog.questLinkOf, {
            label: fill(en.catalog.questLink, { name: en.gwent.unnamedQuest }),
            owner: section(number),
          }),
          exact: true,
        }),
      )
      .toBeVisible();
    await expect
      .element(
        page.getByRole("button", {
          name: fill(en.catalog.itemIn, { name: "Fixture Report", section: section(number) }),
          exact: true,
        }),
      )
      .toBeVisible();
  }
  await view.unmount();
});
