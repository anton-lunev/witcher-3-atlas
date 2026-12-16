import type { Page } from "@playwright/test";
import { en } from "./catalog.ts";

/** The value of a search parameter of the page's current URL. */
export const param = (page: Page, name: string): string | null =>
  new URL(page.url()).searchParams.get(name);

/** Opens Progress settings from the left panel's Filters tab and returns its dialog. */
export const settings = async (page: Page) => {
  const filters = page.getByRole("tab", { name: en.filters.heading, exact: true });
  // Pressing the open tab again closes the panel.
  if ((await filters.getAttribute("aria-selected")) !== "true") await filters.click();
  await page.getByRole("button", { name: en.progress.settings, exact: true }).click();
  return page.getByRole("dialog", { name: en.progress.title });
};
