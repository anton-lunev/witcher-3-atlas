/// <reference types="@vitest/browser-playwright" />
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { agent } from "../../src/agent.ts";
import { OwnedCheck } from "../../src/gwent/OwnedCheck.tsx";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { fill, layerOf, manifestOf, serve } from "../browser.ts";
import { featureJson } from "../builders.ts";
import { quiet } from "../browser.ts";
import { FILES, PLACES, param, prepare } from "../agent/fixture.ts";
import { card, inOpenMap, map, openApp, restoreUrl } from "../open-app.ts";

vi.mock(import("../../src/gwent/OwnedCheck.tsx"), { spy: true });

const PIN = "fixture-land/GwentPlayer/fixture_innkeeper";
const MERCHANT = "fixture-land/Innkeeper/fixture_innkeeper";
const GUARD = "other-land/GwentPlayer/fixture_guard";
const GWENT = "data/gwent.1212121212121212.json";
const STRINGS = "/data/strings/en.cccccccccccccccc.json";
const block = { bundle: "startup.bundle", depotPath: "quests/fixture.w2phase", chunk: 4 };
const cardJson = (
  id: string,
  index: number,
  nameStringId: string | undefined,
  faction: string,
  sources: ReadonlyArray<object>,
  origins: ReadonlyArray<object> = [],
) => ({
  id,
  index,
  ...(nameStringId === undefined ? {} : { nameStringId }),
  faction,
  power: 5,
  types: ["Melee"],
  origins,
  sources,
  source: 0,
});

// Two regions: the innkeeper sells the hero card and plays for random cards here, the guard plays
// for the hero and the far card in the other region.
const files: Readonly<Record<string, unknown>> = {
  ...FILES,
  "/atlas.json": {
    ...(FILES["/atlas.json"] as object),
    regions: [
      {
        id: "fixture-land",
        manifest: "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json",
        nameStringIds: ["9000000"],
      },
      {
        id: "other-land",
        manifest: "data/regions/other-land/manifest.aaaaaaaaaaaaaaaa.json",
        nameStringIds: ["9000960"],
      },
    ],
    gwent: GWENT,
  },
  "/data/regions/fixture-land/features.0000000000000000.json": {
    region: "fixture-land",
    features: [
      ...PLACES,
      featureJson("fixture_innkeeper", "GwentPlayer", 60, -40, { nameStringId: "9000803" }),
    ],
  },
  "/data/regions/other-land/manifest.aaaaaaaaaaaaaaaa.json": manifestOf("other-land", [
    layerOf("regional"),
  ]),
  "/data/regions/other-land/features.0000000000000000.json": {
    region: "other-land",
    features: [
      {
        ...featureJson("fixture_guard", "GwentPlayer", 10, 20, { nameStringId: "9000961" }),
        id: GUARD,
      },
    ],
  },
  [`/${GWENT}`]: {
    files: [
      { bundle: "startup.bundle", depotPath: "gameplay/items/def_gwint.xml", contentHash: "0" },
    ],
    factions: [
      { faction: "Nilfgaard", nameStringId: "9000950" },
      { faction: "NorthernRealms", nameStringId: "9000951" },
    ],
    cards: [
      cardJson("fixture_hero", 1, "9000952", "Nilfgaard", [
        { _tag: "Won", player: "fixture_guard", deck: "FixtureDeck" },
        { _tag: "Stock", table: "_store__fixture_inn", merchants: [MERCHANT] },
      ]),
      cardJson("fixture_far", 2, "9000953", "Nilfgaard", [
        { _tag: "Won", player: "fixture_guard", deck: "FixtureDeck" },
      ]),
      cardJson("fixture_ballista", 1, "9000954", "NorthernRealms", []),
      cardJson("fixture_fog", 1, "9000955", "Neutral", [], [{ area: "Random", copies: 1 }]),
      cardJson("fixture_nameless", 2, undefined, "Neutral", []),
    ],
    decks: [{ id: "FixtureDeck", faction: "Nilfgaard", source: 0 }],
    players: [
      {
        id: "fixture_innkeeper",
        templates: ["fixtures/merchants/fixture_innkeeper.w2ent"],
        games: [{ deck: "FixtureDeck", rewards: [], randomReward: true, source: block }],
        features: [PIN],
        merchants: [{ feature: PIN, merchant: MERCHANT }],
      },
      {
        id: "fixture_guard",
        templates: ["fixtures/characters/fixture_guard.w2ent"],
        games: [
          {
            deck: "FixtureDeck",
            rewards: ["fixture_hero", "fixture_far"],
            randomReward: false,
            source: block,
          },
        ],
        features: [GUARD],
      },
    ],
    games: [],
  },
  [STRINGS]: {
    locale: "en",
    strings: {
      ...(FILES[STRINGS] as { strings: object }).strings,
      "9000950": "Nilfgaardian Empire",
      "9000951": "Northern Realms",
      "9000952": "Fixture Hero",
      "9000953": "Fixture Far Card",
      "9000954": "Fixture Ballista",
      "9000955": "Fixture Fog",
      "9000960": "Other Land",
      "9000961": "Fixture Guard",
    },
  },
};

beforeEach(async () => {
  await prepare();
  serve(files);
});
afterEach(() => {
  unmount = async () => {};
  vi.restoreAllMocks();
  restoreUrl();
});

// A reload: the open page goes before the next one renders.
let unmount = async (): Promise<void> => {};
const openRegion = async (url: string) => {
  await unmount();
  const { screen } = await openApp(url);
  unmount = () => screen.unmount();
  await expect.element(map()).toBeVisible();
  await quiet();
};

const act = async (...steps: Array<{ ref: string; action: string; args?: Array<unknown> }>) => {
  const result = await agent.act({ steps });
  expect(result.ok, result.error?.message).toBe(true);
};
const HERO = "9000952";
const FOG = "9000955";
const panel = () => page.getByRole("region", { name: en.gwent.checklist.heading });
const tab = (name: string) => page.getByRole("tab", { name, exact: true });
const itemView = (name: string) =>
  page.getByRole("region", { name: fill(en.items.heading, { name }) });
const owned = (name: string) => fill(en.gwent.checklist.owned, { name });
const choose = (name: string) => fill(en.gwent.checklist.choose, { name });
// A card's row: the label that ticks Owned, and the pin that opens where to get it.
const row = (name: string) =>
  panel()
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: choose(name), exact: true }) });
const total = (count: number) =>
  panel().getByText(fill(en.gwent.checklist.total, { owned: count, total: 5 }));

const openChecklist = async () => {
  await act({ ref: en.layout.choose, action: "setValue", args: ["gwent"] });
  await expect.element(panel()).toBeVisible();
};

test("a mark updates only its own checkbox and filtering reuses surviving rows", async () => {
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await openChecklist();
  await expect.element(total(0)).toBeVisible();
  const renders = vi.mocked(OwnedCheck);
  expect(renders).toHaveBeenCalled();
  renders.mockClear();
  await panel()
    .getByRole("checkbox", { name: owned("Fixture Hero") })
    .click();
  await expect.element(total(1)).toBeVisible();
  expect(new Set(renders.mock.calls.map(([props]) => props.card))).toEqual(
    new Set(["fixture_hero"]),
  );
  renders.mockClear();
  await panel().getByRole("searchbox").fill("hero");
  await expect.poll(() => panel().getByRole("listitem").elements().length).toBe(1);
  expect(renders).not.toHaveBeenCalled();
});

test("on a desktop the Gwent cards tab lists the decks with their totals and keeps the owned marks", async () => {
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await openChecklist();
  await expect.element(tab(en.gwent.checklist.heading)).toHaveAttribute("aria-selected", "true");
  await expect.element(total(0)).toBeVisible();
  await expect.element(panel().getByRole("button", { name: /Nilfgaardian Empire/u })).toBeVisible();
  await expect
    .element(row("Fixture Ballista").getByText(en.gwent.checklist.noSourceShort))
    .toBeVisible();
  await expect.element(row("Fixture Fog").getByText(en.gwent.checklist.kind.random)).toBeVisible();
  await act({ ref: owned("Fixture Hero"), action: "setChecked", args: [true] });
  await expect.element(total(1)).toBeVisible();
  await expect.poll(() => localStorage.getItem("atlas.progress")).toContain("gwent:fixture_hero");
  // Hide owned leaves the totals and drops the row.
  await act({ ref: en.gwent.checklist.hideOwned, action: "setChecked", args: [true] });
  await expect
    .element(panel().getByRole("button", { name: choose("Fixture Hero") }))
    .not.toBeInTheDocument();
  await act({ ref: en.gwent.checklist.hideOwned, action: "setChecked", args: [false] });
  await act({ ref: en.gwent.checklist.filter, action: "setValue", args: ["ballista"] });
  await expect
    .element(panel().getByRole("button", { name: choose("Fixture Far Card") }))
    .not.toBeInTheDocument();
  await act({ ref: en.gwent.checklist.filter, action: "setValue", args: [""] });

  // The mark outlives a reload, and the tab stays chosen.
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await expect.element(page.getByRole("checkbox", { name: owned("Fixture Hero") })).toBeChecked();
  await expect.element(total(1)).toBeVisible();
  expect(localStorage.getItem("atlas.leftTab")).toBe('"gwent"');
});

test("a press anywhere on a card's row ticks Owned, and the row's pin is its own Tab stop", async () => {
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await openChecklist();
  const check = page.getByRole("checkbox", { name: owned("Fixture Hero") });
  const where = page.getByRole("button", { name: choose("Fixture Hero"), exact: true });
  await row("Fixture Hero").getByText("Fixture Hero", { exact: true }).click();
  await expect.element(check).toBeChecked();
  await expect.element(total(1)).toBeVisible();
  await expect.poll(() => param("item")).toBeNull();
  // A press on the box itself toggles once, not twice through its row.
  await check.click();
  await expect.element(check).not.toBeChecked();
  await check.click();
  await userEvent.tab();
  await expect.element(where).toHaveFocus();
  await userEvent.tab({ shift: true });
  await expect.element(check).toHaveFocus();
  // Both are bridge controls of their own name, and the pin keeps the row's full height, 44 px wide.
  const names = agent
    .snapshot()
    .filter((entry) => entry.offPage !== true)
    .map((entry) => entry.label);
  expect(names.filter((name) => name === owned("Fixture Hero"))).toHaveLength(1);
  expect(names.filter((name) => name === choose("Fixture Hero"))).toHaveLength(1);
  const pin = where.element().getBoundingClientRect();
  const line = row("Fixture Hero").element().getBoundingClientRect();
  expect(pin.width).toBe(44);
  expect(pin.height).toBe(line.height);
  expect(line.height).toBeGreaterThanOrEqual(44);
  expect(Math.abs(pin.right - line.right)).toBeLessThanOrEqual(0.5);
});

test("a nameless card offers Owned without appearing to be the current card", async () => {
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await openChecklist();
  const check = page.getByRole("checkbox", { name: owned("fixture_nameless") });
  await expect.element(check).toBeVisible();
  const row = check.element().closest("li");
  expect(row?.hasAttribute("data-current")).toBe(false);
  expect(page.getByRole("button", { name: choose("fixture_nameless") }).query()).toBeNull();
});

test("a card's Show where to get opens its item view, Clear returns to the tab, and a place's card says how", async () => {
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await openChecklist();
  await act({ ref: choose("Fixture Hero"), action: "press" });
  await expect.poll(() => param("item")).toBe(HERO);
  const view = itemView("Fixture Hero");
  await expect
    .element(view.getByText(fill(en.items.here, { summary: "Sold by 1 merchant" })))
    .toBeVisible();
  // The view takes the tabs' place while it is open.
  await expect.element(panel()).not.toBeInTheDocument();
  // It closes with the place card's frameless 44 px ×, 4 px inside the frame's top right.
  const clear = view.getByRole("button", {
    name: fill(en.items.closeLabel, { heading: fill(en.items.heading, { name: "Fixture Hero" }) }),
  });
  const x = clear.element().getBoundingClientRect();
  const frame = view.element().getBoundingClientRect();
  expect([x.width, x.height]).toEqual([44, 44]);
  expect(frame.right - x.right).toBe(4);
  expect(x.top - frame.top).toBe(4);
  expect(clear.element().textContent).toBe("");
  await expect.poll(() => [param("x"), param("y")]).not.toEqual(["0", "0"]);
  await act({
    ref: fill(en.items.closeLabel, { heading: fill(en.items.heading, { name: "Fixture Hero" }) }),
    action: "press",
  });
  await expect.poll(() => param("item")).toBeNull();
  await expect.element(panel()).toBeVisible();
  await expect.element(tab(en.gwent.checklist.heading)).toHaveFocus();

  // The innkeeper's own card names the card in view.
  await openRegion(`/fixture-land?x=60&y=-40&res=0.5&item=${HERO}&sel=${MERCHANT}`);
  await expect
    .element(card().getByText(fill(en.gwent.checklist.note.sold, { card: "Fixture Hero" })))
    .toBeVisible();

  const other = fill(en.items.regionLabel, { region: "Other Land", summary: "Won from 1 player" });
  await act({ ref: other, action: "press" });
  await expect.poll(() => [location.pathname, param("item")]).toEqual(["/other-land", HERO]);
  await expect
    .element(
      itemView("Fixture Hero").getByText(fill(en.items.here, { summary: "Won from 1 player" })),
    )
    .toBeVisible();
});

test("a card only a random win gives has the random players as its sources", async () => {
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await openChecklist();
  await act({ ref: choose("Fixture Fog"), action: "press" });
  await expect.poll(() => param("item")).toBe(FOG);
  const summary = fill(en.items.randomFromCount_one, { formatted: 1 });
  await expect
    .element(itemView("Fixture Fog").getByText(fill(en.items.here, { summary })))
    .toBeVisible();
  await openRegion(`/fixture-land?x=60&y=-40&res=0.5&item=${FOG}&sel=${MERCHANT}`);
  await expect
    .element(card().getByText(fill(en.gwent.checklist.note.random, { card: "Fixture Fog" })))
    .toBeVisible();
});

test("on a phone the Gwent tab ticks a card, and choosing one lowers the sheet before the fit", async () => {
  await page.viewport(414, 896);
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await openChecklist();
  await expect.element(tab(en.gwent.checklist.tab)).toHaveAttribute("aria-selected", "true");
  const handle = page.getByRole("button", { name: en.layout.handle });
  await expect.element(handle).toHaveAttribute("data-snap-point", "0.5");
  await act({ ref: owned("Fixture Far Card"), action: "setChecked", args: [true] });
  await expect.element(total(1)).toBeVisible();
  await act({ ref: choose("Fixture Hero"), action: "press" });
  await expect.poll(() => param("item")).toBe(HERO);
  await expect.element(handle).toHaveAttribute("data-snap-point", "6.5rem");
  await expect.element(itemView("Fixture Hero")).toBeVisible();
  // Fitted into the map between the item panel and the sheet's peek: no panel covers the innkeeper.
  await expect.poll(() => inOpenMap(60, -40)).toBe(true);
});

test("an owned mark is exported, and an import keeps the atlas's cards and skips unknown ones", async () => {
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await openChecklist();
  await act({ ref: owned("Fixture Hero"), action: "setChecked", args: [true] });
  // Progress settings sit in the Filters tab.
  await act({ ref: en.layout.choose, action: "setValue", args: ["filters"] });
  await act({ ref: en.progress.settings, action: "press" });
  const settings = page.getByRole("dialog", { name: en.progress.title });
  const createUrl = vi.spyOn(URL, "createObjectURL");
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  await act({ ref: en.progress.export, action: "press" });
  const blob = createUrl.mock.calls[0]?.[0];
  expect(blob).toBeInstanceOf(Blob);
  const backup = JSON.parse(await (blob as Blob).text());
  expect(backup.entries["gwent:fixture_hero"].manual.state).toBe("found");

  const fileInput = settings.element().querySelector<HTMLInputElement>('input[type="file"]');
  if (fileInput === null) throw new Error("Missing progress file input");
  const entry = { manual: { source: "manual", state: "found" } };
  await userEvent.upload(
    fileInput,
    new File(
      [
        JSON.stringify({
          ...backup,
          entries: { "gwent:fixture_far": entry, "gwent:fixture_unknown": entry },
        }),
      ],
      "progress.json",
      { type: "application/json" },
    ),
  );
  await act({ ref: en.progress.merge, action: "press" });
  await expect
    .element(settings.getByText(fill(en.progress.skipped_one, { number: 1 })))
    .toBeVisible();
  const stored = () => JSON.parse(localStorage.getItem("atlas.progress") ?? "{}").entries;
  await expect
    .poll(() => Object.keys(stored()).toSorted())
    .toEqual(["gwent:fixture_far", "gwent:fixture_hero"]);
  await act({ ref: en.progress.title, action: "press", args: [en.progress.close] });
  await expect.element(settings).not.toBeInTheDocument();
  await openChecklist();
  await expect.element(total(2)).toBeVisible();
  const hero = panel().getByRole("checkbox", { name: owned("Fixture Hero") });
  const far = panel().getByRole("checkbox", { name: owned("Fixture Far Card") });
  await expect.element(hero).toBeChecked();
  await expect.element(far).toBeChecked();

  await act({ ref: en.layout.choose, action: "setValue", args: ["filters"] });
  await act({ ref: en.progress.settings, action: "press" });
  await act({ ref: en.progress.reset, action: "press" });
  await settings.getByRole("button", { name: en.progress.clear, exact: true }).click();
  await expect.element(settings.getByText(en.progress.resetDone)).toBeVisible();
  await act({ ref: en.progress.title, action: "press", args: [en.progress.close] });
  await openChecklist();
  await expect.element(total(0)).toBeVisible();
  await expect.element(hero).not.toBeChecked();
  await expect.element(far).not.toBeChecked();
});
