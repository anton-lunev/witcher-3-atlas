import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const PIN = "fixture-land/RoadSign/fixture_crossing";
const QUEST = "A0000000-00000000-00000000-00000001";
const KEY = "atlas.progress";
const MARK = { manual: { source: "manual", state: "found" } };
const pin = (page: Page) =>
  page.getByRole("checkbox", { name: "Mark selected place as found: Fixture Crossing" });
const quest = (page: Page) =>
  page.getByRole("checkbox", { name: "Mark quest as done: The Fixture Errand" });
const URL = `/fixture-land?x=100&y=50&res=0.5&sel=${encodeURIComponent(PIN)}`;
const stored = (page: Page) => page.evaluate((key) => localStorage.getItem(key), KEY);
const settings = async (page: Page) => {
  // The settings live in the left panel's Filters tab, which these tests leave for the journal.
  await page.getByRole("tab", { name: "Filters", exact: true }).click();
  await page.getByRole("button", { name: "Progress settings", exact: true }).click();
  return page.getByRole("dialog", { name: "Atlas progress" });
};

// The quest checkboxes live in the journal, the left panel's second tab (docs/ui.md 9.2).
test.beforeEach(({ context }) =>
  context.addInitScript(() => {
    localStorage.setItem("atlas.leftTab", '"quests"');
    localStorage.setItem("atlas.legendOpen", "true");
  }),
);

test("ordinary edits preserve unreadable entries until a confirmed reset", async ({ page }) => {
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [
    KEY,
    JSON.stringify({
      version: 1,
      entries: { [`feature:${PIN}`]: MARK, "feature:unreadable": { manual: { state: "future" } } },
    }),
  ] as const);
  await page.goto(URL);
  await expect(pin(page)).toBeChecked();
  await quest(page).click();
  await expect(quest(page)).toBeChecked();
  await expect
    .poll(() => stored(page))
    .toBe(
      JSON.stringify({
        version: 1,
        entries: {
          [`feature:${PIN}`]: MARK,
          [`quest:${QUEST}`]: MARK,
          "feature:unreadable": { manual: { state: "future" } },
        },
      }),
    );
  const dialog = await settings(page);
  await dialog.getByRole("button", { name: "Reset progress" }).click();
  await dialog.getByRole("button", { name: "Clear all progress" }).click();
  await expect(dialog.getByText("Atlas progress cleared.")).toBeVisible();
  await expect(dialog.getByText(/Some progress entries could not be read/)).not.toBeVisible();
  expect(await stored(page)).toBe('{"version":1,"entries":{}}');
});

test("damaged progress can be exported and reset after confirmation", async ({ page }) => {
  const damaged = '{"version":1,"entries":';
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [
    KEY,
    damaged,
  ] as const);
  await page.goto(URL);
  await expect(pin(page)).toBeDisabled();
  const dialog = await settings(page);
  const reset = dialog.getByRole("button", { name: "Reset progress" });
  const exp = dialog.getByRole("button", { name: "Export progress" });
  const notice = dialog.getByText(
    "Stored progress could not be read. Export a copy or use Reset progress to start over.",
  );
  await expect(notice).toBeVisible();
  await expect(exp).toBeEnabled();
  await expect(reset).toBeEnabled();

  const downloading = page.waitForEvent("download");
  await exp.click();
  expect(await readFile(await (await downloading).path(), "utf8")).toBe(damaged);
  expect(await stored(page)).toBe(damaged);
  await reset.click();
  await expect(dialog.getByText("Clear all progress stored in this browser?")).toBeVisible();
  expect(await stored(page)).toBe(damaged);
  await dialog.getByRole("button", { name: "Keep progress" }).click();
  expect(await stored(page)).toBe(damaged);

  await reset.click();
  await dialog.getByRole("button", { name: "Clear all progress" }).click();
  await expect(dialog.getByText("Atlas progress cleared.")).toBeVisible();
  await expect(notice).not.toBeVisible();
  expect(await stored(page)).toBe('{"version":1,"entries":{}}');
  await expect(dialog.getByRole("button", { name: "Choose progress file" })).toBeEnabled();
  await dialog.getByRole("button", { name: "Close progress settings" }).click();
  const labelColour = () =>
    pin(page).evaluate((control) => getComputedStyle(control.closest("label") ?? control).color);
  await page.mouse.move(0, 0);
  const uncheckedColour = await labelColour();
  await pin(page).click();
  await expect(pin(page)).toBeChecked();
  await page.mouse.move(0, 0);
  await expect.poll(labelColour).not.toBe(uncheckedColour);
});

test("newer progress is visible and read-only", async ({ page }) => {
  const newer = JSON.stringify({
    version: 2,
    entries: { [`feature:${PIN}`]: MARK },
    extra: "keep",
  });
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [
    KEY,
    newer,
  ] as const);
  await page.goto(URL);
  await expect(pin(page)).toBeChecked();
  await expect(pin(page)).toBeDisabled();
  await expect(
    page.getByText("Progress is from a newer atlas version and is read-only."),
  ).toBeVisible();
  await page.keyboard.press("m");
  const dialog = await settings(page);
  await expect(dialog.getByRole("button", { name: "Export progress" })).toBeEnabled();
  await expect(dialog.getByRole("button", { name: "Reset progress" })).toBeDisabled();
  expect(await stored(page)).toBe(newer);
});

async function holdLock(page: Page) {
  await page.evaluate(
    (key) =>
      new Promise<void>((acquired) => {
        void navigator.locks.request(
          key,
          () =>
            new Promise<void>((release) => {
              window.addEventListener("release-progress-test-lock", () => release(), {
                once: true,
              });
              acquired();
            }),
        );
      }),
    KEY,
  );
}

const onlyOurTabQueued = (page: Page) =>
  page.evaluate(async (key) => {
    const { held, pending } = await navigator.locks.query();
    const own = held?.find((lock) => lock.name === key)?.clientId;
    return (
      own !== undefined && pending?.every((lock) => lock.name !== key || lock.clientId === own)
    );
  }, KEY);

test("a mark survives closing its tab before the progress lock is granted", async ({
  context,
  page,
}) => {
  const other = await context.newPage();
  await Promise.all([page.goto(URL), other.goto(URL)]);
  await expect(quest(other)).toBeEnabled();
  await holdLock(page);
  await quest(other).click();
  await other.close();
  // close() returns before Chromium drops the closed tab's lock request: on a busy machine that
  // takes seconds, and a release before then grants the lock to the closed tab until it goes.
  await expect.poll(() => onlyOurTabQueued(page), { timeout: 0 }).toBe(true);
  expect(await stored(page)).toBeNull();
  await page.evaluate(() => window.dispatchEvent(new Event("release-progress-test-lock")));
  await expect(quest(page)).toBeChecked();
  await page.reload();
  await expect(quest(page)).toBeChecked();
});

test("overlapping marks in two tabs are both stored and reflected in their controls", async ({
  context,
  page,
}) => {
  const other = await context.newPage();
  await Promise.all([page.goto(URL), other.goto(URL)]);
  await Promise.all([expect(pin(page)).toBeEnabled(), expect(quest(other)).toBeEnabled()]);
  await holdLock(page);
  await Promise.all([pin(page).click(), quest(other).click()]);
  expect(await stored(page)).toBeNull();
  await page.evaluate(() => window.dispatchEvent(new Event("release-progress-test-lock")));
  await expect(quest(page)).toBeChecked();
  await expect(pin(other)).toBeChecked();
  expect(JSON.parse((await stored(other)) ?? "{}").entries).toMatchObject({
    [`feature:${PIN}`]: MARK,
    [`quest:${QUEST}`]: MARK,
  });
});
