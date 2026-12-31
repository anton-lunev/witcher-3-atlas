import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { restoreUrl } from "../open-app.ts";
import { DOOR, openRegion, prepare } from "./fixture.ts";

beforeEach(prepare);
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(414, 896);
});

test("a bridge loaded after the first render finds the components already on the page", async () => {
  await openRegion(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}`);
  await expect.element(page.getByRole("button", { name: en.feature.goInside })).toBeVisible();
  // As src/main.tsx does: the module is evaluated only once the page is rendered.
  const { agent } = await import("../../src/agent.ts");
  const labels = agent.snapshot().map((entry) => entry.label);
  for (const label of [
    en.search.label,
    en.layout.choose,
    en.shortcuts.open,
    en.feature.goInside,
    en.feature.close,
  ]) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label);
  }

  const result = await agent.act({ steps: [{ ref: en.shortcuts.open, action: "press" }] });
  expect(result.ok, result.error?.message).toBe(true);
  await expect.element(page.getByRole("dialog", { name: en.shortcuts.heading })).toBeVisible();
});
