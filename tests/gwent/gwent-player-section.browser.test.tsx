/// <reference types="@vitest/browser-playwright" />
import { RegistryContext } from "@effect/atom-react";
import { Schema } from "effect";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { DEFAULT_LOCALE, merchantsAtom, stringsAtom } from "../../src/data/atlas-data.ts";
import { FeatureId, GwentFile, MerchantId, StringsFile } from "../../src/data/schema.ts";
import { GwentPlayerSection } from "../../src/gwent/GwentPlayerSection.tsx";
import { gwentAtom } from "../../src/gwent/gwent-data.ts";
import { withoutPairedPlayers } from "../../src/gwent/pairing.ts";
import { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import "../../src/index.css";
import { DEFAULT_FILTERS } from "../../src/state/preferences.ts";
import { feature } from "../builders.ts";
import { merchants } from "../merchants/data.ts";
import { Q1, Q2 } from "../quests/data.ts";

const block = { bundle: "content0.bundle", depotPath: "quests/fixture.w2phase", chunk: 3 };
const PIN = "fixture-land/GwentPlayer/fixture_innkeeper";
const MERCHANT = "fixture-land/Innkeeper/fixture_innkeeper";
const gwent = Schema.decodeSync(GwentFile)({
  files: [
    { bundle: "content0.bundle", depotPath: "gameplay/items/def_gwint.xml", contentHash: "0" },
  ],
  factions: [{ faction: "NorthernRealms", nameStringId: "9000900" }],
  cards: [
    {
      id: "fixture_hero",
      index: 1,
      nameStringId: "9000901",
      faction: "NorthernRealms",
      power: 10,
      types: ["Hero", "Melee"],
      origins: [],
      sources: [{ _tag: "Won", player: "innkeeper", deck: "FixtureDeck" }],
      source: 0,
    },
    {
      id: "fixture_lute_card",
      index: 2,
      nameStringId: "9000902",
      faction: "NorthernRealms",
      power: 4,
      types: ["Melee"],
      origins: [],
      sources: [{ _tag: "Stock", table: "fixture_coins", merchants: [MERCHANT] }],
      source: 0,
    },
  ],
  decks: [{ id: "FixtureDeck", faction: "NorthernRealms", source: 0 }],
  players: [
    {
      id: "innkeeper",
      templates: ["fixtures/merchants/fixture_innkeeper.w2ent"],
      games: [
        {
          deck: "FixtureDeck",
          rewards: ["fixture_hero"],
          randomReward: true,
          quest: Q1,
          opponentInferred: true,
          source: block,
        },
        { deck: "FixtureDeck", rewards: [], randomReward: false, quest: Q2, source: block },
      ],
      features: [PIN],
      merchants: [{ feature: PIN, merchant: MERCHANT }],
    },
  ],
  games: [],
  // Q2 has no journal title, so the card says so.
  quests: [{ id: Q1, titleStringId: "9000400" }, { id: Q2 }],
});
const strings = Schema.decodeSync(StringsFile)({
  locale: "en",
  strings: {
    "9000400": "The Fixture Errand",
    "9000900": "Northern Realms",
    "9000901": "Fixture Hero",
    "9000902": "Fixture Lute Card",
    "175619": "Innkeeper",
  },
});
const registry = () =>
  AtomRegistry.make({
    initialValues: [
      [stringsAtom(DEFAULT_LOCALE), AsyncResult.success(strings), { skipInitialRun: true }],
      [gwentAtom, AsyncResult.success(gwent), { skipInitialRun: true }],
      [merchantsAtom(merchants.region), AsyncResult.success(merchants), { skipInitialRun: true }],
    ],
  });

test("a Gwent player's card names the deck, what a win gives, the cards sold, the quests and the trade", async () => {
  await i18nReady;
  const card = await render(
    <RegistryContext.Provider value={registry()}>
      <GwentPlayerSection feature={Schema.decodeSync(FeatureId)(PIN)} />
    </RegistryContext.Provider>,
  );
  const section = page.getByRole("region", { name: en.gwent.section });
  await expect.element(section.getByText(en.gwent.deck)).toBeVisible();
  await expect.element(section.getByText("Northern Realms")).toBeVisible();
  await expect.element(section.getByText(en.gwent.won)).toBeVisible();
  await expect.element(section.getByText("Fixture Hero")).toBeVisible();
  await expect.element(section.getByText(en.gwent.randomCard)).toBeVisible();
  await expect.element(section.getByText(en.gwent.sold)).toBeVisible();
  await expect.element(section.getByText("Fixture Lute Card")).toBeVisible();
  await expect
    .element(section.getByText(`The Fixture Errand and ${en.gwent.unnamedQuest}`))
    .toBeVisible();
  await expect.element(section.getByText(en.gwent.likely)).toBeVisible();
  await expect
    .element(section.getByText(en.gwent.alsoMerchant.replace("{{kind}}", "Innkeeper")))
    .toBeVisible();
  await card.unmount();
});

test("the merchant's card shows the same Gwent section, without pointing at itself", async () => {
  await i18nReady;
  const card = await render(
    <RegistryContext.Provider value={registry()}>
      <GwentPlayerSection merchant={Schema.decodeSync(MerchantId)(MERCHANT)} />
    </RegistryContext.Provider>,
  );
  const section = page.getByRole("region", { name: en.gwent.section });
  await expect.element(section.getByText("Fixture Hero")).toBeVisible();
  await expect.element(section.getByText("Fixture Lute Card")).toBeVisible();
  await expect.element(section.getByText(en.gwent.likely)).toBeVisible();
  expect(document.body.textContent).not.toContain("Also trades here");
  await card.unmount();

  // A pin or merchant no player stands at adds nothing.
  await render(
    <RegistryContext.Provider value={registry()}>
      <GwentPlayerSection feature={feature("stranger", "GwentPlayer").id} />
      <GwentPlayerSection merchant={Schema.decodeSync(MerchantId)("fixture-land/Blacksmith/x")} />
    </RegistryContext.Provider>,
  );
  expect(document.querySelector("[data-details]")).toBeNull();
});

test("a Gwent pin hides while its merchant's layer shows, and shows when that layer is off", () => {
  const pin = feature("fixture_innkeeper", "GwentPlayer", 60, -40);
  const loner = feature("zoltan", "GwentPlayer");
  const pins = [pin, loner];
  expect(withoutPairedPlayers(pins, gwent, merchants, DEFAULT_FILTERS)).toEqual([loner]);
  const innkeepersOff = { ...DEFAULT_FILTERS, pinTypeOverrides: { Innkeeper: false } };
  expect(withoutPairedPlayers(pins, gwent, merchants, innkeepersOff)).toBe(pins);
  // Until the files load, every pin shows.
  expect(withoutPairedPlayers(pins, undefined, merchants, DEFAULT_FILTERS)).toBe(pins);
});
