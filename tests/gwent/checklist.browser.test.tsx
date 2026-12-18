/// <reference types="@vitest/browser-playwright" />
import { Schema } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { agent } from "../../src/agent.ts";
import { SaveSnapshot } from "../../src/data/schema.ts";
import i18n from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
import { GWENT_CARD_PART_NAMES } from "../../src/ui/ui-element-names.ts";
import { fill, gameSymbols, layerOf, manifestOf, settled, serve } from "../browser.ts";
import { featureJson } from "../builders.ts";
import { FILES, PLACES, param, prepare } from "../agent/fixture.ts";
import { card, inOpenMap, map, openApp, restoreUrl } from "../open-app.ts";
import { watchItemMap } from "../routes/item-map.ts";
import { clearSaves, saveSource, snapshot, storeSave } from "../saves/save-fixture.ts";
import { act } from "../agent/bridge.ts";

const PIN = "fixture-land/GwentPlayer/fixture_innkeeper";
const MERCHANT = "fixture-land/Innkeeper/fixture_innkeeper";
const GUARD = "other-land/GwentPlayer/fixture_guard";
const GWENT = "data/gwent.1212121212121212.json";
const STRINGS = "/data/strings/en.cccccccccccccccc.json";
const UI = "data/ui-elements.2222222222222222.json";
const parts = gameSymbols(
  Object.fromEntries(GWENT_CARD_PART_NAMES.map((name) => [name, [197, 362] as const])),
);
const picture = {
  large: "data/gwent/fixture.1111111111111111.webp",
  small: "data/gwent/fixture-small.2222222222222222.webp",
};
const block = { bundle: "startup.bundle", depotPath: "quests/fixture.w2phase", chunk: 4 };
const cardJson = (
  id: string,
  index: number,
  nameStringId: string | undefined,
  faction: string,
  sources: ReadonlyArray<object>,
  origins: ReadonlyArray<object> = [],
  { power = 5, types = ["Creature", "Melee"] }: { power?: number; types?: Array<string> } = {},
) => ({
  id,
  index,
  ...(nameStringId === undefined ? {} : { nameStringId }),
  faction,
  power,
  types,
  origins,
  sources,
  source: 0,
});

// Two regions: the innkeeper sells the hero card and plays for random cards here, the guard plays
// for the hero and the far card in the other region.
const files = {
  ...FILES,
  [`/${UI}`]: { sources: [], frames: [], symbols: [...parts.symbols.values()], bitmaps: [] },
  "/atlas.json": {
    ...(FILES["/atlas.json"] as object),
    uiElements: UI,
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
      // In the game's order the hero, the far card, the archer, then the brute; by row and power
      // the close-combat hero, brute and far card, then the ranged archer.
      cardJson(
        "fixture_hero",
        1,
        "9000952",
        "Nilfgaard",
        [
          { _tag: "Won", player: "fixture_guard", deck: "FixtureDeck" },
          { _tag: "Stock", table: "_store__fixture_inn", merchants: [MERCHANT] },
        ],
        [],
        { power: 10, types: ["Creature", "Hero", "Melee"] },
      ),
      cardJson("fixture_far", 2, "9000953", "Nilfgaard", [
        { _tag: "Won", player: "fixture_guard", deck: "FixtureDeck" },
      ]),
      {
        ...cardJson("fixture_archer", 3, "9000956", "Nilfgaard", [], [], {
          power: 7,
          types: ["Creature", "Ranged"],
        }),
        face: { badge: "Default", row: "Ranged" },
        picture,
        abilityTitleStringId: "9000963",
        abilityStringId: "9000964",
        descriptionStringId: "9000965",
      },
      cardJson("fixture_brute", 4, "9000957", "Nilfgaard", [], [], { power: 8 }),
      cardJson("fixture_ballista", 10, "9000954", "NorthernRealms", [], [], {
        power: 6,
        types: ["Creature", "Siege"],
      }),
      cardJson("fixture_fog", 20, "9000955", "Neutral", [], [{ area: "Random", copies: 1 }], {
        power: 0,
        types: ["Weather"],
      }),
      cardJson("fixture_nameless", 30, undefined, "Neutral", []),
    ],
    labels: { close: "9000958", hero: "9000959", faction: "9000962" },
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
      "9000956": "Fixture Archer",
      "9000957": "Fixture Brute",
      "9000958": "Fixture Close<br>",
      "9000959": "Fixture Hero Word",
      "9000962": "Fixture Faction",
      "9000963": "Fixture Ability",
      "9000964": "Fixture instructions",
      "9000965": "Fixture quote",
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
  await settled();
};

const HERO = "9000952";
const FOG = "9000955";
const panel = () => page.getByRole("region", { name: en.gwent.checklist.heading });
const tab = (name: string) => page.getByRole("tab", { name, exact: true });
const itemView = (name: string) =>
  page.getByRole("region", { name: fill(en.items.heading, { name }) });
const owned = (name: string) => fill(en.gwent.checklist.owned, { name });
const choose = (name: string) => fill(en.gwent.checklist.choose, { name });
const details = (name: string) => fill(en.gwent.checklist.details, { name });
const info = (name: string) => page.getByRole("button", { name: details(name), exact: true });
// The hover card, titled by the card's name.
const hoverCard = (name: string) => page.getByRole("dialog", { name, exact: true });
// A card's row: the label that ticks Owned, and the pin that opens where to get it.
const row = (name: string) =>
  panel()
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: choose(name), exact: true }) });
const total = (count: number) =>
  panel().getByText(fill(en.gwent.checklist.total, { owned: count, total: 7 }));

const openChecklist = async () => {
  await expect.element(page.getByRole("tablist", { name: en.layout.choose })).toBeVisible();
  await act({ ref: en.layout.choose, action: "setValue", args: ["gwent"] });
  await expect.element(panel()).toBeVisible();
};

const openCards = async () => {
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await openChecklist();
};

test("an unread collection keeps manual boxes editable and hides save totals", async () => {
  const { gwent: _, ...rest } = snapshot;
  await storeSave(
    saveSource({ snapshot: { ...rest, unread: [{ part: "gwent", reason: "damaged" }] } }),
  );
  await openCards();
  await expect.element(panel().getByText("Gwent collection unknown")).toBeVisible();
  await expect.element(total(0)).not.toBeInTheDocument();
  const hero = page.getByRole("checkbox", { name: /Owned: Fixture Hero · Save progress unknown/u });
  await hero.click();
  await expect.element(hero).toBeChecked();
  await expect
    .element(panel().getByRole("button", { name: /Nilfgaardian Empire 1 \/ 4/u }))
    .not.toBeInTheDocument();
});

test("on a desktop the Gwent cards tab lists the decks with their totals and keeps the owned marks", async () => {
  await openCards();
  await expect.element(tab(en.gwent.checklist.heading)).toHaveAttribute("aria-selected", "true");
  await expect.element(total(0)).toBeVisible();
  await expect.element(panel().getByRole("button", { name: /Nilfgaardian Empire/u })).toBeVisible();
  await expect
    .element(row("Fixture Ballista").getByText(en.gwent.checklist.noSourceShort))
    .toBeVisible();
  await expect.element(row("Fixture Fog").getByText(en.gwent.checklist.kind.random)).toBeVisible();
  await act({ ref: owned("Fixture Hero"), action: "setChecked", args: [true] });
  await expect.element(total(1)).toBeVisible();
  await expect
    .element(panel().getByRole("checkbox", { checked: true }))
    .toHaveAccessibleName(owned("Fixture Hero"));
  // Hide owned leaves the totals and drops the row.
  await act({ ref: en.gwent.checklist.hideOwned, action: "setChecked", args: [true] });
  await expect
    .element(panel().getByRole("button", { name: choose("Fixture Hero") }))
    .not.toBeInTheDocument();
  await expect.element(total(1)).toBeVisible();
  await act({ ref: en.gwent.checklist.hideOwned, action: "setChecked", args: [false] });
  await act({ ref: en.gwent.checklist.filter, action: "setValue", args: ["ballista"] });
  await expect
    .element(panel().getByRole("button", { name: choose("Fixture Far Card") }))
    .not.toBeInTheDocument();
  await expect.poll(() => panel().getByRole("listitem").elements().length).toBe(1);
  await expect.element(row("Fixture Ballista")).toBeVisible();
  await act({ ref: en.gwent.checklist.filter, action: "setValue", args: [""] });

  // The mark outlives a reload, and the tab stays chosen.
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await expect.element(page.getByRole("checkbox", { name: owned("Fixture Hero") })).toBeChecked();
  await expect.element(total(1)).toBeVisible();
  await expect.element(tab(en.gwent.checklist.heading)).toHaveAttribute("aria-selected", "true");
});

test("a press anywhere on a card's row ticks Owned, and the row's pin is its own Tab stop", async () => {
  await openCards();
  const check = page.getByRole("checkbox", { name: owned("Fixture Hero") });
  const where = page.getByRole("button", { name: choose("Fixture Hero"), exact: true });
  await row("Fixture Hero").getByText("Fixture Hero", { exact: true }).click();
  await expect.element(check).toBeChecked();
  await expect.element(total(1)).toBeVisible();
  expect(where.element().hasAttribute("aria-current")).toBe(false);
  await where.click();
  await expect.poll(() => param("item")).toBe(HERO);
  await where.click();
  await expect.poll(() => param("item")).toBeNull();
  // A press on the box itself toggles once, not twice through its row.
  await check.click();
  await expect.element(check).not.toBeChecked();
  await check.click();
  // The pointer leaves the row, so its hover card closes.
  await tab(en.gwent.checklist.heading).hover();
  await expect.element(hoverCard("Fixture Hero")).not.toBeInTheDocument();
  // Then the card's info button, the touch way to its card, then the pin.
  await userEvent.tab();
  await expect.element(info("Fixture Hero")).toHaveFocus();
  await userEvent.tab();
  await expect.element(where).toHaveFocus();
  await userEvent.tab({ shift: true });
  await userEvent.tab({ shift: true });
  await expect.element(check).toHaveFocus();
  // The keyboard focus shows the card, whose title then names the bridge's popover; Escape hides it.
  await expect.element(hoverCard("Fixture Hero")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(hoverCard("Fixture Hero")).not.toBeInTheDocument();
  // All three are bridge controls of their own name, and the pin keeps the row's full height,
  // 44 px wide.
  const names = agent
    .snapshot()
    .filter((entry) => entry.offPage !== true)
    .map((entry) => entry.label);
  expect(names.filter((name) => name === owned("Fixture Hero"))).toHaveLength(1);
  expect(names.filter((name) => name === choose("Fixture Hero"))).toHaveLength(1);
  expect(names.filter((name) => name === details("Fixture Hero"))).toHaveLength(1);
  const pin = where.element().getBoundingClientRect();
  const line = row("Fixture Hero").element().getBoundingClientRect();
  expect(pin.width).toBe(44);
  expect(pin.height).toBe(line.height);
  expect(line.height).toBeGreaterThanOrEqual(44);
  expect(Math.abs(pin.right - line.right)).toBeLessThanOrEqual(0.5);
});

test("a nameless card offers Owned without appearing to be the current card", async () => {
  await openCards();
  const check = page.getByRole("checkbox", { name: owned("fixture_nameless") });
  await expect.element(check).toBeVisible();
  const row = check.element().closest("li");
  expect(row?.hasAttribute("data-current")).toBe(false);
  expect(page.getByRole("button", { name: choose("fixture_nameless") }).query()).toBeNull();
});

test("a card's pin selects it in place, and its item view and a place's card say how", async () => {
  await openCards();
  await act({ ref: choose("Fixture Hero"), action: "press" });
  await expect.poll(() => param("item")).toBe(HERO);
  // Selected as an Items row is: the tab stays, the row shows as current and the map fits its places
  // (owner, 2026-12-13: "should not switch panel, just highlight it as selected").
  await expect.element(panel()).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: choose("Fixture Hero"), exact: true }))
    .toHaveAttribute("aria-current", "true");
  expect(row("Fixture Hero").element().hasAttribute("data-current")).toBe(true);
  await expect.poll(() => [param("x"), param("y")]).not.toEqual(["0", "0"]);
  // A second press clears it.
  await act({ ref: choose("Fixture Hero"), action: "press" });
  await expect.poll(() => param("item")).toBeNull();
  await expect.element(panel()).toBeVisible();

  // The item view, as search opens it.
  await openRegion(`/fixture-land?x=0&y=0&res=1&item=${HERO}`);
  const view = itemView("Fixture Hero");
  await expect
    .element(view.getByText(fill(en.items.here, { summary: "Sold by 1 merchant" })))
    .toBeVisible();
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
  await act({
    ref: fill(en.items.closeLabel, { heading: fill(en.items.heading, { name: "Fixture Hero" }) }),
    action: "press",
  });
  await expect.poll(() => param("item")).toBeNull();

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

test("a card without a known source still selects in place and Back restores the previous card", async () => {
  const pins = watchItemMap();
  await openCards();
  await act({ ref: choose("Fixture Hero"), action: "press" });
  await expect.element(row("Fixture Hero")).toHaveAttribute("data-current");
  await expect.poll(pins.highlighted).toContain(MERCHANT);
  await act({ ref: choose("Fixture Ballista"), action: "press" });
  await expect.poll(() => param("item")).toBe("9000954");
  await expect.element(row("Fixture Ballista")).toHaveAttribute("data-current");
  await expect.poll(pins.highlighted).toEqual([]);
  history.back();
  await expect.element(row("Fixture Hero")).toHaveAttribute("data-current");
  await expect.poll(pins.highlighted).toContain(MERCHANT);
  await expect.element(panel()).toBeVisible();
});

test("a card only a random win gives has the random players as its sources", async () => {
  await openRegion(`/fixture-land?x=0&y=0&res=1&item=${FOG}`);
  const summary = fill(en.items.randomFromCount_one, { formatted: 1 });
  await expect
    .element(itemView("Fixture Fog").getByText(fill(en.items.here, { summary })))
    .toBeVisible();
  await openRegion(`/fixture-land?x=60&y=-40&res=0.5&item=${FOG}&sel=${MERCHANT}`);
  await expect
    .element(card().getByText(fill(en.gwent.checklist.note.random, { card: "Fixture Fog" })))
    .toBeVisible();
});

test("on a phone the Gwent tab ticks a card, and choosing one keeps the sheet and the tab", async () => {
  await page.viewport(414, 896);
  await openCards();
  await expect.element(tab(en.gwent.checklist.tab)).toHaveAttribute("aria-selected", "true");
  const handle = page.getByRole("button", { name: en.layout.handle });
  await expect.element(handle).toHaveAttribute("data-snap-point", "0.5");
  await act({ ref: owned("Fixture Far Card"), action: "setChecked", args: [true] });
  await expect.element(total(1)).toBeVisible();
  await act({ ref: choose("Fixture Hero"), action: "press" });
  await expect.poll(() => param("item")).toBe(HERO);
  await expect.element(handle).toHaveAttribute("data-snap-point", "0.5");
  await expect.element(panel()).toBeVisible();
  // Fitted into the map the sheet leaves open: the sheet does not cover the innkeeper.
  await expect.poll(() => inOpenMap(60, -40)).toBe(true);
  // Chromium can round a 44 px button down a fraction while the sheet is moving.
  await expect
    .poll(() => {
      const target = info("Fixture Hero").element().getBoundingClientRect();
      return Math.min(target.width, target.height);
    })
    .toBeGreaterThanOrEqual(44);
  await info("Fixture Hero").click();
  await expect.element(hoverCard("Fixture Hero")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(hoverCard("Fixture Hero")).not.toBeInTheDocument();
});

test("an owned mark is exported, and an import keeps the atlas's cards and skips unknown ones", async () => {
  await openCards();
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

const rowNames = () =>
  panel()
    .getByRole("listitem")
    .elements()
    .map((item) => item.querySelector("label")?.getAttribute("title"));

test("each deck lists its cards by row in the deck builder's order, strongest first, with the strength in one column", async () => {
  await openCards();
  // Close combat (the game's word, without its <br>), then ranged; the weather card has a row of
  // its own; by strength, not by name or the game's numbering.
  await expect
    .poll(rowNames)
    .toEqual([
      "Fixture Ballista",
      "Fixture Hero",
      "Fixture Brute",
      "Fixture Far Card",
      "Fixture Archer",
      "fixture_nameless",
      "Fixture Fog",
    ]);
  const headings = panel()
    .getByRole("heading", { level: 4 })
    .elements()
    .map((heading) => heading.textContent);
  expect(headings).toEqual([
    en.gwent.checklist.row.siege,
    "Fixture Close",
    en.gwent.checklist.row.ranged,
    "Fixture Close",
    en.gwent.checklist.row.weather,
  ]);
  // The hero's strength stands on its disc, named by the game's word; a weather card has none.
  const strength = (name: string) =>
    row(name).element().querySelector<HTMLElement>("[data-strength]") ??
    panel()
      .getByRole("listitem")
      .elements()
      .find((item) => item.querySelector("label")?.getAttribute("title") === name)
      ?.querySelector<HTMLElement>("[data-strength]");
  expect(strength("Fixture Hero")?.textContent).toBe("10");
  expect(strength("Fixture Hero")?.querySelector("[title]")?.getAttribute("title")).toBe(
    "Fixture Hero Word",
  );
  expect(strength("Fixture Far Card")?.querySelector("[title]")).toBeNull();
  expect(strength("Fixture Fog")?.textContent).toBe("");
  // One column: every row's strength box has one width and one right edge, to 0.5 px.
  const boxes = panel()
    .getByRole("listitem")
    .elements()
    .map((item) => item.querySelector<HTMLElement>("[data-strength]")?.getBoundingClientRect());
  expect(boxes).toHaveLength(7);
  for (const box of boxes) {
    expect(Math.abs((box?.right ?? 0) - (boxes[0]?.right ?? 0))).toBeLessThanOrEqual(0.5);
    expect(Math.abs((box?.width ?? 0) - (boxes[0]?.width ?? 0))).toBeLessThanOrEqual(0.5);
  }
  // The numbers end at one edge too.
  const numbers = ["Fixture Hero", "Fixture Brute", "Fixture Ballista"].map((name) =>
    strength(name)?.firstElementChild?.getBoundingClientRect(),
  );
  for (const number of numbers) {
    expect(Math.abs((number?.right ?? 0) - (numbers[0]?.right ?? 0))).toBeLessThanOrEqual(0.5);
  }
});

test("an older file falls back to the Russian row name and the controls follow the reading direction", async () => {
  await openCards();
  const list = panel().element();
  list.setAttribute("dir", "rtl");
  try {
    await i18n.changeLanguage("ru");
    await expect
      .element(page.getByRole("heading", { name: ru.gwent.checklist.row.ranged }))
      .toBeVisible();
    const control = (label: string) =>
      page.getByRole("button", { name: fill(label, { name: "Fixture Hero" }), exact: true });
    const pin = control(ru.gwent.checklist.choose);
    const details = control(ru.gwent.checklist.details);
    expect(pin.element().getBoundingClientRect().right).toBeLessThanOrEqual(
      details.element().getBoundingClientRect().left,
    );
    await details.click();
    await expect.element(hoverCard("Fixture Hero")).toBeVisible();
  } finally {
    list.removeAttribute("dir");
    await i18n.changeLanguage("en");
  }
});

test("a card with a face shows the game's card, its strength on the badge and its facts to screen readers", async () => {
  await openCards();
  await row("Fixture Archer").getByText("Fixture Archer", { exact: true }).hover();
  const tip = hoverCard("Fixture Archer");
  await expect.element(tip).toBeVisible();
  const face = tip.element().querySelector<HTMLElement>("[data-gwent-card]");
  expect(face?.dataset["badge"]).toBe("Default");
  expect(face?.querySelector("[data-strength]")?.textContent).toBe("7");
  expect(face?.getBoundingClientRect().width).toBe(188);
  const scroll = tip.element().querySelector<HTMLElement>("[data-item-details]")!;
  const layer = face!.querySelector("[data-part] img")!.getBoundingClientRect();
  expect(layer.left).toBeGreaterThanOrEqual(scroll.getBoundingClientRect().left);
  expect(layer.top).toBeGreaterThanOrEqual(scroll.getBoundingClientRect().top);
  expect([...face!.querySelectorAll("img")].every((img) => img.getAttribute("alt") === "")).toBe(
    true,
  );
  await expect.element(tip.getByText("7", { exact: true }).first()).toBeVisible();
  // The faction line is read, not shown: the face draws the faction as its banner.
  expect(tip.getByText("Nilfgaardian Empire").element().closest(".sr-only")).not.toBeNull();
  expect(tip.getByText("Fixture Ability", { exact: true }).elements()).toHaveLength(1);
  await expect.element(tip.getByText("Fixture instructions")).toBeVisible();
  await expect.element(tip.getByText("Fixture quote")).toBeVisible();
});

test.each(["missing badge", "broken badge", "broken picture"] as const)(
  "a %s leaves the card's facts visible",
  async (missing) => {
    if (missing === "missing badge") {
      const ui = files[`/${UI}`];
      serve({
        ...files,
        [`/${UI}`]: {
          ...ui,
          symbols: ui.symbols.filter(({ name }) => name !== "gwentBadgeDefault"),
        },
      });
    }
    await openCards();
    await info("Fixture Archer").click();
    const tip = hoverCard("Fixture Archer");
    await expect.element(tip).toBeVisible();
    if (missing !== "missing badge") {
      const selector =
        missing === "broken badge"
          ? '[data-part="gwentBadgeDefault"] img'
          : "[data-gwent-card] img";
      tip.element().querySelector(selector)!.dispatchEvent(new Event("error"));
    }
    await expect.poll(() => tip.element().querySelector("[data-gwent-card]")).toBeNull();
    expect(tip.element().querySelectorAll("img")).toHaveLength(
      missing === "broken picture" ? 0 : 1,
    );
    expect(tip.getByText("Nilfgaardian Empire").element().closest(".sr-only")).toBeNull();
    await expect.element(tip.getByText("7", { exact: true })).toBeVisible();
    await expect.element(tip.getByText("Fixture instructions")).toBeVisible();
  },
);

test("a long leader title keeps its break and fits the card on a 320 px phone in RTL", async () => {
  await page.viewport(320, 568);
  const first = "Король Фредерик";
  const second = "Предводитель северных королевств и защитник побережья";
  const name = `${first} ${second}`;
  serve({
    ...files,
    [`/${GWENT}`]: {
      ...files[`/${GWENT}`],
      cards: [
        {
          ...cardJson("fixture_king", 1001, "9000952", "Nilfgaard", [], [], {
            types: ["Leader"],
            power: 0,
          }),
          picture,
          face: {},
        },
      ],
    },
    [STRINGS]: {
      locale: "en",
      strings: { ...files[STRINGS].strings, "9000952": `${first}<br>${second}` },
    },
  });
  const html = document.documentElement;
  const dir = html.dir;
  html.dir = "rtl";
  try {
    await openCards();
    await info(name).click();
    const tip = hoverCard(name);
    await expect.element(tip).toBeVisible();
    await document.fonts.ready;
    const box = tip.element().getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(innerWidth);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.bottom).toBeLessThanOrEqual(innerHeight);
    const scroll = tip.element().querySelector<HTMLElement>("[data-item-details]")!;
    expect(scroll.scrollWidth).toBe(scroll.clientWidth);
    const face = scroll.querySelector<HTMLElement>("[data-gwent-card]")!;
    const title = face.querySelector<HTMLElement>("[data-slot=popover-title]")!;
    expect(title.innerText).toBe(`${first}\n${second}`);
    const labels = agent
      .snapshot()
      .filter(
        (entry) => !entry.offPage && entry.component !== "more" && entry.component !== "closed",
      )
      .map((entry) => entry.label);
    expect(labels).toContain(name);
    expect(new Set(labels).size).toBe(labels.length);
    expect(title.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      face.getBoundingClientRect().bottom,
    );
    await userEvent.keyboard("{Escape}");
    await expect.element(tip).not.toBeInTheDocument();
    await expect.element(info(name)).toHaveFocus();
  } finally {
    html.dir = dir;
  }
});

test("hovering or keyboard-focusing a card's row shows the whole card, and leaving it closes", async () => {
  await openCards();
  const filter = panel().getByRole("searchbox", { name: en.gwent.checklist.filter });
  filter.element().focus();
  await row("Fixture Hero").getByText("Fixture Hero", { exact: true }).hover();
  const tip = hoverCard("Fixture Hero");
  await expect.element(tip).toBeVisible();
  await expect.element(tip.getByText("Nilfgaardian Empire")).toBeVisible();
  await expect.element(tip.getByText("10", { exact: true })).toBeVisible();
  await expect.element(filter).toHaveFocus();
  await tip.getByText("Nilfgaardian Empire").hover();
  await expect.element(tip).toBeVisible();
  // The hover never ticks the box or moves the focus.
  await expect
    .element(page.getByRole("checkbox", { name: owned("Fixture Hero") }))
    .not.toBeChecked();
  await tab(en.gwent.checklist.heading).hover();
  await expect.element(tip).not.toBeInTheDocument();

  // From the keyboard: the box's focus shows the card, Tab away hides it.
  await tab(en.gwent.checklist.heading).hover();
  const check = page.getByRole("checkbox", { name: owned("Fixture Brute") });
  check.element().focus();
  await userEvent.tab();
  await userEvent.tab({ shift: true });
  await expect.element(check).toHaveFocus();
  await expect.element(hoverCard("Fixture Brute")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(hoverCard("Fixture Brute")).not.toBeInTheDocument();
  await expect.element(check).toHaveFocus();
});

test("while a save is shown, the cards it holds are checked and counted, and manual marks come back in manual mode", async () => {
  // A manual mark on the hero, and a save that holds the far card (index 2).
  localStorage.setItem(
    "atlas.progress",
    JSON.stringify({
      version: 1,
      entries: { "gwent:fixture_hero": { manual: { source: "manual", state: "found" } } },
    }),
  );
  await clearSaves();
  await storeSave(
    saveSource({
      snapshot: Schema.decodeSync(SaveSnapshot)({
        ...Schema.encodeSync(SaveSnapshot)(snapshot),
        gwent: [[2, 1]],
      }),
      entries: { "gwent:fixture_far": "completed" },
    }),
  );
  try {
    await openCards();
    const far = page.getByRole("checkbox", { name: owned("Fixture Far Card") });
    const hero = page.getByRole("checkbox", { name: owned("Fixture Hero") });
    await expect.element(far).toBeChecked();
    // The box says the count's truth: the save's card, not the manual mark the save overrides.
    await expect.element(total(1)).toBeVisible();
    await expect.element(hero).not.toBeChecked();
    await expect
      .element(panel().getByRole("button", { name: /Nilfgaardian Empire 1 \/ 4/u }))
      .toBeVisible();
    await far.click();
    await expect.element(far).toBeChecked();
    await expect.element(far).toHaveAttribute("aria-readonly", "true");
    await expect.element(far).toHaveAccessibleDescription(en.save.decides);
    await row("Fixture Far Card").getByText("Fixture Far Card", { exact: true }).click();
    await expect.element(far).toBeChecked();
    await expect.element(row("Fixture Far Card")).toHaveAttribute("data-current");
    await expect.poll(() => param("item")).toBe("9000953");
    await act({ ref: en.gwent.checklist.hideOwned, action: "setChecked", args: [true] });
    await expect.element(far).not.toBeInTheDocument();
    await expect.element(hero).toBeVisible();
    await expect.element(total(1)).toBeVisible();
    await expect.poll(() => param("item")).toBeNull();
    await storeSave(saveSource());
    await expect.element(total(0)).toBeVisible();
    await expect.element(far).not.toBeChecked();
    await expect.element(hero).not.toBeChecked();
    await act({ ref: en.gwent.checklist.hideOwned, action: "setChecked", args: [false] });

    // Manual marks only: the save steps aside and the marks are editable again.
    localStorage.setItem("atlas.saveChoice", JSON.stringify({ mode: "manual" }));
    await openRegion("/fixture-land?x=0&y=0&res=1");
    await expect.element(hero).toBeChecked();
    await expect.element(far).not.toBeChecked();
    await expect.element(total(1)).toBeVisible();
    await act({ ref: owned("Fixture Far Card"), action: "setChecked", args: [true] });
    await expect.element(total(2)).toBeVisible();
  } finally {
    await clearSaves();
  }
});
