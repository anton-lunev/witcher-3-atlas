/// <reference types="@vitest/browser-playwright" />
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { agent } from "../../src/agent.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { quiet, serve } from "../browser.ts";
import { featureJson } from "../builders.ts";
import { FILES, PLACES, param, prepare } from "../agent/fixture.ts";
import { card, openApp, restoreUrl, showing } from "../open-app.ts";

const PIN = "fixture-land/GwentPlayer/fixture_innkeeper";
const MERCHANT = "fixture-land/Innkeeper/fixture_innkeeper";
const SMITH = "fixture-land/Blacksmith/fixture_smith";
const GWENT = "data/gwent.1111111111111111.json";
const block = { bundle: "startup.bundle", depotPath: "quests/fixture.w2phase", chunk: 4 };

// The fixture innkeeper plays Gwent where it trades: one pin per character.
const filesWith = (
  merchants: ReadonlyArray<{ readonly feature: string; readonly merchant: string }>,
): Readonly<Record<string, unknown>> => ({
  ...FILES,
  "/atlas.json": { ...(FILES["/atlas.json"] as object), gwent: GWENT },
  "/data/regions/fixture-land/features.0000000000000000.json": {
    region: "fixture-land",
    features: [
      ...PLACES,
      featureJson("fixture_innkeeper", "GwentPlayer", 60, -40, { nameStringId: "9000803" }),
    ],
  },
  [`/${GWENT}`]: {
    files: [
      { bundle: "startup.bundle", depotPath: "gameplay/items/def_gwint.xml", contentHash: "0" },
    ],
    factions: [{ faction: "Nilfgaard", nameStringId: "9000201" }],
    cards: [],
    decks: [{ id: "FixtureDeck", faction: "Nilfgaard", source: 0 }],
    players: [
      {
        id: "fixture_innkeeper",
        templates: ["fixtures/merchants/fixture_innkeeper.w2ent"],
        games: [{ deck: "FixtureDeck", rewards: [], randomReward: true, source: block }],
        features: [PIN],
        merchants,
      },
    ],
    games: [],
  },
});
const files = filesWith([{ feature: PIN, merchant: MERCHANT }]);

beforeEach(async () => {
  await prepare();
  vi.restoreAllMocks();
  serve(files);
});
afterEach(() => {
  vi.restoreAllMocks();
  restoreUrl();
});

test("choosing a Gwent player hidden behind its merchant's pin opens the merchant's card with its Gwent section", async () => {
  await openApp("/fixture-land?x=60&y=-40&res=0.5");
  await expect.element(showing(9, 9)).toBeVisible();
  await quiet();
  const result = await agent.act({
    steps: [{ ref: en.search.label, action: "setValue", args: [PIN] }],
  });
  expect(result.ok, result.error?.message).toBe(true);
  await expect.poll(() => param("sel")).toBe(MERCHANT);
  await expect
    .element(card().getByRole("heading", { name: "Fixture Innkeeper, Fixture Crossing" }))
    .toBeVisible();
  await expect
    .element(card().getByRole("region", { name: en.gwent.section }).getByText(en.gwent.randomCard))
    .toBeVisible();
  await expect
    .element(page.getByText("Also trades here", { exact: false }))
    .not.toBeInTheDocument();
});

test("a hidden Gwent player paired with several merchants goes to the first one whose pin is shown", async () => {
  // The smith's layer is off, the innkeeper's on: the innkeeper's pin hides the player's.
  serve(
    filesWith([
      { feature: PIN, merchant: SMITH },
      { feature: PIN, merchant: MERCHANT },
    ]),
  );
  localStorage.setItem(
    "atlas.filters",
    JSON.stringify({
      hiddenCategories: [],
      hiddenExpansions: [],
      pinTypeOverrides: { Blacksmith: false },
    }),
  );
  await openApp("/fixture-land?x=60&y=-40&res=0.5");
  await quiet();
  const result = await agent.act({
    steps: [{ ref: en.search.label, action: "setValue", args: [PIN] }],
  });
  expect(result.ok, result.error?.message).toBe(true);
  await expect.poll(() => param("sel")).toBe(MERCHANT);
  await expect
    .element(card().getByRole("heading", { name: "Fixture Innkeeper, Fixture Crossing" }))
    .toBeVisible();
});
