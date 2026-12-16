/// <reference types="@vitest/browser-playwright" />
import { RegistryContext } from "@effect/atom-react";
import { Schema } from "effect";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { DEFAULT_LOCALE, legendAtom, questsAtom, stringsAtom } from "../../src/data/atlas-data.ts";
import {
  type Feature,
  LegendFile,
  QuestIndex,
  StringId,
  StringsFile,
} from "../../src/data/schema.ts";
import { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import "../../src/index.css";
import { MapTip } from "../../src/map/PinTooltip.tsx";
import { FeatureCard } from "../../src/ui/FeatureCard.tsx";
import { GameUiContext } from "../../src/ui/gameUi.tsx";
import { gameSymbols } from "../browser.ts";
import { feature } from "../builders.ts";
import { Q1, index } from "../quests/data.ts";

const id = Schema.decodeSync(StringId);

test("MapTip keeps a long name inside the viewport at the lower right corner", async () => {
  await page.viewport(390, 844);
  const name = "Вход в пещеру у переправы через реку около разрушенной крепости";
  await render(
    <div className="relative h-dvh w-full">
      <MapTip name={name} x={385} y={840} lines={["Уровень 2"]} />
    </div>,
  );
  await document.fonts.ready;
  const tip = page.getByRole("tooltip").element();
  const bounds = tip.getBoundingClientRect();
  expect(bounds.left).toBeGreaterThanOrEqual(0);
  expect(bounds.right).toBeLessThanOrEqual(innerWidth);
  expect(bounds.bottom).toBeLessThanOrEqual(innerHeight + 0.5);
  expect(tip.scrollWidth).toBe(tip.clientWidth);
});

test("the header draws no frame of its own inside the card's (section 6.8)", async () => {
  await i18nReady;
  await page.viewport(1920, 1080);
  // The game's tooltipDelimiter is loaded and not drawn (owner feedback: no second-level frame).
  const symbols = gameSymbols({ tooltipDelimiter: [616, 43] });
  await render(
    <GameUiContext value={symbols}>
      <FeatureCard title="Novigrad" onGoInside={undefined} onClose={() => {}} />
    </GameUiContext>,
  );
  const header = page.getByRole("heading", { name: "Novigrad" }).element().parentElement!;
  expect(header.querySelector("img")).toBeNull();
  for (const element of [header, ...header.querySelectorAll(":not(button, button *)")]) {
    const style = getComputedStyle(element);
    expect(style.borderTopWidth, element.tagName).toBe("0px");
    expect(style.borderBottomWidth, element.tagName).toBe("0px");

    expect(style.backgroundImage, element.tagName).toBe("none");
  }
});

test("the card shows the pin's own description, else its type's, and the quests that start there with their level", async () => {
  await i18nReady;
  const strings = Schema.decodeSync(StringsFile)({
    locale: "en",
    strings: {
      "9000400": "The Fixture Errand",
      "9000420": "Suggested level",
      "9000601": "Something may be stored inside.",
      "9000602": "Two roads meet here.<br><font color='#ffffff'>Travel</font> starts here.",
    },
  });
  const legend = Schema.decodeSync(LegendFile)({
    pinTypes: [
      { pinType: "HollowTree", descriptionStringId: "9000601" },
      { pinType: "NoticeBoard", descriptionStringId: "9000601" },
    ],
    categories: [],
  });
  const quests = Schema.decodeSync(QuestIndex)({
    ...Schema.encodeSync(QuestIndex)(index),
    levelLabelStringId: "9000420",
    quests: Schema.encodeSync(QuestIndex)(index).quests.map((quest) =>
      quest.id === Q1 ? { ...quest, level: 7 } : quest,
    ),
  });
  const registry = AtomRegistry.make({
    initialValues: [
      [stringsAtom(DEFAULT_LOCALE), AsyncResult.success(strings), { skipInitialRun: true }],
      [legendAtom, AsyncResult.success(legend), { skipInitialRun: true }],
      [questsAtom(quests.region), AsyncResult.success(quests), { skipInitialRun: true }],
    ],
  });
  const card = (selected: Feature) =>
    render(
      <RegistryContext.Provider value={registry}>
        <FeatureCard
          title="Pin"
          feature={{ pin: selected, region: quests.region }}
          onGoInside={undefined}
          onClose={() => {}}
        />
      </RegistryContext.Provider>,
    );
  const own = await card({
    ...feature("fixture_crossing", "RoadSign"),
    descriptionStringId: id("9000602"),
  });
  await expect.element(page.getByText(/^Two roads meet here\./)).toBeVisible();
  expect(page.getByText(/^Two roads/).element().textContent).toBe(
    "Two roads meet here.\nTravel starts here.",
  );
  await own.unmount();
  const board = await card(feature("fixture_quest_board", "NoticeBoard"));
  await expect.element(page.getByText("Something may be stored inside.")).toBeVisible();
  const list = page.getByRole("list", { name: en.feature.quests });
  await expect.element(list.getByText("The Fixture Errand")).toBeVisible();
  await expect.element(list.getByText("Suggested level 7")).toBeVisible();
  await board.unmount();
  await card(feature("Whetstone", "Whetstone"));
  await expect.element(page.getByRole("list")).not.toBeInTheDocument();
  expect(document.querySelector("[data-details]")).toBeNull();
});

test("an indoor pin's card says its floor in words, also in its description, and offers to go inside", async () => {
  await i18nReady;
  const inside: Array<string> = [];
  await render(
    <FeatureCard
      title="Cellar door"
      level="Floor 1 (underground)"
      onGoInside={() => inside.push("in")}
      onClose={() => {}}
    />,
  );
  const card = page.getByRole("region", { name: en.feature.card });
  await expect.element(card.getByText("Floor 1 (underground)")).toBeVisible();
  expect(card.element().getAttribute("aria-description")).toBe("Floor 1 (underground)");
  await card.getByRole("button", { name: en.feature.goInside }).click();
  expect(inside).toEqual(["in"]);
});

test("Expand is offered only while the card's natural height passes half the window", async () => {
  await i18nReady;
  await page.viewport(1920, 500);
  await render(
    <FeatureCard
      title="Fixture Chest"
      floating
      onGoInside={undefined}
      onClose={() => {}}
      details={<div className="h-57.5" />}
    />,
  );
  const expand = page.getByRole("button", { name: en.feature.expand });
  // 230 px of details and the header pass half of 500 px, so the card is offered a larger size.
  await expect.element(expand).toBeVisible();
  // At 640 px half is 320: the card fits.
  await page.viewport(1920, 640);
  await expect.element(expand).not.toBeInTheDocument();
});
