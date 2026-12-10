/// <reference types="@vitest/browser-playwright" />
import { RegistryContext } from "@effect/atom-react";
import { Schema } from "effect";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { DEFAULT_LOCALE, questsAtom, stringsAtom } from "../../src/data/atlas-data.ts";
import { GwentFile, StringsFile } from "../../src/data/schema.ts";
import { GwentPlayerSection } from "../../src/gwent/GwentPlayerSection.tsx";
import { gwentAtom } from "../../src/gwent/gwent-data.ts";
import { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import "../../src/index.css";
import { feature } from "../builders.ts";
import { Q1, index } from "../quests/data.ts";

const block = { bundle: "content0.bundle", depotPath: "quests/fixture.w2phase", chunk: 3 };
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
  ],
  decks: [{ id: "FixtureDeck", faction: "NorthernRealms", source: 0 }],
  players: [
    {
      id: "innkeeper",
      templates: ["fixture/innkeeper.w2ent"],
      games: [
        {
          deck: "FixtureDeck",
          rewards: ["fixture_hero"],
          randomReward: true,
          quest: Q1,
          source: block,
        },
      ],
      features: ["fixture-land/GwentPlayer/innkeeper"],
    },
  ],
  games: [],
});
const strings = Schema.decodeSync(StringsFile)({
  locale: "en",
  strings: {
    "9000400": "The Fixture Errand",
    "9000900": "Northern Realms",
    "9000901": "Fixture Hero",
  },
});

test("a Gwent player's card names the deck's faction, what a win gives and the quest", async () => {
  await i18nReady;
  const registry = AtomRegistry.make({
    initialValues: [
      [stringsAtom(DEFAULT_LOCALE), AsyncResult.success(strings), { skipInitialRun: true }],
      [gwentAtom, AsyncResult.success(gwent), { skipInitialRun: true }],
      [questsAtom(index.region), AsyncResult.success(index), { skipInitialRun: true }],
    ],
  });
  const player = await render(
    <RegistryContext.Provider value={registry}>
      <GwentPlayerSection feature={feature("innkeeper", "GwentPlayer")} />
    </RegistryContext.Provider>,
  );
  const section = page.getByRole("region", { name: en.gwent.section });
  await expect.element(section.getByText(en.gwent.deck)).toBeVisible();
  await expect.element(section.getByText("Northern Realms")).toBeVisible();
  await expect.element(section.getByText(en.gwent.won)).toBeVisible();
  await expect.element(section.getByText("Fixture Hero")).toBeVisible();
  await expect.element(section.getByText(en.gwent.randomCard)).toBeVisible();
  await expect.element(section.getByText("The Fixture Errand")).toBeVisible();
  await player.unmount();

  // A pin no player stands at adds nothing.
  await render(
    <RegistryContext.Provider value={registry}>
      <GwentPlayerSection feature={feature("stranger", "GwentPlayer")} />
    </RegistryContext.Provider>,
  );
  expect(document.querySelector("[data-details]")).toBeNull();
});
