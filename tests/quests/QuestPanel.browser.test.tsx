import { RegistryContext } from "@effect/atom-react";
import { Collapsible, CollapsiblePanel } from "@ui-sdk/react/collapsible";
import { Schema } from "effect";
import { AtomRegistry } from "effect/reactivity";
import { Profiler, Suspense } from "react";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { QuestId, QuestIndex, StringsFile } from "../../src/data/schema.ts";
import { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import "../../src/index.css";
import { QuestPanel } from "../../src/quests/QuestPanel.tsx";
import { TrackerRow, TrackerTitle } from "../../src/quests/QuestTracker.tsx";
import { QuestTypeFilter } from "../../src/quests/QuestTypeFilter.tsx";
import { GameUiContext } from "../../src/ui/gameUi.tsx";
import { expectHover, fill, gameSymbols } from "../browser.ts";
import {
  Q1,
  Q2,
  entrance,
  errand,
  index,
  interiors,
  q1,
  q2,
  strings,
  withUnorderedErrand,
} from "./data.ts";

const commits = vi.hoisted(() => vi.fn());
vi.mock(import("../../src/ui/FoundToggle.tsx"), async (original) => {
  const { FoundCheck, FoundToggle, ...rest } = await original();
  return {
    ...rest,
    FoundCheck: (props) => (
      <Profiler id={props.progressKey} onRender={commits}>
        <FoundCheck {...props} />
      </Profiler>
    ),
    FoundToggle,
  };
});

beforeAll(async () => {
  await i18nReady;
});
beforeEach(() => {
  localStorage.clear();
});

const show = (
  selected: QuestId | undefined,
  onSelect = vi.fn(),
  onFocus = vi.fn(),
  questStrings = strings,
  quests = index,
) =>
  render(
    <RegistryContext.Provider value={AtomRegistry.make()}>
      <GameUiContext
        value={gameSymbols({ questRowGradient: [187, 80], checkOn: [12, 12], checkOff: [16, 16] })}
      >
        <Suspense fallback={null}>
          <Collapsible defaultOpen>
            <TrackerTitle title={en.quests.heading} toggle={{ keys: "Q" }} />
            <QuestTypeFilter quests={quests} />
            <CollapsiblePanel>
              <QuestPanel
                quests={quests}
                strings={questStrings}
                interiors={interiors}
                selected={selected}
                onSelect={onSelect}
                onFocus={onFocus}
              />
            </CollapsiblePanel>
          </Collapsible>
        </Suspense>
      </GameUiContext>
    </RegistryContext.Provider>,
  );
const reveal = (): Promise<void> => page.getByRole("button", { name: en.quests.reveal }).click();
const button = (name: string) => page.getByRole("button", { name: new RegExp(name, "i") });

test("marking a quest commits only that row's progress control", async () => {
  commits.mockClear();
  await show(undefined);
  const name = fill(en.progress.markQuest, { name: "The Fixture Errand" });
  const check = page.getByRole("checkbox", { name });
  await expect.element(check).toBeEnabled();
  // The row's tooltip names the source of its state (owner, 2026-12-12).
  await check.hover();
  await expect
    .element(
      page.getByRole("tooltip", {
        name: fill(en.progress.source.mark, { state: en.progress.notDone }),
      }),
    )
    .toBeVisible();
  const committedKeys = () => new Set(commits.mock.calls.map(([key]) => key));
  expect(committedKeys()).toContain(`quest:${Q2}`);
  commits.mockClear();
  check.element().focus();
  await userEvent.keyboard(" ");
  await expect.element(check).toBeChecked();
  expect(committedKeys()).toEqual(new Set([`quest:${Q1}`]));
});

test("every journal group has a name that resolves without the journal container", async () => {
  const story = index.quests.find(({ type }) => type === "main");
  const hunt = index.quests.find(({ type }) => type === "treasure-hunt");
  if (story === undefined || hunt === undefined) throw new Error("Expected every quest type");
  await show(undefined, vi.fn(), vi.fn(), {
    ...strings,
    strings: {
      ...strings.strings,
      [story.titleStringId]: "The fixture path",
      [hunt.titleStringId]: "The fixture treasure",
    },
  });
  for (const name of Object.values(en.quests.journalType)) {
    await expect.element(button(name)).toHaveAttribute("aria-expanded", "true");
    await expect.element(button(name)).not.toHaveAttribute("aria-pressed");
  }
  for (const name of Object.values(en.quests.legendType)) {
    await expect.element(button(name)).toHaveAttribute("aria-pressed", "true");
    await expect.element(button(name)).not.toHaveAttribute("aria-expanded");
  }
});

test("the journal row names the quest and clipped details supply their own tooltip", async () => {
  await show(undefined, vi.fn(), vi.fn(), strings, {
    ...index,
    quests: index.quests.map((quest) => (quest.id === Q1 ? { ...quest, part: 1 } : quest)),
  });
  const quest = button("The Fixture Errand");
  await expect.element(quest).toBeVisible();
  await document.fonts.ready;
  const lines = quest.element().querySelectorAll<HTMLElement>(".truncate");
  expect(quest.element()).toHaveAttribute("title", "The Fixture Errand");
  expect(lines).toHaveLength(1);
  for (const line of lines) {
    line.style.maxWidth = "1rem";
    await expect.poll(() => line.title).toBe(line.textContent);
    line.style.removeProperty("max-width");
    await expect.poll(() => line.title).toBe("");
  }
});

test("the journal toggle and the return action are individually named", async () => {
  await show(q1);
  for (const name of [
    en.quests.heading,
    en.quests.back,
    en.quests.reveal,
    "Read the notice at the crossing.",
  ]) {
    await expectHover(page.getByRole("button", { name, exact: true }));
  }
});

test("the list shows quest titles, and hiding a type removes its quests", async () => {
  await show(undefined);
  await expect.element(page.getByRole("button", { name: "The Fixture Errand" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "The Fixture Contract" })).toBeVisible();
  await expect.element(page.getByText("Read the notice at the crossing.")).not.toBeInTheDocument();
  const contracts = button(en.quests.legendType.contract);
  await expect.element(contracts).toHaveAttribute("aria-pressed", "true");
  contracts.element().focus();
  await userEvent.keyboard("{Space}");
  await expect.element(contracts).toHaveAttribute("aria-pressed", "false");
  await expect
    .element(page.getByRole("button", { name: "The Fixture Contract" }))
    .not.toBeInTheDocument();
  await expect.element(button(en.quests.journalType.contract)).not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: "The Fixture Errand" })).toBeVisible();
  const secondary = button(en.quests.legendType.secondary);
  secondary.element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(secondary).toHaveAttribute("aria-pressed", "false");
  await expect.element(button(en.quests.journalType.secondary)).not.toBeInTheDocument();
  await userEvent.keyboard("{Enter}");
  await expect
    .element(button(en.quests.journalType.secondary))
    .toHaveAttribute("aria-expanded", "true");
});

test("quests are grouped under a header per type, which closes and opens its group", async () => {
  await show(undefined);
  const trigger = button(en.quests.journalType.contract);
  await expect.element(trigger).toHaveAttribute("aria-expanded", "true");
  await expect.element(trigger).not.toHaveAttribute("aria-disabled");
  await expectHover(trigger);
  const controls = trigger.element().getAttribute("aria-controls");
  expect(controls).toBeTruthy();
  expect(document.getElementById(controls ?? "")?.textContent).toContain("The Fixture Contract");
  trigger.element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(trigger).toHaveAttribute("aria-expanded", "false");
  await expect
    .element(page.getByRole("button", { name: "The Fixture Contract" }))
    .not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: "The Fixture Errand" })).toBeVisible();
  await trigger.click();
  await expect.element(page.getByRole("button", { name: "The Fixture Contract" })).toBeVisible();
});

test("two quests with one title are numbered by part in story order, with a line that says the part", async () => {
  const [first, second, ...rest] = index.quests;
  // The index lists the later part first; its number follows the story, not the list.
  const parts = { ...index, quests: [{ ...first!, part: 2 }, { ...second!, part: 1 }, ...rest] };
  const onSelect = vi.fn();
  await show(
    undefined,
    onSelect,
    vi.fn(),
    { ...strings, strings: { ...strings.strings, [second!.titleStringId]: "The Fixture Errand" } },
    parts,
  );
  for (const [quest, number] of [
    [first!, 2],
    [second!, 1],
  ] as const) {
    const name = `The Fixture Errand (${number})`;
    const row = page.getByRole("button", { name, exact: true });
    await expect.element(row).toBeVisible();
    await expect
      .element(row.getByText(en.quests.part.replace("{{number}}", String(number))))
      .toBeVisible();
    await row.click();
    expect(onSelect).toHaveBeenLastCalledWith(quest.id);
    await expect
      .element(
        page.getByRole("checkbox", {
          name: `Mark quest as done: ${name}`,
          exact: true,
        }),
      )
      .toBeVisible();
  }
  await expect
    .element(page.getByRole("button", { name: "The Fixture Errand", exact: true }))
    .not.toBeInTheDocument();
});

test("a region with no quests explains why the journal is empty", async () => {
  await show(undefined, vi.fn(), vi.fn(), strings, { ...index, quests: [] });
  await expect.element(page.getByText(en.quests.empty)).toBeVisible();
  await expect.element(page.getByText(en.quests.none)).not.toBeInTheDocument();
});

test("choosing a quest reports its ID", async () => {
  const onSelect = vi.fn();
  await show(undefined, onSelect);
  const quest = page.getByRole("button", { name: "The Fixture Errand", exact: true });
  await expect.element(quest).toBeVisible();
  // The hover fill fills the selection frame's box, 12 px in from the button (docs/ui.md §6.15).
  const fill = () => getComputedStyle(quest.element(), "::before");
  const rest = fill().backgroundColor;
  expect([fill().left, fill().height]).toEqual([
    "12px",
    getComputedStyle(quest.element(), "::after").height,
  ]);
  await quest.hover();
  expect(getComputedStyle(quest.element()).cursor).toBe("pointer");
  await expect.poll(() => fill().backgroundColor).not.toBe(rest);
  expect(getComputedStyle(quest.element(), "::after").visibility).toBe("hidden");
  await expect.element(quest).not.toHaveAttribute("aria-disabled");
  await expect.element(quest).not.toHaveAttribute("aria-pressed");
  quest.element().focus();
  await userEvent.keyboard("{Enter}");
  expect(onSelect).toHaveBeenCalledWith(Q1);
});

test("a chosen quest shows its next three objectives until it is revealed", async () => {
  await show(q1);
  await expect
    .element(page.getByRole("heading", { level: 2, name: "The Fixture Errand" }))
    .toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Read the notice at the crossing." }))
    .toBeVisible();
  await expect.element(page.getByRole("button", { name: "Search the old orchard." })).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Find the strongbox in the vault." }))
    .toBeVisible();
  await expect.element(page.getByText("Wait until dusk.")).not.toBeInTheDocument();
  await expect.element(page.getByText("Open the sealed door.")).not.toBeInTheDocument();
  await expect
    .element(page.getByText(en.quests.hidden_other.replace("{{count}}", "3")))
    .toBeVisible();
  await reveal();
  await expect.element(page.getByText("Wait until dusk.")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Open the sealed door." })).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: en.quests.reveal }))
    .not.toBeInTheDocument();
});

test("a chosen quest shows its level and its first journal entry, the later ones once revealed", async () => {
  const described = Schema.decodeSync(QuestIndex)({
    ...Schema.encodeSync(QuestIndex)(index),
    levelLabelStringId: "9000420",
    quests: Schema.encodeSync(QuestIndex)(index).quests.map((quest) =>
      quest.id === Q1
        ? {
            ...quest,
            objectives: quest.objectives.slice(0, 2),
            level: 7,
            descriptionStringIds: ["9000417", "9000418"],
          }
        : quest,
    ),
  });
  await show(
    q1,
    vi.fn(),
    vi.fn(),
    Schema.decodeSync(StringsFile)({
      locale: "en",
      strings: {
        ...Schema.encodeSync(StringsFile)(strings).strings,
        "9000417": "A notice<br>asks for <i>help</i>.",
        "9000418": "The miller wants the orchard.",
        "9000420": "Suggested level",
      },
    }),
    described,
  );
  await expect.element(page.getByText("Suggested level 7")).toBeVisible();
  const first = page.getByText(/^A notice/);
  await expect.element(first).toBeVisible();
  expect(first.element().textContent).toBe("A notice\nasks for help.");
  await expect.element(page.getByText("The miller wants the orchard.")).not.toBeInTheDocument();
  await expect
    .element(page.getByText(en.quests.hiddenEntries_one.replace("{{count}}", "1")))
    .toBeVisible();
  await reveal();
  await expect.element(page.getByText("The miller wants the orchard.")).toBeVisible();
});

test("a quest that starts after others names them in one sentence", async () => {
  const encoded = Schema.encodeSync(QuestIndex)(index);
  const after = Schema.decodeSync(QuestIndex)({
    ...encoded,
    quests: encoded.quests.map((quest) =>
      quest.id === Q2
        ? {
            ...quest,
            after: [
              { quest: Q1, titleStringId: "9000400" },
              { quest: Q1, titleStringId: "9000421" },
            ],
          }
        : quest,
    ),
  });
  const questStrings = Schema.decodeSync(StringsFile)({
    locale: "en",
    strings: {
      ...Schema.encodeSync(StringsFile)(strings).strings,
      "9000421": "The Fixture Hunt's End",
    },
  });
  await show(q2, vi.fn(), vi.fn(), questStrings, after);
  await expect
    .element(page.getByText("Starts after The Fixture Errand and The Fixture Hunt's End"))
    .toBeVisible();
});

test("a quest with no predecessor names none", async () => {
  await show(q1);
  await expect
    .element(page.getByRole("heading", { level: 2, name: "The Fixture Errand" }))
    .toBeVisible();
  await expect.element(page.getByText(/^Starts after/)).not.toBeInTheDocument();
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
  expect(onFocus).toHaveBeenLastCalledWith(
    { x: 120, y: -80, sel: undefined },
    errand?.objectives[1]?.id,
  );
  await reveal();
  await page.getByRole("button", { name: "Find the strongbox in the vault." }).click();
  expect(onFocus).toHaveBeenLastCalledWith(
    { x: 145, y: -170, sel: entrance },
    errand?.objectives[2]?.id,
  );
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

test("the tracked objective's pin stays about 5 px from the row's right edge (section 6.13)", async () => {
  // trackerPinGeneric's file: 27.4 px drawn at the left of a 28 px image.
  const symbols = gameSymbols({ trackerPinGeneric: [28, 28] });
  await render(
    <GameUiContext value={symbols}>
      <ul>
        <TrackerRow text="objective" highlighted />
      </ul>
    </GameUiContext>,
  );
  const row = page.getByText("objective").element().parentElement?.getBoundingClientRect();
  const pin = document.querySelector("img")?.getBoundingClientRect();
  expect(Math.abs((row?.right ?? 0) - ((pin?.left ?? 0) + 27.4) - 5)).toBeLessThanOrEqual(2);
});

test("each objective has one done box, and a text the quest repeats is one row that marks both", async () => {
  const repeated = {
    ...strings,
    strings: { ...strings.strings, "9000407": "Search the old orchard." },
  };
  await show(q1, vi.fn(), vi.fn(), repeated);
  await reveal();
  const boxes = page.getByRole("checkbox", { name: /^Mark objective as done/ });
  await expect.poll(() => boxes.elements().length).toBe(5);
  await expect.element(page.getByText("Search the old orchard.")).toBeVisible();
  const orchard = page.getByRole("checkbox", {
    name: "Mark objective as done: Search the old orchard. (2)",
    exact: true,
  });
  const check = orchard.element();
  const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(0.5);
  const expectArt = (name: string) => {
    const icon = check.querySelector(`img[src*="${name}"]`);
    expect(icon).not.toBeNull();
    const art = icon!.getBoundingClientRect();
    const slot = check.parentElement!.getBoundingClientRect();
    const target = check.closest("label")!.getBoundingClientRect();
    near(slot.width, 28);
    near(slot.height, 28);
    near(art.left + art.width / 2, target.left + target.width / 2);
    near(art.top + art.height / 2 - 1, target.top + target.height / 2);
  };
  expectArt("checkOff");
  await orchard.click();
  await expect.element(orchard).toBeChecked();
  expectArt("checkOn");
  const stored = Object.keys(JSON.parse(localStorage.getItem("atlas.progress") ?? "{}").entries);
  expect(stored.sort()).toEqual(
    [errand!.objectives[1]!.id, errand!.objectives[4]!.id].map((id) => `objective:${id}`).sort(),
  );
});

test("an objective marked done brings the next one in, before the later stages are revealed", async () => {
  await show(q1);
  await expect.element(page.getByText("Wait until dusk.")).not.toBeInTheDocument();
  await page
    .getByRole("checkbox", {
      name: "Mark objective as done: Read the notice at the crossing. (1)",
      exact: true,
    })
    .click();
  await expect.element(page.getByText("Wait until dusk.")).toBeVisible();
  await expect.element(page.getByText("Open the sealed door.")).not.toBeInTheDocument();
  await expect
    .element(page.getByText(en.quests.hidden_other.replace("{{count}}", "2")))
    .toBeVisible();
});

test("a status line says how each place is shown, in the reader's words", async () => {
  await show(q1);
  await reveal();
  for (const line of [
    en.quests.kind.area,
    en.quests.kind.mobile,
    en.quests.kind.conditional,
    en.quests.noPosition,
  ]) {
    await expect.element(page.getByText(line, { exact: true })).toBeVisible();
  }
});

// The panel's headings and objective lines in document order.
const journalLines = (): ReadonlyArray<string> => {
  const journal = page.getByRole("region", { name: en.quests.heading }).element();
  return [...journal.querySelectorAll("h3, li")].map((element) =>
    element.matches("h3") ? "#heading" : (element.textContent ?? ""),
  );
};

test("objectives the graph never reached are listed after the ordered ones, under their own heading", async () => {
  await show(q1, vi.fn(), vi.fn(), strings, withUnorderedErrand([0, 3]));
  // The ordered ones fill the three shown first, so the heading waits for the reveal.
  await expect
    .element(page.getByRole("heading", { level: 3, name: en.quests.orderUnknown }))
    .not.toBeInTheDocument();
  await expect.element(page.getByText("Read the notice at the crossing.")).not.toBeInTheDocument();
  await reveal();
  const heading = page.getByRole("heading", { level: 3, name: en.quests.orderUnknown });
  await expect.element(heading).toBeVisible();
  const expected = [
    "Search the old orchard.",
    "Find the strongbox in the vault.",
    "Talk to the courier.",
    "Open the sealed door.",
    "#heading",
    "Read the notice at the crossing.",
    "Wait until dusk.",
  ];
  const lines = journalLines();
  expect(lines).toHaveLength(expected.length);
  expected.forEach((text, line) => expect(lines[line]).toContain(text));
  // The flagged lines are a list of their own, named by the heading; the numbers run on.
  await expect
    .poll(
      () =>
        page.getByRole("list", { name: en.quests.orderUnknown }).getByRole("listitem").elements()
          .length,
    )
    .toBe(2);
  await expect
    .element(
      page.getByRole("checkbox", {
        name: "Mark objective as done: Read the notice at the crossing. (5)",
        exact: true,
      }),
    )
    .toBeVisible();
});

test("the heading shows only once a flagged step is visible, and no flag means no heading", async () => {
  await show(q1, vi.fn(), vi.fn(), strings, withUnorderedErrand([0, 1, 2, 3]));
  // Two ordered steps, then the first flagged one is the third shown; the rest stay hidden.
  await expect
    .element(page.getByRole("heading", { level: 3, name: en.quests.orderUnknown }))
    .toBeVisible();
  await expect.element(page.getByText("Read the notice at the crossing.")).toBeVisible();
  await expect.element(page.getByText("Search the old orchard.")).not.toBeInTheDocument();
  await expect
    .element(page.getByText(en.quests.hidden_other.replace("{{count}}", "3")))
    .toBeVisible();
});

test("a quest with no flagged objective has no such heading", async () => {
  await show(q1);
  await reveal();
  await expect.element(page.getByText("Wait until dusk.")).toBeVisible();
  await expect
    .element(page.getByRole("heading", { level: 3, name: en.quests.orderUnknown }))
    .not.toBeInTheDocument();
});
