import { type Page, expect } from "@playwright/test";
import { en } from "./catalog.ts";

/** The journey's stages, in order; `after` is called once at the end of each. */
export type JourneyStage =
  | "1-quest"
  | "2-revealed"
  | "3-entrance"
  | "4-layer"
  | "5-floor"
  | "6-reload"
  | "7-back";

export interface JourneyValues {
  readonly region: string;
  readonly quest: string;
  readonly title: string;
  /** Typed into the search field; its first result must be the quest. */
  readonly search: string;
  /** The text of the objective that lies on a floor of an interior. */
  readonly indoor: string;
  /** The fixture's entrance the indoor objective sends the map to, and where it is. */
  readonly entrance?: { readonly id: string; readonly x: number; readonly y: number };
}

/** The value of a search parameter of the page's current URL. */
export const param = (page: Page, name: string): string | null =>
  new URL(page.url()).searchParams.get(name);

/**
 * Search a quest, reveal it, follow its indoor objective to the entrance, switch artwork, open the
 * floor with the objective's marker, reload, and go back one choice at a time.
 *
 * `after("5-floor")` runs while the dialog is open and before the objective's marker is looked
 * for, so a caller can choose the objective's floor first.
 */
export async function questJourney(
  page: Page,
  values: JourneyValues,
  after: (stage: JourneyStage) => Promise<void> = async () => {},
): Promise<void> {
  const { region, quest, title, indoor, entrance } = values;
  await page.goto(`/${region}`);
  await expect(page.getByRole("combobox", { name: en.search.label })).toBeVisible();

  // Search for the quest. "/" is the `search` entry of the shortcut registry; typing makes the
  // first result active.
  await page.keyboard.press("/");
  await page.keyboard.type(values.search);
  // The quest titles join the results once the region's quests have loaded.
  await expect(page.getByRole("option", { name: title, exact: true })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect.poll(() => param(page, "quest")).toBe(quest);
  await expect(page.getByRole("heading", { level: 2, name: title })).toBeVisible();
  await expect(page.getByText(indoor, { exact: true })).toHaveCount(0);
  await after("1-quest");

  // Reveal, then select the indoor objective: the map goes to its entrance.
  await page.getByRole("button", { name: en.quests.reveal }).click();
  const objective = page.getByRole("button", { name: indoor, exact: true });
  await expect(objective).toBeVisible();
  await after("2-revealed");
  await objective.click();
  if (entrance === undefined) {
    await expect.poll(() => param(page, "sel")).not.toBeNull();
  } else {
    await expect.poll(() => param(page, "sel")).toBe(entrance.id);
    await expect.poll(() => Number(param(page, "x"))).toBeCloseTo(entrance.x, 0);
    await expect.poll(() => Number(param(page, "y"))).toBeCloseTo(entrance.y, 0);
  }
  const selected = param(page, "sel");
  expect(selected?.startsWith(`${region}/`)).toBe(true);
  expect(param(page, "floor")).toBeNull();
  await after("3-entrance");

  // Switch artwork.
  const layerValue = page.getByRole("group", { name: en.map.layerSwitch }).getByRole("status");
  const target = (await layerValue.textContent()) === en.map.layer.outdoor ? "regional" : "outdoor";
  // With two layers, the next one is the other one.
  await page.getByRole("button", { name: en.map.layerNext }).click();
  await expect(layerValue).toHaveText(en.map.layer[target]);
  await expect.poll(() => param(page, "layer")).toBe(target);
  expect(param(page, "sel")).toBe(selected);
  await after("4-layer");

  // Open the floor and find the indoor objective on it.
  await page.getByRole("button", { name: en.feature.open }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect.poll(() => param(page, "floor")).not.toBeNull();
  await after("5-floor");
  const floor = param(page, "floor");
  await expect(dialog.getByRole("img", { name: indoor })).toBeVisible();

  // Reload: the same quest, selection and floor.
  await page.reload();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("img", { name: indoor })).toBeVisible();
  expect(param(page, "quest")).toBe(quest);
  expect(param(page, "sel")).toBe(selected);
  expect(param(page, "floor")).toBe(floor);
  expect(param(page, "layer")).toBe(target);
  // From 64 rem the quest panel starts open on every page load; below it, it starts closed and
  // the tracker shows the quest instead.
  const panelOpen = await page.evaluate(() => matchMedia("(min-width: 64rem)").matches);
  const panelToggle = page.getByRole("button", { name: en.quests.heading, exact: true });
  await expect(panelToggle).toHaveAttribute("aria-expanded", String(panelOpen));
  await expect(
    panelOpen
      ? page.getByRole("heading", { level: 2, name: title })
      : page.getByRole("region", { name: en.quests.tracker }).getByText(title, { exact: true }),
  ).toBeVisible();
  await after("6-reload");

  // Back: one choice at a time. The layer switch added no entry.
  await page.goBack();
  await expect.poll(() => param(page, "floor")).toBeNull();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(param(page, "sel")).toBe(selected);
  expect(param(page, "quest")).toBe(quest);
  expect(param(page, "layer")).toBe(target);
  // With the dialog closed, open a closed panel, so that the last step finds the quest list.
  if (!panelOpen) await panelToggle.click();

  await page.goBack();
  await expect.poll(() => param(page, "sel")).toBeNull();
  expect(param(page, "quest")).toBe(quest);

  await page.goBack();
  await expect.poll(() => param(page, "quest")).toBeNull();
  await expect(page.getByRole("button", { name: title, exact: true })).toBeVisible();
  await after("7-back");
}
