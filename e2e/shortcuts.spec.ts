import { expect, test } from "@playwright/test";
import { en } from "./catalog.ts";

test("the slash key focuses the search field once the page has loaded", async ({ page }) => {
  await page.goto("/fixture-land");
  const field = page.getByRole("combobox", { name: en.search.label });
  await expect(field).toBeVisible();
  await expect(field).toHaveAttribute("aria-keyshortcuts", /\//);
  await page.keyboard.press("/");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
});
