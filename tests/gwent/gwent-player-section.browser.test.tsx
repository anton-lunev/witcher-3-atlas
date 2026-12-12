/// <reference types="@vitest/browser-playwright" />
import { RegistryContext } from "@effect/atom-react";
import { agent } from "../../src/agent.ts";
import { Schema } from "effect";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { DEFAULT_LOCALE, merchantsAtom, stringsAtom } from "../../src/data/atlas-data.ts";
import {
  FeatureId,
  GwentFile,
  MerchantId,
  type QuestId,
  StringsFile,
} from "../../src/data/schema.ts";
import { CardFactList, cardFacts } from "../../src/gwent/GwentCardView.tsx";
import { GwentPlayerSection } from "../../src/gwent/GwentPlayerSection.tsx";
import { gwentAtom } from "../../src/gwent/gwent-data.ts";
import { withoutPairedPlayers } from "../../src/gwent/pairing.ts";
import i18next, { i18nReady } from "../../src/i18n/i18n.ts";
import { OpenQuest } from "../../src/quests/open-quest.ts";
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
      types: ["Creature", "Hero", "Melee"],
      picture: {
        small: "data/gwent/fixture_hero-small.0000000000000000.webp",
        large: "data/gwent/fixture_hero.0000000000000000.webp",
      },
      descriptionStringId: "9000903",
      abilityStringId: "9000905",
      abilityTitleStringId: "9000904",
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
  labels: { faction: "9000910", strength: "9000911", range: "9000912", close: "9000913" },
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
    "9000903": '"A fixture of every table."',
    "9000904": "Hero",
    "9000905": "No special card or ability touches this one.",
    "9000910": "Faction",
    "9000911": "Fixture Card Strength",
    "9000912": "Fixture Card Range<br>",
    "9000913": "Close Combat<br>",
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
  const opened: Array<string> = [];
  const places: Array<string> = [];
  // The region's journal lists Q1 only, so Q2 stays text.
  const opener = (quest: QuestId) => (quest === Q1 ? () => opened.push(quest) : undefined);
  const card = await render(
    <RegistryContext.Provider value={registry()}>
      <OpenQuest value={opener}>
        <GwentPlayerSection
          region={merchants.region}
          feature={Schema.decodeSync(FeatureId)(PIN)}
          onSelectPlace={(id) => places.push(id)}
        />
      </OpenQuest>
    </RegistryContext.Provider>,
  );
  const section = page.getByRole("region", { name: en.gwent.section });
  await expect.element(section.getByText(en.gwent.deck)).toBeVisible();
  await expect
    .element(section.getByRole("definition").filter({ hasText: "Northern Realms" }))
    .toBeVisible();
  await expect.element(section.getByText(en.gwent.won)).toBeVisible();
  const hero = section.getByRole("button", { name: `Fixture Hero, ${en.gwent.won}` });
  await expect.element(hero).toHaveAttribute("aria-expanded", "false");
  await expect.element(hero.getByText("Northern Realms · Close Combat · 10 · Hero")).toBeVisible();
  // The large art is not requested until the card opens.
  expect(document.querySelector('img[src$="fixture_hero.0000000000000000.webp"]')).toBeNull();
  expect(
    document.querySelector('img[src$="fixture_hero-small.0000000000000000.webp"]'),
  ).not.toBeNull();
  // The card is a disclosure an agent opens by its name.
  const named = `Fixture Hero, ${en.gwent.won}`;
  expect(
    agent
      .snapshot()
      .filter((entry) => entry.label === named)
      .map((entry) => entry.component),
  ).toEqual(["collapsible"]);
  const result = await agent.act({ steps: [{ ref: named, action: "press" }] });
  expect(result.ok, result.error?.message).toBe(true);
  await expect.element(hero).toHaveAttribute("aria-expanded", "true");
  await expect.element(section.getByText(en.gwent.label.strength)).toBeVisible();
  await expect.element(section.getByText(en.gwent.label.row)).toBeVisible();
  expect(section.getByText("Fixture Card Strength").query()).toBeNull();
  await expect
    .element(section.getByText("No special card or ability touches this one."))
    .toBeVisible();
  await expect.element(section.getByText('"A fixture of every table."')).toBeVisible();
  expect(document.querySelector('img[src$="fixture_hero.0000000000000000.webp"]')).not.toBeNull();
  await expect.element(section.getByText(en.gwent.randomCard)).toBeVisible();
  await expect.element(section.getByText(en.gwent.sold)).toBeVisible();
  await expect.element(section.getByText("Fixture Lute Card")).toBeVisible();
  await expect.element(section.getByText(en.gwent.unnamedQuest)).toBeVisible();
  expect(section.getByRole("button", { name: en.gwent.unnamedQuest }).query()).toBeNull();
  // The link names the player, or the section for one without a name, apart from the journal's row.
  const quest = en.catalog.questLinkOf
    .replace("{{label}}", "The Fixture Errand")
    .replace("{{owner}}", en.gwent.section);
  for (const name of [quest, "Innkeeper"]) {
    const target = section.getByRole("button", { name }).element().getBoundingClientRect();
    expect(Math.min(target.width, target.height), name).toBeGreaterThanOrEqual(24);
  }
  await section.getByRole("button", { name: quest }).click();
  expect(opened).toEqual([Q1]);
  await expect.element(section.getByText(en.gwent.likely)).toBeVisible();
  await expect
    .element(
      section.getByText(
        en.gwent.alsoMerchant.replace("{{kind}}", "Innkeeper").replaceAll(/<\/?merchant>/gu, ""),
      ),
    )
    .toBeVisible();
  // The merchant's kind is a link to the merchant's card, which an agent presses by its name.
  const trade = await agent.act({ steps: [{ ref: "Innkeeper", action: "press" }] });
  expect(trade.ok, trade.error?.message).toBe(true);
  expect(places).toEqual([MERCHANT]);
  await card.unmount();
});

test("the card's fact labels are short in English and the game's own words in another language", async () => {
  await i18nReady;
  const hero = gwent.cards[0];
  if (hero === undefined) throw new Error("the fixture has no card");
  const facts = cardFacts(hero, gwent, strings, "en");
  const labels = async (language: string) => {
    await i18next.changeLanguage(language);
    const list = await render(<CardFactList facts={facts} gwent={gwent} strings={strings} />);
    const texts = [...document.querySelectorAll("dt")].map((term) => term.textContent);
    await list.unmount();
    return texts;
  };
  try {
    expect(await labels("en")).toEqual([
      "Faction",
      en.gwent.label.row,
      en.gwent.label.strength,
      en.gwent.label.ability,
    ]);
    // Only English ships, so "de" has no atlas words and keeps the game's.
    expect(await labels("de")).toEqual(["Faction", "Fixture Card Range", "Fixture Card Strength"]);
  } finally {
    await i18next.changeLanguage("en");
  }
});

test("the merchant's card shows the same Gwent section, without pointing at itself", async () => {
  await i18nReady;
  const card = await render(
    <RegistryContext.Provider value={registry()}>
      <GwentPlayerSection
        merchant={Schema.decodeSync(MerchantId)(MERCHANT)}
        region={merchants.region}
      />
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
      <GwentPlayerSection
        feature={feature("stranger", "GwentPlayer").id}
        region={merchants.region}
      />
      <GwentPlayerSection
        merchant={Schema.decodeSync(MerchantId)("fixture-land/Blacksmith/x")}
        region={merchants.region}
      />
    </RegistryContext.Provider>,
  );
  await expect.element(section).not.toBeInTheDocument();
});

test("a Gwent pin hides while its merchant's layer shows, and shows when that layer is off", () => {
  const pin = feature("fixture_innkeeper", "GwentPlayer", 60, -40);
  const loner = feature("zoltan", "GwentPlayer");
  const pins = [pin, loner];
  expect(withoutPairedPlayers(pins, gwent, merchants, DEFAULT_FILTERS)).toEqual([loner]);
  const innkeepersOff = { ...DEFAULT_FILTERS, pinTypeOverrides: { Innkeeper: false } };
  expect(withoutPairedPlayers(pins, gwent, merchants, innkeepersOff)).toEqual([pin, loner]);
  // Until the files load, every pin shows.
  expect(withoutPairedPlayers(pins, undefined, merchants, DEFAULT_FILTERS)).toEqual([pin, loner]);
});
