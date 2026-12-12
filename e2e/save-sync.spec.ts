import { expect, test, type Page } from "@playwright/test";

const PIN = "fixture-land/RoadSign/fixture_crossing";
// An entrance the save gives evidence for but does not hold: its manual mark hides behind the save.
const DOOR = "fixture-land/Entrance/fixture_cave_mouth";
const SAVE = ".fixture-game/saves/fixture-68.sav";
const at = (sel: string) => `/fixture-land?x=100&y=50&res=0.5&sel=${encodeURIComponent(sel)}`;
const card = (page: Page) => page.getByRole("region", { name: "Selected place" });
const meter = (page: Page) => page.getByRole("meter", { name: "Region completion" });
const found = async (page: Page) => Number(await meter(page).getAttribute("aria-valuenow"));
const chip = (page: Page) => page.getByRole("combobox", { name: "Choose save (compact)" });

// The Filters tab of an open left panel holds Progress settings and the status chip.
test.beforeEach(({ context }) =>
  context.addInitScript(() => {
    localStorage.setItem("atlas.leftTab", '"filters"');
    localStorage.setItem("atlas.legendOpen", "true");
  }),
);

test("an imported save shows its progress, sends nothing, survives a reload and gives way to manual marks", async ({
  page,
}) => {
  await page.goto(at(PIN));
  await expect(meter(page)).toBeVisible();
  const before = await found(page);
  await page.getByRole("button", { name: "Progress settings", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Atlas progress" });
  await expect(dialog.getByRole("button", { name: "Import a save" })).toBeVisible();
  // The decoder worker and the files the join reads load with the dialog, before a file is chosen.
  await page.waitForLoadState("networkidle");
  const sent: Array<string> = [];
  page.on("request", (request) => {
    if (!/^(data|blob):/u.test(request.url())) sent.push(request.url());
  });
  await dialog.locator('input[type="file"][accept=".sav"]').setInputFiles(SAVE);
  await expect(dialog.getByText(/^Synced now/u)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card(page).getByText("From your save: Found")).toBeVisible();
  await expect.poll(() => found(page)).toBeGreaterThan(before);
  await expect(chip(page)).toContainText("Imported save");
  expect(sent).toEqual([]);

  // Stored in IndexedDB: the same progress shows with no file chosen.
  await page.reload();
  await expect(card(page).getByText("From your save: Found")).toBeVisible();

  // A mark by hand on the door hides behind the save, and shows in Manual marks only.
  await page.goto(at(DOOR));
  await expect(card(page).getByText("From your save: Not found yet")).toBeVisible();
  const myMark = card(page).getByRole("checkbox", { name: /^My mark: / });
  await myMark.click();
  await expect(myMark).toBeChecked();
  await expect(card(page).getByText("From your save: Not found yet")).toBeVisible();
  await chip(page).click();
  await page.getByRole("option", { name: "Manual marks only" }).click();
  await expect(
    card(page).getByRole("checkbox", { name: /^Mark selected place as found: / }),
  ).toBeChecked();
  await expect(card(page).getByText(/^From your save/u)).toHaveCount(0);
});
