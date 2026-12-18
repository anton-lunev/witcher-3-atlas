/// <reference types="@vitest/browser-playwright" />
// A selected row's line (docs/ui.md section 6.25, Where else): where the item is when this region
// has none of it, where to get the diagram that crafts it, and the same selection in another region.
import { Schema } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { agent } from "../../src/agent.ts";
import { AtlasEntry, SaveSnapshot, SearchFile } from "../../src/data/schema.ts";
import i18n from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
import { clusterMembers } from "../../src/map/features.ts";
import { DEFAULT_FILTERS } from "../../src/state/preferences.ts";
import { CHEST, LOOT_REQUEST, openRegion, param, prepare, SMITH } from "../agent/fixture.ts";
import { fill, serve } from "../browser.ts";
import { historyIndex, inOpenMap, openApp, restoreUrl } from "../open-app.ts";
import { watchItemMap } from "../routes/item-map.ts";
import {
  clearSaves,
  holdFile,
  SAVE_FILES,
  saveSource,
  snapshot,
  storeSave,
} from "../saves/save-fixture.ts";

const STRINGS = "/data/strings/en.cccccccccccccccc.json";
const atlas = Schema.decodeUnknownSync(AtlasEntry)(SAVE_FILES["/atlas.json"]);
const SEARCH = `/${atlas.search ?? ""}`;
const search = Schema.encodeSync(SearchFile)(
  Schema.decodeUnknownSync(SearchFile)(SAVE_FILES[SEARCH]),
);
const MAP = "9000703";
const CHARM = "9000796";
const BLADE = "9000797";
const mapAt = search.items.findIndex((item) => item.nameStringId === MAP);
const coin = search.items.find((item) => item.nameStringId === "9000704");
if (coin === undefined) throw new Error("The fixture has no coin");
const { mayHold: _, crafted: __, ...plain } = coin;
const bare = { ...plain, sold: [], found: [], picked: [] };
const smith = search.spots.length;
// A second region whose smith sells the charm and the map; the map is the blade's diagram.
const FILES: Readonly<Record<string, unknown>> = {
  ...SAVE_FILES,
  [STRINGS]: {
    ...(SAVE_FILES[STRINGS] as object),
    strings: {
      ...(SAVE_FILES[STRINGS] as { strings: object }).strings,
      [CHARM]: "Fixture Charm",
      [BLADE]: "Fixture Blade",
    },
  },
  [SEARCH]: {
    ...search,
    regions: [...search.regions, "other-land"],
    spots: [
      ...search.spots,
      {
        _tag: "Merchant",
        region: search.regions.length,
        sel: "other-land/Blacksmith/smith",
        pinType: "Blacksmith",
        kinds: ["Blacksmith"],
        x: 5,
        y: 5,
      },
    ],
    items: [
      ...search.items.map((item, at) =>
        at === mapAt
          ? { ...item, category: "crafting_schematic", sold: [...item.sold, smith] }
          : item,
      ),
      { ...bare, nameStringId: CHARM, sold: [smith] },
      { ...bare, nameStringId: BLADE, crafted: [mapAt] },
    ],
  },
};

let itemMap: ReturnType<typeof watchItemMap>;
beforeEach(async () => {
  await prepare();
  serve(FILES);
  itemMap = watchItemMap();
});
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await clearSaves();
  if (i18n.language !== "en") await i18n.changeLanguage("en");
  document.documentElement.removeAttribute("dir");
});

const row = (name: string) =>
  page.getByRole("button", { name: fill(en.items.browse.choose, { name }), exact: true });
const shown = (name: string, summary: string) =>
  page.getByRole("button", {
    name: fill(en.items.selected.show, { name, region: "Other Land", summary }),
    exact: true,
  });
const merchant = fill(en.items.browse.kind.sold_one, { formatted: 1 });

test("a keyboard region change keeps a later page and focuses its selected row", async () => {
  const extra = Array.from({ length: 101 }, (_, at) => String(9100000 + at));
  serve({
    ...FILES,
    [STRINGS]: {
      ...(FILES[STRINGS] as object),
      strings: {
        ...(FILES[STRINGS] as { strings: object }).strings,
        ...Object.fromEntries(extra.map((id) => [id, `Another ${id}`])),
      },
    },
    [SEARCH]: {
      ...(FILES[SEARCH] as object),
      items: [
        ...(FILES[SEARCH] as typeof search).items,
        ...extra.map((nameStringId) => ({ ...bare, nameStringId, sold: [smith] })),
      ],
    },
  });
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await page.getByRole("tab", { name: en.items.browse.tab }).click();
  await page.getByRole("button", { name: /^Show \d+ more \(/ }).click();
  const charm = row("Fixture Charm");
  await charm.click();
  await userEvent.keyboard("{Tab}{Tab}");
  await expect.element(shown("Fixture Charm", merchant)).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => location.pathname).toBe("/other-land");
  await expect.element(charm).toHaveAttribute("aria-current", "true");
  await expect.element(charm).toHaveFocus();
  history.back();
  await expect.poll(() => location.pathname).toBe("/fixture-land");
  await expect.element(charm).toHaveFocus();
});

const select = async (name: string) => {
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await page.getByRole("tab", { name: en.items.browse.tab }).click();
  await row(name).click();
  await expect.element(row(name)).toHaveAttribute("aria-current", "true");
};

test("an item only another region has says so, and its region keeps the selection", async () => {
  await select("Fixture Charm");
  await expect
    .element(row("Fixture Charm"))
    .toHaveAccessibleDescription(
      new RegExp(fill(en.items.selected.notHere, { region: "Fixture Land" })),
    );
  expect(itemMap.highlighted()).toEqual([]);
  const before = historyIndex();
  const label = fill(en.items.selected.show, {
    name: "Fixture Charm",
    region: "Other Land",
    summary: merchant,
  });
  const result = await agent.act({ steps: [{ ref: label, action: "press" }] });
  expect(result.ok, result.error?.message).toBe(true);
  await expect.poll(() => location.pathname).toBe("/other-land");
  expect(param("item")).toBe(CHARM);
  expect(historyIndex()).toBe(before + 1);
  // The list stays open with the row selected, and the smith's pin is the highlight.
  await expect.element(row("Fixture Charm")).toHaveAttribute("aria-current", "true");
  await expect.poll(() => itemMap.highlighted().length).toBe(1);
  expect(row("Fixture Charm").element().getAttribute("aria-describedby")).toBeNull();
  history.back();
  await expect.poll(() => location.pathname).toBe("/fixture-land");
  await expect.element(row("Fixture Charm")).toHaveAttribute("aria-current", "true");
});

test("a crafted item highlights where its diagram is and names the diagram's other regions", async () => {
  await select("Fixture Blade");
  // The smith here sells the map; the blade itself is nowhere.
  await expect.poll(itemMap.highlighted).toEqual([SMITH]);
  await expect
    .element(row("Fixture Blade"))
    .toHaveAccessibleDescription(
      new RegExp(
        `${fill(en.items.selected.crafted, { name: "Fixture Map" })}.*${fill(en.items.selected.here, { summary: merchant })}`,
      ),
    );
  await expect.element(shown("Fixture Map", merchant)).toBeVisible();
  await expect
    .element(page.getByText(fill(en.items.selected.notHere, { region: "Fixture Land" })))
    .not.toBeInTheDocument();
  await shown("Fixture Map", merchant).click();
  await expect.poll(() => location.pathname).toBe("/other-land");
  await expect.poll(() => itemMap.highlighted().length).toBe(1);
  await expect.element(row("Fixture Blade")).toHaveAttribute("aria-current", "true");
});

test("the agent can follow a diagram from an isolated set row and return to the set", async () => {
  const items = `[${CHARM},${BLADE}]`;
  await openApp(`/fixture-land?items=${encodeURIComponent(items)}`);
  const blade = page.getByRole("button", {
    name: fill(en.items.set.choose, { name: "Fixture Blade" }),
  });
  await blade.click();
  const label = fill(en.items.selected.show, {
    name: "Fixture Map",
    region: "Other Land",
    summary: merchant,
  });
  await expect.element(shown("Fixture Map", merchant)).toBeVisible();
  const names = agent
    .snapshot()
    .filter((entry) => !entry.offPage)
    .map((entry) => entry.label);
  expect(names.filter((name) => name === label)).toHaveLength(1);
  const result = await agent.act({ steps: [{ ref: label, action: "press" }] });
  expect(result.ok, result.error?.message).toBe(true);
  await expect.poll(() => location.pathname).toBe("/other-land");
  await expect.element(blade).toHaveFocus();
  expect(param("item")).toBe(BLADE);
  expect(param("items")).toBeNull();
  await expect.poll(() => inOpenMap(5, 5)).toBe(true);
  await blade.click();
  await expect.poll(() => param("items")).toBe(items);
  history.back();
  await expect.poll(() => location.pathname).toBe("/fixture-land");
  await expect.element(blade).toHaveAttribute("aria-current", "true");
});

test("a narrow RTL phone fits Russian source text and returns to the Items tab at peek", async () => {
  await page.viewport(320, 720);
  await select("Fixture Blade");
  await i18n.changeLanguage("ru");
  document.documentElement.dir = "rtl";
  const link = page.getByRole("button", {
    name: fill(ru.items.selected.show, {
      name: "Fixture Map",
      region: "Other Land",
      summary: fill(ru.items.browse.kind.sold_one, { formatted: 1 }),
    }),
  });
  await expect.element(link).toBeVisible();
  const line = link.element().closest("li")!;
  expect(line.scrollWidth).toBeLessThanOrEqual(line.clientWidth);
  await link.click();
  await expect.poll(() => location.pathname).toBe("/ru/other-land");
  await expect.element(page.getByRole("tab", { name: ru.items.browse.tab })).toHaveFocus();
  await expect.poll(() => param("res")).not.toBeNull();
  expect(param("item")).toBe(BLADE);
  expect(document.querySelector('[data-map-cover="bottom"]')!.clientHeight).toBeLessThan(150);
});

test("Hide found does not hide a requested diagram from the rendered clusters", async () => {
  localStorage.setItem("atlas.filters", JSON.stringify({ ...DEFAULT_FILTERS, hideFound: true }));
  localStorage.setItem(
    "atlas.progress",
    JSON.stringify({
      version: 1,
      entries: { [`feature:${SMITH}`]: { manual: { source: "manual", state: "found" } } },
    }),
  );
  await select("Fixture Blade");
  await expect
    .poll(() => itemMap.highlight()?.getSource()?.getFeatures().flatMap(clusterMembers))
    .toEqual([SMITH]);
});

const regional = FILES[SEARCH] as typeof search;
test("an item can be sold elsewhere and crafted from same-name diagrams or one without a place", async () => {
  const other = "9000798";
  const nowhere = "9000799";
  serve({
    ...FILES,
    [STRINGS]: {
      ...(FILES[STRINGS] as object),
      strings: {
        ...(FILES[STRINGS] as { strings: object }).strings,
        [other]: "Fixture Map",
        [nowhere]: "Lost Plan",
      },
    },
    [SEARCH]: {
      ...regional,
      items: [
        ...regional.items.map((item) =>
          item.nameStringId === BLADE
            ? {
                ...item,
                sold: [smith],
                crafted: [mapAt, regional.items.length, regional.items.length + 1],
              }
            : item,
        ),
        { ...bare, nameStringId: other, category: "crafting_schematic", sold: [smith] },
        { ...bare, nameStringId: nowhere, category: "crafting_schematic", crafted: [mapAt] },
      ],
    },
  });
  await select("Fixture Blade");
  const names = agent
    .snapshot()
    .filter((entry) => !entry.offPage && entry.label?.includes("in Other Land,"))
    .map((entry) => entry.label);
  expect(names).toHaveLength(3);
  expect(new Set(names).size).toBe(3);
  await expect.element(shown("Fixture Blade", merchant)).toBeVisible();
  await expect
    .element(row("Fixture Blade"))
    .toHaveAccessibleDescription(/Lost Plan.*No place on the map/);
});

const learn = () =>
  storeSave(
    saveSource({
      snapshot: Schema.decodeSync(SaveSnapshot)({
        ...Schema.encodeSync(SaveSnapshot)(snapshot),
        knownRecipes: ["fixture_map"],
      }),
    }),
  );

test("a learned diagram says so and draws no diagram pins", async () => {
  await learn();
  await select("Fixture Blade");
  await expect.element(page.getByText(en.items.selected.learned)).toBeVisible();
  await expect.element(shown("Fixture Map", merchant)).not.toBeInTheDocument();
  expect(itemMap.highlighted()).toEqual([]);
});

test("unread recipes keep diagram sources visible and their learned state unknown", async () => {
  await storeSave(
    saveSource({ snapshot: { ...snapshot, unread: [{ part: "recipes", reason: "damaged" }] } }),
  );
  await select("Fixture Blade");
  await expect.element(row("Fixture Map")).toHaveAccessibleDescription(/Learned recipes unknown/u);
  await expect.element(shown("Fixture Map", merchant)).toBeVisible();
  await expect.poll(itemMap.highlighted).toEqual([SMITH]);
});

test("manual marks ignore a saved recipe", async () => {
  await learn();
  localStorage.setItem("atlas.saveChoice", JSON.stringify({ mode: "manual" }));
  await select("Fixture Blade");
  await expect.element(shown("Fixture Map", merchant)).toBeVisible();
  await expect.poll(itemMap.highlighted).toEqual([SMITH]);
});

test("isolating a learned set item removes the diagram from the open merchant card", async () => {
  await learn();
  const items = encodeURIComponent(`[${CHARM},${BLADE}]`);
  await openApp(`/fixture-land?items=${items}&sel=${SMITH}`);
  const note = page.getByText(fill(en.items.set.note.sold, { item: "Fixture Map" }), {
    exact: false,
  });
  await expect.element(note).toBeVisible();
  await page
    .getByRole("button", { name: fill(en.items.set.choose, { name: "Fixture Blade" }) })
    .click();
  await expect.element(page.getByText(en.items.selected.learned)).toBeVisible();
  expect(note.query()).toBeNull();
});

test("a late recipe lookup keeps the item's own place and drops only the diagram", async () => {
  await learn();
  const chest = search.spots.findIndex((spot) => spot._tag === "Container" && spot.sel === CHEST);
  const release = holdFile(
    serve({
      ...FILES,
      [SEARCH]: {
        ...regional,
        items: regional.items.map((item) =>
          item.nameStringId === BLADE ? { ...item, found: [chest], sold: [smith] } : item,
        ),
      },
    }),
    LOOT_REQUEST,
  );
  await select("Fixture Blade");
  expect(shown("Fixture Blade", merchant).query()).toBeNull();
  expect(itemMap.highlighted()).not.toContain(SMITH);
  release(Response.json(FILES[LOOT_REQUEST]));
  await expect.element(page.getByText(en.items.selected.learned)).toBeVisible();
  await expect.poll(itemMap.highlighted).toEqual([CHEST]);
});
