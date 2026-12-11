import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { agent } from "../../src/agent.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { FILES, openRegion } from "../agent/fixture.ts";
import { serve } from "../browser.ts";
import { field, restoreUrl, saveUrl } from "../open-app.ts";

vi.mock("../../src/search/index.ts", () => {
  throw new Error("Search chunk unavailable");
});

beforeEach(async () => {
  saveUrl();
  localStorage.clear();
  await page.viewport(1440, 900);
  serve(FILES);
});
afterEach(() => {
  vi.restoreAllMocks();
  restoreUrl();
});

test("a failed search chunk shows the search error after an agent's first query", async () => {
  await openRegion("/fixture-land");
  const result = await agent.act({
    steps: [{ ref: en.search.label, action: "setValue", args: ["fixture"] }],
  });
  expect(result.ok, result.error?.message).toBe(true);
  await expect.element(field()).toHaveValue("fixture");
  await expect.element(page.getByText(en.search.failed)).toBeVisible();
});
