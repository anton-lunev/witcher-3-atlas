import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { openRegion, prepare } from "../agent/fixture.ts";
import { restoreUrl } from "../open-app.ts";

// One footer for every dialog: Close last at the row's end, other actions at its start, and no
// frame around the framed buttons (docs/ui.md 6.10).
beforeEach(prepare);
afterEach(restoreUrl);

const footerOf = (close: Element) => {
  const footer = close.parentElement;
  if (footer === null) throw new Error("Close has no footer");
  return footer;
};

const expectFooter = (dialog: HTMLElement, close: HTMLElement) => {
  const footer = footerOf(close);
  const buttons = [...footer.querySelectorAll("button")];
  expect(buttons.at(-1)).toBe(close);
  const row = footer.getBoundingClientRect();
  expect(Math.abs(row.right - close.getBoundingClientRect().right)).toBeLessThanOrEqual(0.5);
  // The bar drew the game's input-area frame around the buttons' own frames.
  expect(getComputedStyle(footer, "::before").content).toBe("none");
  expect(getComputedStyle(footer).borderTopWidth).toBe("0px");
  expect(dialog.contains(footer)).toBe(true);
  return { footer, row, buttons };
};

test("the shortcut list's Close sits at the footer's end", async () => {
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await page.getByRole("button", { name: en.shortcuts.open }).click();
  const dialog = page.getByRole("dialog", { name: en.shortcuts.heading });
  const close = dialog.getByRole("button", { name: en.shortcuts.closeLabel });
  const { buttons } = expectFooter(dialog.element() as HTMLElement, close.element() as HTMLElement);
  expect(buttons).toHaveLength(1);
});

test("the progress dialog's actions start its footer and Close ends it", async () => {
  // A mark to reset, so Reset progress is enabled.
  const entry = { manual: { source: "manual", state: "found" } };
  localStorage.setItem(
    "atlas.progress",
    JSON.stringify({ version: 1, entries: { "gwent:fixture_hero": entry } }),
  );
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await page.getByRole("button", { name: en.progress.settings }).click();
  const dialog = page.getByRole("dialog", { name: en.progress.title });
  const close = dialog.getByRole("button", { name: en.progress.closeLabel });
  const { row } = expectFooter(dialog.element() as HTMLElement, close.element() as HTMLElement);
  const reset = dialog.getByRole("button", { name: en.progress.reset }).element();
  expect(getComputedStyle(close.element()).backgroundClip).toBe("border-box");
  expect(getComputedStyle(reset).backgroundClip).toBe("padding-box");
  expect(Math.abs(reset.getBoundingClientRect().left - row.left)).toBeLessThanOrEqual(0.5);
  // The reset question takes its own line above the buttons; Close still ends the row.
  await dialog.getByRole("button", { name: en.progress.reset }).click();
  const keep = dialog.getByRole("button", { name: en.progress.keep }).element();
  expect(Math.abs(keep.getBoundingClientRect().left - row.left)).toBeLessThanOrEqual(0.5);
  expect(footerOf(close.element()).lastElementChild).toBe(close.element());
});
