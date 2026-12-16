/// <reference types="@vitest/browser-playwright" />
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { agent } from "../../src/agent.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { serve } from "../browser.ts";
import { featureJson } from "../builders.ts";
import { FILES, PLACES, param, prepare } from "../agent/fixture.ts";
import { card, field, openApp, restoreUrl, showing } from "../open-app.ts";

const PIN = "fixture-land/GwentPlayer/fixture_innkeeper";
const MERCHANT = "fixture-land/Innkeeper/fixture_innkeeper";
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

test("a Gwent player who trades at a merchant's pin is found as the merchant, whose card has its Gwent section", async () => {
  await openApp("/fixture-land?x=60&y=-40&res=0.5");
  await expect.element(showing(9, 9)).toBeVisible();
  await field().fill("Innkeeper");
  const results = page.getByRole("listbox", { name: en.search.results });
  await expect.element(results).toBeVisible();
  await expect
    .element(results.getByRole("option", { name: /^Fixture Innkeeper, Innkeeper/u }))
    .toBeVisible();
  expect(results.getByRole("option").elements()).toHaveLength(1);
  const result = await agent.act({
    steps: [{ ref: en.search.label, action: "setValue", args: ["Fixture Innkeeper"] }],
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
