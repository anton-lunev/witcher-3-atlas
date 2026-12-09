import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { agent } from "../../src/agent.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { fill } from "../browser.ts";
import { card, dialog, floorButton, restoreUrl } from "../open-app.ts";
import { DOOR, openRegion, param, prepare } from "./fixture.ts";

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

// The steps below wait for the controls the other lanes are turning into UI SDK parts.
test.todo(
  'the snapshot lists every legend row and the layer switch: expect labels to contain "General (1)", "Exploration (2)", "Buffs (0)", "Other (0)", "Not on the game\'s map (0)", "Base game (3)", "Hearts of Stone (0)", "Blood and Wine (0)", the quest-type rows en.quests.type.main, en.quests.type.secondary, en.quests.type.contract and en.quests.type.treasureHunt ("Main quests", "Secondary quests", "Contracts", "Treasure hunts" today), and en.map.layerSwitch',
);
test.todo(
  'an agent searches for a place and chooses it: act [{ ref: en.search.label, action: "setValue", args: ["Fixture Crossing"] }, { ref: en.search.label, action: "press", args: ["Fixture Crossing"] }] (setValue only filters; the press chooses the suggestion; confirm the action name in the Autocomplete\'s snapshot entry), then expect param("sel") to be CROSSING and the card titled "Fixture Crossing"',
);
test.todo(
  'an agent searches for a quest and chooses it: act [{ ref: en.search.label, action: "setValue", args: ["The Fixture Errand"] }, { ref: en.search.label, action: "press", args: ["The Fixture Errand"] }] (as above), then expect param("quest") to be Q1 and the quest panel open on it',
);
test.todo(
  'an agent hides a category: act [{ ref: "Exploration (2)", action: "press" }], then expect row("Exploration", 2) to have aria-pressed "false" and showing(1, 3); press again to show it',
);
test.todo(
  'an agent steps the artwork layer: act [{ ref: en.map.layerNext, action: "press" }], then expect param("layer") to be "outdoor" and the switch to read en.map.layer.outdoor; act [{ ref: en.map.layerPrevious, action: "press" }] puts "regional" back',
);
test.todo(
  'an agent opens a quest: act [{ ref: "The Fixture Errand", action: "press" }], then expect param("quest") to be Q1 and the panel to show en.quests.back; act [{ ref: en.quests.back, action: "press" }] clears it',
);
