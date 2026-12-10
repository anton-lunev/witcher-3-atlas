import { expect, test, type Page } from "@playwright/test";

const PIN = "fixture-land/RoadSign/fixture_crossing";
const QUEST = "A0000000-00000000-00000000-00000001";
const KEY = "atlas.progress";
const MARK = { manual: { source: "manual", state: "found" } };
const pin = (page: Page) =>
  page.getByRole("checkbox", { name: "Mark selected place as found: Fixture Crossing" });
const quest = (page: Page) =>
  page.getByRole("checkbox", { name: "Mark quest as found: The Fixture Errand" });
const URL = `/fixture-land?x=100&y=50&res=0.5&sel=${encodeURIComponent(PIN)}`;
const stored = (page: Page) => page.evaluate((key) => localStorage.getItem(key), KEY);

test("editing progress preserves valid and unreadable stored entries", async ({ page }) => {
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
  expect(await stored(page)).toBe(newer);
});

test("overlapping marks in two tabs are both stored and reflected in their controls", async ({
  context,
  page,
}) => {
  const other = await context.newPage();
  await Promise.all([page.goto(URL), other.goto(URL)]);
  await Promise.all([expect(pin(page)).toBeEnabled(), expect(quest(other)).toBeEnabled()]);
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
