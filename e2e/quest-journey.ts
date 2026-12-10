import { type Page, expect } from "@playwright/test";
import { en } from "./catalog.ts";

/** The journey's stages, in order; `after` is called once at the end of each. */
export type JourneyStage =
  | "1-quest"
  | "2-revealed"
  | "3-entrance"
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
  /** An objective the journal hides until the reader reveals the later stages; by default `indoor`. */
  readonly hidden?: string;
  /** The fixture's entrance the indoor objective sends the map to, and where it is. */
  readonly entrance?: { readonly id: string; readonly x: number; readonly y: number };
}

/** The value of a search parameter of the page's current URL. */
export const param = (page: Page, name: string): string | null =>
  new URL(page.url()).searchParams.get(name);

/** Whether the URL's camera draws the world point (x, y) on the map where no panel lies over it. */
const inOpenMap = (page: Page, x: number, y: number): Promise<boolean> =>
  page.evaluate(
    ({ x, y, label }) => {
      const search = new URLSearchParams(location.search);
      const [cx, cy, res] = ["x", "y", "res"].map((key) => Number(search.get(key)));
      const map = document.querySelector(`[role="application"][aria-label="${label}"]`);
      if (map === null || cx === undefined || cy === undefined || !(Number(res) > 0)) return false;
      const box = map.getBoundingClientRect();
      const hit = document.elementFromPoint(
        box.left + box.width / 2 + (x - cx) / Number(res),
        box.top + box.height / 2 - (y - cy) / Number(res),
      );
      return hit !== null && map.contains(hit);
    },
    { x, y, label: en.map.label },
  );

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The map's level picker button of a floor's number, whichever place the floor has. */
export const levelButton = (page: Page, number: number) =>
  page.getByRole("group", { name: en.interior.levels }).getByRole("button", {
    name: new RegExp(
      `^(${[
        en.interior.levelBelow,
        en.interior.levelGround,
        en.interior.levelAbove,
        en.interior.levelEntrance,
        en.interior.levelOverEntrance,
        en.interior.level,
      ]
        .map((words) => escaped(words.replace("{{number}}", String(number))))
        .join("|")})$`,
    ),
  });

/**
 * Search a quest, reveal it, follow its indoor objective to the entrance, go inside, reload, and go
 * back one choice at a time.
 *
 * `after("5-floor")` runs once the map has gone inside, so a caller can choose the objective's
 * floor with the level picker.
 */
export async function questJourney(
  page: Page,
  values: JourneyValues,
  after: (stage: JourneyStage) => Promise<void> = async () => {},
): Promise<void> {
  const { region, quest, title, indoor, entrance } = values;
  await page.goto(`/${region}`);
  await expect(page.getByRole("application", { name: en.map.label })).toBeVisible();

  // Search for the quest. "/" is the `search` entry of the shortcut registry, which on a phone
  // opens the search row first; typing makes the first result active.
  await page.keyboard.press("/");
  await expect(page.getByRole("combobox", { name: en.search.label })).toBeFocused();
  await page.keyboard.type(values.search);
  // The results come once the search file has loaded; an option's name is the title, then its detail.
  const escaped = title.replaceAll(/[$()*+.?[\\\]^{|}]/gu, "\\$&");
  await expect(page.getByRole("option", { name: new RegExp(`^${escaped}, `, "u") })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect.poll(() => param(page, "quest")).toBe(quest);
  await expect(page.getByRole("heading", { level: 2, name: title })).toBeVisible();
  await expect(page.getByText(values.hidden ?? indoor, { exact: true })).toHaveCount(0);
  await after("1-quest");

  // Reveal, then select the indoor objective: the map goes to its entrance.
  await page.getByRole("button", { name: en.quests.reveal }).click();
  const objective = page.getByRole("button", { name: indoor, exact: true });
  await expect(objective).toBeVisible();
  await expect(
    page.getByRole("button", { name: values.hidden ?? indoor, exact: true }),
  ).toBeVisible();
  await after("2-revealed");
  await objective.click();
  if (entrance === undefined) {
    await expect.poll(() => param(page, "sel")).not.toBeNull();
  } else {
    await expect.poll(() => param(page, "sel")).toBe(entrance.id);
    // The entrance comes to the part of the map no panel covers (docs/ui.md section 9.5).
    await expect.poll(() => inOpenMap(page, entrance.x, entrance.y)).toBe(true);
  }
  const selected = param(page, "sel");
  expect(selected?.startsWith(`${region}/`)).toBe(true);
  expect(param(page, "floor")).toBeNull();
  await after("3-entrance");

  // Go inside: the map draws the floor; a plan of more than one level shows its picker.
  // Within the card: the objective "Go inside the hog hut." is a button too.
  await page
    .getByRole("region", { name: en.feature.card })
    .getByRole("button", { name: en.feature.goInside, exact: true })
    .click();
  await expect.poll(() => param(page, "floor")).not.toBeNull();
  // No floor dialog opens; on a phone the panels' bottom sheet is a dialog of its own.
  await expect(
    page
      .getByRole("dialog")
      .filter({ hasNot: page.getByRole("button", { name: en.layout.handle }) }),
  ).toHaveCount(0);
  await after("5-floor");
  const floor = param(page, "floor");
  const levels = page.getByRole("group", { name: en.interior.levels });
  const pressed = levels.locator('[aria-pressed="true"]');
  const level = (await levels.count()) > 0 ? await pressed.getAttribute("aria-label") : null;

  // Reload: the same quest, selection, floor and level.
  await page.reload();
  if (level === null) await expect(levels).toHaveCount(0);
  else await expect(pressed).toHaveAttribute("aria-label", level);
  expect(param(page, "quest")).toBe(quest);
  expect(param(page, "sel")).toBe(selected);
  expect(param(page, "floor")).toBe(floor);
  // Choosing the quest from search opened the journal, and the desktop journal remembers that;
  // below 64 rem the journal is a tab of the panels, behind the card after a reload.
  const journalTab = page.getByRole("tab", { name: en.layout.quests });
  const panelToggle = page.getByRole("button", { name: en.quests.heading, exact: true });
  // `count()` does not wait, and the panels render after the reload's load event.
  await expect(journalTab.or(panelToggle).first()).toBeVisible();
  if ((await journalTab.count()) > 0) await journalTab.click();
  else await expect(panelToggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("heading", { level: 2, name: title })).toBeVisible();
  await after("6-reload");

  // Back: one choice at a time. Going inside replaced the entrance's entry, so the first step
  // leaves the entrance and its floor together.
  await page.goBack();
  await expect.poll(() => param(page, "sel")).toBeNull();
  expect(param(page, "floor")).toBeNull();
  expect(param(page, "quest")).toBe(quest);

  await page.goBack();
  await expect.poll(() => param(page, "quest")).toBeNull();
  await expect(page.getByRole("button", { name: title, exact: true })).toBeVisible();
  await after("7-back");
}
