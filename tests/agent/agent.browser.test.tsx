import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { agent } from "../../src/agent.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { fill } from "../browser.ts";
import {
  card,
  dialog,
  field,
  floorButton,
  HIDDEN,
  openApp,
  restoreUrl,
  row,
  SHOWN,
  showing,
} from "../open-app.ts";
import { Q1 } from "../quests/data.ts";
import { CROSSING, DOOR, openRegion, param, prepare } from "./fixture.ts";

beforeEach(prepare);
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(414, 896);
});

// The file's one bridge remembers what earlier tests removed, as `offPage`.
const onPage = () =>
  agent.snapshot().filter((entry) => entry.offPage !== true && entry.component !== "more");

const expectEveryoneNamed = (): Array<string> => {
  const entries = onPage();
  for (const entry of entries) {
    expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy();
  }
  return entries.map((entry) => entry.label ?? "");
};

const act = async (...steps: Array<{ ref: string; action: string; args?: Array<unknown> }>) => {
  const result = await agent.act({ steps });
  expect(result.ok, result.error?.message).toBe(true);
  return result;
};

const helpDialog = () => page.getByRole("dialog", { name: en.shortcuts.heading });
const singleKeys = () => page.getByRole("checkbox", { name: en.shortcuts.singleKeys });
const questToggle = () => page.getByRole("button", { name: en.quests.heading, exact: true });
const questPanel = () => page.getByRole("region", { name: en.quests.heading });

test("every component an agent sees has a name, and the page's controls are listed", async () => {
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}`);
  const labels = expectEveryoneNamed();
  for (const label of [
    en.search.label,
    en.quests.heading,
    en.shortcuts.open,
    en.feature.open,
    en.feature.close,
  ]) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label);
  }
});

test("an agent opens the shortcut list, turns single-key shortcuts off and closes the list", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  const url = location.search;

  await act({ ref: en.shortcuts.open, action: "press" });
  await expect.element(helpDialog()).toBeVisible();
  expect(expectEveryoneNamed()).toEqual(
    expect.arrayContaining([en.shortcuts.heading, en.shortcuts.singleKeys]),
  );

  const off = await act({ ref: en.shortcuts.singleKeys, action: "setChecked", args: [false] });
  await expect.element(singleKeys()).not.toBeChecked();
  expect(Object.values(off.values)).toContain(false);
  expect(localStorage.getItem("atlas.singleKeyShortcuts")).toBe("false");

  await act({ ref: en.shortcuts.singleKeys, action: "setChecked", args: [true] });
  await expect.element(singleKeys()).toBeChecked();
  expect(localStorage.getItem("atlas.singleKeyShortcuts")).toBe("true");

  await act({ ref: en.shortcuts.heading, action: "press", args: [en.shortcuts.closeDialog] });
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(location.search).toBe(url);
});

test("an agent closes and opens the quest panel", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(questPanel()).toBeVisible();

  await act({ ref: en.quests.heading, action: "press" });
  await expect.element(questToggle()).toHaveAttribute("aria-expanded", "false");
  await expect.element(questPanel()).not.toBeInTheDocument();

  await act({ ref: en.quests.heading, action: "press" });
  await expect.element(questToggle()).toHaveAttribute("aria-expanded", "true");
  await expect.element(questPanel()).toBeVisible();
});

test("an agent opens a place's floor plan, changes the floor and closes the plan", async () => {
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}`);
  await expect.element(card()).toBeVisible();

  await act({ ref: en.feature.open, action: "press" });
  await expect.element(dialog("Entrance")).toBeVisible();
  expect(param("floor")).toBe("house.1");
  expectEveryoneNamed();

  await act({ ref: fill(en.interior.floor, { number: 2 }), action: "toggle" });
  await expect.poll(() => param("floor")).toBe("house.2");
  await expect.element(floorButton(2)).toHaveAttribute("aria-pressed", "true");

  await act({ ref: "dialog", action: "press", args: [en.interior.close] });
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await expect.poll(() => param("floor")).toBeNull();
  expect(param("sel")).toBe(DOOR);
});

const option = (name: string, number: number) => fill(en.filters.option, { name, number });
const LEGEND_ROWS = [
  option(en.filters.category.general, 1),
  option(en.filters.category.exploration, 2),
  option(en.filters.category.buffs, 0),
  option(en.filters.category.other, 0),
  option(en.filters.category.hidden, 0),
  option(en.filters.expansion.base, 3),
  option(en.filters.expansion.heartsOfStone, 0),
  option(en.filters.expansion.bloodAndWine, 0),
  en.quests.legendType.main,
  en.quests.legendType.secondary,
  en.quests.legendType.contract,
  en.quests.legendType.treasureHunt,
];

test("the snapshot lists every legend row, the journal sections and the artwork arrows", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  const labels = expectEveryoneNamed();
  for (const label of [
    ...LEGEND_ROWS,
    en.quests.journalGroups,
    en.map.layerPrevious,
    en.map.layerNext,
  ]) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label);
  }
});

const duplicates = (): Array<string> => {
  const labels = onPage().map((entry) => entry.label ?? "");
  return [...new Set(labels.filter((label, at) => labels.indexOf(label) !== at))];
};

// A trigger or close part that renders the atlas's Button, itself a UI SDK part, is listed twice.
test("no two components share a name on the region page with the legend and the journal", async () => {
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}`);
  await expect.element(questPanel()).toBeVisible();
  expect(duplicates()).toEqual([]);
});

test("no two components share a name with the floor plan open", async () => {
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}&floor=house.1`);
  await expect.element(dialog("Entrance")).toBeVisible();
  expect(duplicates()).toEqual([]);
});

test("no two components share a name with the shortcut list open", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  await act({ ref: en.shortcuts.open, action: "press" });
  await expect.element(helpDialog()).toBeVisible();
  expect(duplicates()).toEqual([]);
});

test("on a phone no two components share a name", async () => {
  await page.viewport(390, 844);
  await openApp("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(page.getByRole("button", { name: en.filters.heading })).toBeVisible();
  expect(duplicates()).toEqual([]);
});

test("an agent searches for a place and chooses it", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  await act(
    { ref: en.search.label, action: "setValue", args: ["Fixture"] },
    { ref: en.search.label, action: "setValue", args: ["Fixture Crossing"] },
  );
  await expect.poll(() => param("sel")).toBe(CROSSING);
  await expect.element(card()).toBeVisible();
  await expect.element(card().getByRole("heading", { name: "Fixture Crossing" })).toBeVisible();
  await expect.element(field()).toHaveValue("Fixture Crossing");
});

test("an agent searches for a quest and chooses it", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  await act({ ref: en.quests.heading, action: "press" });
  await expect.element(questPanel()).not.toBeInTheDocument();
  await act(
    { ref: en.search.label, action: "setValue", args: ["Errand"] },
    { ref: en.search.label, action: "setValue", args: ["The Fixture Errand"] },
  );
  await expect.poll(() => param("quest")).toBe(Q1);
  await expect.element(questPanel()).toBeVisible();
  await expect.element(questPanel().getByRole("button", { name: en.quests.back })).toBeVisible();
});

test("an agent hides a category and shows it again", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  const url = location.search;
  const exploration = option(en.filters.category.exploration, 2);

  await act({ ref: exploration, action: "setPressed", args: [false] });
  await expect.element(row(en.filters.category.exploration, 2)).toHaveAttribute(...HIDDEN);
  await expect.element(showing(1, 3)).toBeVisible();

  await act({ ref: exploration, action: "setPressed", args: [true] });
  await expect.element(row(en.filters.category.exploration, 2)).toHaveAttribute(...SHOWN);
  await expect.element(showing(3, 3)).toBeVisible();
  expect(location.search).toBe(url);
});

test("an agent steps the artwork layer forward and back", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  const layerValue = () =>
    page.getByRole("group", { name: en.map.layerSwitch }).getByRole("status");

  await act({ ref: en.map.layerNext, action: "press" });
  await expect.poll(() => param("layer")).toBe("outdoor");
  await expect.element(layerValue()).toHaveTextContent(en.map.layer.outdoor);

  await act({ ref: en.map.layerPrevious, action: "press" });
  await expect.poll(() => param("layer")).toBe("regional");
  await expect.element(layerValue()).toHaveTextContent(en.map.layer.regional);
});

test("an agent opens a quest from the journal and goes back to all quests", async () => {
  await openRegion("/fixture-land?x=-100&y=-150&res=0.5");
  await act({ ref: "The Fixture Errand", action: "press" });
  await expect.poll(() => param("quest")).toBe(Q1);
  const back = questPanel().getByRole("button", { name: en.quests.back });
  await expect.element(back).toBeVisible();

  await act({ ref: en.quests.back, action: "press" });
  await expect.poll(() => param("quest")).toBeNull();
  await expect.element(back).not.toBeInTheDocument();
  await expect
    .element(questPanel().getByRole("button", { name: "The Fixture Errand" }))
    .toBeVisible();
});
