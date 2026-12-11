/// <reference types="@vitest/browser-playwright" />
import OlMap from "ol/Map";
import VectorLayer from "ol/layer/Vector";
import Point from "ol/geom/Point";
import { afterEach, beforeEach, expect, test, vi, type MockInstance } from "vitest";
import { page, userEvent } from "vitest/browser";
import { agent } from "../../src/agent.ts";
import { CARD_SOURCE_OVERLAY } from "../../src/gwent/card-source-layer.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { fill, layerOf, manifestOf, serve } from "../browser.ts";
import { featureJson } from "../builders.ts";
import { quiet } from "../browser.ts";
import { FILES, PLACES, param, prepare } from "../agent/fixture.ts";
import { card, counted, map, openApp, restoreUrl } from "../open-app.ts";

const PIN = "fixture-land/GwentPlayer/fixture_innkeeper";
const MERCHANT = "fixture-land/Innkeeper/fixture_innkeeper";
const GUARD = "other-land/GwentPlayer/fixture_guard";
const GWENT = "data/gwent.1212121212121212.json";
const STRINGS = "/data/strings/en.cccccccccccccccc.json";
const block = { bundle: "startup.bundle", depotPath: "quests/fixture.w2phase", chunk: 4 };
const cardJson = (
  id: string,
  index: number,
  nameStringId: string,
  faction: string,
  sources: ReadonlyArray<object>,
  origins: ReadonlyArray<object> = [],
) => ({
  id,
  index,
  nameStringId,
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

let addLayer: MockInstance<OlMap["addLayer"]> | undefined;
beforeEach(async () => {
  await prepare();
  serve(files);
  addLayer = vi.spyOn(OlMap.prototype, "addLayer");
});
afterEach(() => {
  unmount = async () => {};
  vi.restoreAllMocks();
  restoreUrl();
});

// A reload: the open page goes before the next one renders. With the Gwent panel open the legend's
// count is hidden, so the map's own name says the page is up.
let unmount = async (): Promise<void> => {};
const openRegion = async (url: string) => {
  await unmount();
  const { screen } = await openApp(url);
  unmount = () => screen.unmount();
  await expect.element(map()).toBeVisible();
  await expect
    .poll(
      () => document.querySelector("[data-pin-count]") !== null || counted().elements().length > 0,
    )
    .toBe(true);
  await quiet();
};

const act = async (...steps: Array<{ ref: string; action: string; args?: Array<unknown> }>) => {
  const result = await agent.act({ steps });
  expect(result.ok, result.error?.message).toBe(true);
};
const panel = () => page.getByRole("region", { name: en.gwent.checklist.heading });
const chosen = () => page.getByRole("region", { name: en.gwent.checklist.chosen });
const owned = (name: string) => fill(en.gwent.checklist.owned, { name });
const choose = (name: string) => fill(en.gwent.checklist.choose, { name });
// The rings' centres, from the ring layer on the newest map.
const rings = (): Array<Array<number>> =>
  (addLayer?.mock.contexts.findLast((context) => context instanceof OlMap)?.getAllLayers() ?? [])
    .filter((layer) => layer.get("overlay") === CARD_SOURCE_OVERLAY)
    .flatMap((layer) => (layer instanceof VectorLayer ? layer.getSource().getFeatures() : []))
    .flatMap((feature) => {
      const geometry = feature.getGeometry();
      return geometry instanceof Point ? [geometry.getCoordinates()] : [];
    });

const openChecklist = async () => {
  await act({ ref: en.gwent.checklist.heading, action: "press" });
  await expect.element(panel()).toBeVisible();
};

test("on a desktop the checklist lists the decks with their totals and keeps the owned marks", async () => {
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await openChecklist();
  // It takes the legend's place: one panel at a time.
  await expect
    .element(page.getByRole("region", { name: en.filters.heading }))
    .not.toBeInTheDocument();
  await expect
    .element(panel().getByText(fill(en.gwent.checklist.total, { owned: 0, total: 4 })))
    .toBeVisible();
  await expect.element(panel().getByRole("button", { name: /Nilfgaardian Empire/u })).toBeVisible();
  await expect
    .element(
      panel()
        .getByRole("button", { name: choose("Fixture Ballista") })
        .getByText(en.gwent.checklist.noSourceShort),
    )
    .toBeVisible();
  await expect
    .element(
      panel()
        .getByRole("button", { name: choose("Fixture Fog") })
        .getByText(en.gwent.checklist.kind.random),
    )
    .toBeVisible();
  await act({ ref: owned("Fixture Hero"), action: "setChecked", args: [true] });
  await expect
    .element(panel().getByText(fill(en.gwent.checklist.total, { owned: 1, total: 4 })))
    .toBeVisible();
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

  // The mark outlives a reload, and the panel stays open.
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await expect.element(page.getByRole("checkbox", { name: owned("Fixture Hero") })).toBeChecked();
  await expect
    .element(panel().getByText(fill(en.gwent.checklist.total, { owned: 1, total: 4 })))
    .toBeVisible();
});

test("choosing a card rings its places here, the place's card says how, and a jump opens the other region", async () => {
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await openChecklist();
  await act({ ref: choose("Fixture Hero"), action: "press" });
  await expect.poll(() => param("card")).toBe("fixture_hero");
  await expect
    .element(chosen().getByText(fill(en.gwent.checklist.here_one, { formatted: 1 })))
    .toBeVisible();
  await expect.poll(rings).toEqual([[60, -40]]);
  // The map is fitted to the place.
  await expect.poll(() => [param("x"), param("y")]).not.toEqual(["0", "0"]);

  // The innkeeper's own card names the chosen card.
  await openRegion(`/fixture-land?x=60&y=-40&res=0.5&card=fixture_hero&sel=${MERCHANT}`);
  await expect
    .element(card().getByText(fill(en.gwent.checklist.note.sold, { card: "Fixture Hero" })))
    .toBeVisible();

  const jump = fill(en.gwent.checklist.showIn_one, { region: "Other Land", formatted: 1 });
  await act({ ref: jump, action: "press" });
  await expect
    .poll(() => [location.pathname, param("card")])
    .toEqual(["/other-land", "fixture_hero"]);
  await expect.poll(rings).toContainEqual([10, 20]);
  await expect
    .element(chosen().getByText(fill(en.gwent.checklist.here_one, { formatted: 1 })))
    .toBeVisible();
  // Fitted to the guard, round (10, 20); the open panel covers the left, so the centre lies left of it.
  await expect.poll(() => Number(param("y"))).toBeCloseTo(20, 0);
  expect(Number(param("x"))).toBeGreaterThanOrEqual(10);
});

test("a card no place here gives offers only the jump, and a random card says so and rings the random players", async () => {
  await openRegion("/fixture-land?x=0&y=0&res=1&card=fixture_far");
  await openChecklist();
  await expect.element(chosen().getByText(en.gwent.checklist.hereNone)).toBeVisible();
  await expect
    .element(chosen().getByRole("button", { name: en.gwent.checklist.showHere }))
    .not.toBeInTheDocument();
  await act({ ref: choose("Fixture Fog"), action: "press" });
  await expect.element(chosen().getByText(en.gwent.checklist.random)).toBeVisible();
  await expect.poll(rings).toEqual([[60, -40]]);
  await act({ ref: en.gwent.checklist.clear, action: "press" });
  await expect.poll(() => param("card")).toBeNull();
  await expect.poll(rings).toEqual([]);
});

test("on a phone the checklist is a panel tab, where a card is ticked and chosen", async () => {
  await page.viewport(414, 896);
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await act({ ref: en.layout.choose, action: "setValue", args: ["gwent"] });
  await expect
    .element(page.getByRole("tab", { name: en.gwent.checklist.tab }))
    .toHaveAttribute("aria-selected", "true");
  await expect.element(panel()).toBeVisible();
  await act({ ref: owned("Fixture Far Card"), action: "setChecked", args: [true] });
  await expect
    .element(panel().getByText(fill(en.gwent.checklist.total, { owned: 1, total: 4 })))
    .toBeVisible();
  await act({ ref: choose("Fixture Hero"), action: "press" });
  await expect.poll(() => param("card")).toBe("fixture_hero");
  await expect.poll(rings).toEqual([[60, -40]]);
  await expect
    .element(
      page.getByRole("checkbox", {
        name: fill(en.gwent.checklist.ownedChosen, { name: "Fixture Hero" }),
      }),
    )
    .not.toBeChecked();
});

test("an owned mark is exported, and an import keeps the atlas's cards and skips unknown ones", async () => {
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await openChecklist();
  await act({ ref: owned("Fixture Hero"), action: "setChecked", args: [true] });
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
  // Progress settings sit in the legend, which took the Gwent panel's place.
  await openChecklist();
  await expect
    .element(panel().getByText(fill(en.gwent.checklist.total, { owned: 2, total: 4 })))
    .toBeVisible();
});
