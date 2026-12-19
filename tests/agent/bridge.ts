// Helpers the agent test files share.
import { expect } from "vitest";
import { page } from "vitest/browser";
import { agent } from "../../src/agent.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { fill } from "../browser.ts";

// Each test file has one bridge, which remembers what its earlier tests removed, as `offPage`.
export const onPage = () =>
  agent
    .snapshot()
    .filter(
      (entry) =>
        entry.offPage !== true && entry.component !== "more" && entry.component !== "closed",
    );

export const expectNames = (...expected: string[]) => {
  const labels = onPage().map(({ component, ref, label }) => {
    expect(label, `${component} ${ref} has no name`).toBeTruthy();
    return label ?? "";
  });
  expect(labels).toEqual([...new Set(labels)]);
  for (const label of expected) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label);
  }
  return labels;
};

// View's check boxes and commands lie in its dropdown, which the agent opens first, as it opens
// Settings (docs/ui.md section 6.5).
export const filterAction = (name: string) =>
  act(
    { ref: en.filters.viewOptions, action: "setOpen", args: [true] },
    { ref: name, action: "press" },
  );

export const setViewOption = (ref: string, checked: boolean) =>
  act(
    { ref: en.filters.viewOptions, action: "setOpen", args: [true] },
    { ref, action: "setChecked", args: [checked] },
  );
export const setHideCounts = (checked: boolean) => setViewOption(en.filters.hideCounts, checked);

export const act = async (
  ...steps: Array<{ ref: string; action: string; args?: Array<unknown> }>
) => {
  const result = await agent.act({ steps });
  expect(result.ok, result.error?.message).toBe(true);
  return result;
};

export const press = (ref: string) => act({ ref, action: "press" });

// The Filters tab's View options open in a dropdown from its button (docs/ui.md section 6.5).
export const viewTrigger = () =>
  page.getByRole("button", { name: en.filters.viewOptions, exact: true });
export const showView = async () => {
  await expect.element(viewTrigger()).toBeVisible();
  if (viewTrigger().element().getAttribute("aria-expanded") !== "true")
    await press(en.filters.viewOptions);
  await expect.element(viewTrigger()).toHaveAttribute("aria-expanded", "true");
};
export const groupRows = (name: string) => fill(en.filters.groupRows, { name });

export const helpDialog = () => page.getByRole("dialog", { name: en.shortcuts.heading });
export const singleKeys = () => page.getByRole("checkbox", { name: en.shortcuts.singleKeys });
export const questTab = () => page.getByRole("tab", { name: en.quests.heading });
export const questPanel = () => page.getByRole("region", { name: en.quests.heading });
export const legend = () => page.getByRole("tabpanel", { name: en.filters.heading });
// The left panel's tabs show one panel at a time (docs/ui.md 9.2); the agent picks one by value.
export const showTab = (tab: "filters" | "quests" | "gwent" | "items" | "bestiary") =>
  act({ ref: en.layout.choose, action: "setValue", args: [tab] });
// Every view with a framed text button, as the bridge lists it: a restyle must not rename,
// add or drop a control.
export const bridgeNames = () =>
  onPage()
    .map((entry) => `${entry.component} ${entry.label ?? ""}`)
    .toSorted();

export const CATEGORY_HEADERS = [
  [en.filters.group.travel, "general"],
  [en.filters.category.exploration, "exploration"],
] as const;
export const FEATURES = "/data/regions/fixture-land/features.0000000000000000.json";
