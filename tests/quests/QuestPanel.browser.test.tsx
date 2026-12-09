import { RegistryContext } from "@effect/atom-react";
import { Schema } from "effect";
import { AtomRegistry } from "effect/reactivity";
import { Suspense } from "react";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { QuestId } from "../../src/data/schema.ts";
import { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import "../../src/index.css";
import { QuestPanel } from "../../src/quests/QuestPanel.tsx";
import { TrackerRow } from "../../src/quests/QuestTracker.tsx";
import { QuestTypeFilter } from "../../src/quests/QuestTypeFilter.tsx";
import { GameUiContext } from "../../src/ui/gameUi.tsx";
import { PIXEL } from "../browser.ts";
import { Q1, entrance, index, interiors, q1, strings } from "./data.ts";

beforeAll(async () => {
  await i18nReady;
});
beforeEach(() => {
  localStorage.clear();
});

const show = (selected: QuestId | undefined, onSelect = vi.fn(), onFocus = vi.fn()) =>
  render(
    <RegistryContext.Provider value={AtomRegistry.make()}>
      <Suspense fallback={null}>
        <QuestTypeFilter />
        <QuestPanel
          quests={index}
          strings={strings}
          interiors={interiors}
          selected={selected}
          onSelect={onSelect}
          onFocus={onFocus}
        />
      </Suspense>
    </RegistryContext.Provider>,
  );
const reveal = (): Promise<void> => page.getByRole("button", { name: en.quests.reveal }).click();
// A filter row and a group header carry the same type name; each is found inside its own container.
const typeRow = (name: string) =>
  page.getByRole("group", { name: en.quests.typeFilter }).getByRole("button", { name });
const header = (name: string) =>
  page.getByRole("region", { name: en.quests.heading }).getByRole("button", { name });

test("the list shows quest titles, and hiding a type removes its quests", async () => {
  await show(undefined);
  await expect.element(page.getByRole("button", { name: "The Fixture Errand" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "The Fixture Contract" })).toBeVisible();
  await expect.element(page.getByText("Read the notice at the crossing.")).not.toBeInTheDocument();
  await expect.element(typeRow(en.quests.type.contract)).toHaveAttribute("aria-pressed", "true");
  await typeRow(en.quests.type.contract).click();
  await expect.element(typeRow(en.quests.type.contract)).toHaveAttribute("aria-pressed", "false");
  await expect
    .element(page.getByRole("button", { name: "The Fixture Contract" }))
    .not.toBeInTheDocument();
  await expect.element(header(en.quests.type.contract)).not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: "The Fixture Errand" })).toBeVisible();
});

test("quests are grouped under a header per type, which closes and opens its group", async () => {
  await show(undefined);
  await expect.element(header(en.quests.type.contract)).toHaveAttribute("aria-expanded", "true");
  await header(en.quests.type.contract).click();
  await expect.element(header(en.quests.type.contract)).toHaveAttribute("aria-expanded", "false");
  await expect
    .element(page.getByRole("button", { name: "The Fixture Contract" }))
    .not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: "The Fixture Errand" })).toBeVisible();
  await header(en.quests.type.contract).click();
  await expect.element(page.getByRole("button", { name: "The Fixture Contract" })).toBeVisible();
});

test("choosing a quest reports its ID", async () => {
  const onSelect = vi.fn();
  await show(undefined, onSelect);
  await page.getByRole("button", { name: "The Fixture Errand" }).click();
  expect(onSelect).toHaveBeenCalledWith(Q1);
});

test("a chosen quest shows only its first stage until it is revealed", async () => {
  await show(q1);
  await expect
    .element(page.getByRole("heading", { level: 2, name: "The Fixture Errand" }))
    .toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Read the notice at the crossing." }))
    .toBeVisible();
  await expect.element(page.getByRole("button", { name: "Search the old orchard." })).toBeVisible();
  await expect.element(page.getByText("Find the strongbox in the vault.")).not.toBeInTheDocument();
  await expect.element(page.getByText("Open the sealed door.")).not.toBeInTheDocument();
  await expect
    .element(page.getByText(en.quests.hidden_other.replace("{{count}}", "4")))
    .toBeVisible();
  await reveal();
  await expect
    .element(page.getByRole("button", { name: "Find the strongbox in the vault." }))
    .toBeVisible();
  await expect.element(page.getByRole("button", { name: "Open the sealed door." })).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: en.quests.reveal }))
    .not.toBeInTheDocument();
});

test("a revealed quest stays revealed after a remount", async () => {
  const screen = await show(q1);
  await reveal();
  await expect
    .element(page.getByRole("button", { name: "Find the strongbox in the vault." }))
    .toBeVisible();
  await screen.unmount();
  await show(q1);
  await expect
    .element(page.getByRole("button", { name: "Find the strongbox in the vault." }))
    .toBeVisible();
  await expect
    .element(page.getByRole("button", { name: en.quests.reveal }))
    .not.toBeInTheDocument();
});

test("an unresolved objective is listed without a marker", async () => {
  await show(q1);
  await reveal();
  await expect.element(page.getByText("Wait until dusk.")).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Wait until dusk." }))
    .not.toBeInTheDocument();
  await expect.element(page.getByText(en.quests.noPosition)).toBeVisible();
});

test("choosing an objective reports where the map should go", async () => {
  const onFocus = vi.fn();
  await show(q1, vi.fn(), onFocus);
  await page.getByRole("button", { name: "Search the old orchard." }).click();
  expect(onFocus).toHaveBeenLastCalledWith({ x: 120, y: -80, sel: undefined });
  await reveal();
  await page.getByRole("button", { name: "Find the strongbox in the vault." }).click();
  expect(onFocus).toHaveBeenLastCalledWith({ x: 145, y: -170, sel: entrance });
});

test("the back button clears the choice", async () => {
  const onSelect = vi.fn();
  await show(q1, onSelect);
  await page.getByRole("button", { name: en.quests.back }).click();
  expect(onSelect).toHaveBeenCalledWith(undefined);
});

test("a quest that is not in the data says so", async () => {
  await show(Schema.decodeSync(QuestId)("A0000000-00000000-00000000-000000FF"));
  await expect.element(page.getByText(en.quests.unknown)).toBeVisible();
  await expect.element(page.getByRole("button", { name: en.quests.back })).toBeVisible();
});

test("the tracked objective's pin ends 5.05 px from the row's right, its image rounded up to 28 px (section 6.13)", async () => {
  // trackerPinGeneric as `symbolImages` gives it: 27.4 px drawn at the left of a 28 px image.
  const symbols = new Map([["trackerPinGeneric", { src: PIXEL, width: 28, height: 28 }]]);
  await render(
    <GameUiContext value={symbols}>
      <ul>
        <TrackerRow text="objective" highlighted />
      </ul>
    </GameUiContext>,
  );
  const row = page.getByText("objective").element().parentElement?.getBoundingClientRect();
  const pin = document.querySelector("img")?.getBoundingClientRect();
  expect((row?.right ?? 0) - ((pin?.left ?? 0) + 27.4)).toBeCloseTo(5.05, 1);
});
