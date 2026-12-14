import { expect, test } from "@playwright/test";
import { en } from "./catalog.ts";

const PIN = "fixture-land/RoadSign/fixture_crossing";

// The built app's real clipboard (docs/ui.md 6.27): the copied link reopens the card on its own.
test("a place card's copied link reopens the place", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(`/fixture-land?x=100&y=50&res=0.5&sel=${encodeURIComponent(PIN)}`);
  const card = page.getByRole("region", { name: en.feature.card });
  // Until the strings load the card shows its fallback title.
  await expect(card.getByRole("heading")).not.toHaveText(en.feature.card);
  const title = await card.getByRole("heading").textContent();
  await page.getByRole("button", { name: en.share.place, exact: true }).click();
  await expect(page.getByRole("status").getByText(en.share.copied)).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const url = new URL(link);
  expect(url.origin).toBe(new URL(page.url()).origin);
  expect(url.searchParams.get("sel")).toBe(PIN);
  expect(url.searchParams.get("x")).toBeNull();

  await page.goto(link);
  await expect(card.getByRole("heading")).toHaveText(title ?? "");
  await expect(page).toHaveURL(/[?&]x=/u);
});
