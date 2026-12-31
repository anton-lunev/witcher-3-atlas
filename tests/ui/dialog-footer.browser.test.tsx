import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { openRegion, prepare } from "../agent/fixture.ts";
import { restoreUrl } from "../open-app.ts";

// One footer for every dialog: Close last, other actions before it (docs/ui.md 6.10).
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
  expect(dialog.contains(footer)).toBe(true);
  return { footer, buttons };
};

test("the shortcut list's footer holds only Close", async () => {
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await page.getByRole("button", { name: en.shortcuts.open }).click();
  const dialog = page.getByRole("dialog", { name: en.shortcuts.heading });
  const close = dialog.getByRole("button", { name: en.shortcuts.closeLabel });
  await expect.element(close).toBeInTheDocument();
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
  await expect.element(close).toBeInTheDocument();
  const { buttons } = expectFooter(dialog.element() as HTMLElement, close.element() as HTMLElement);
  const reset = dialog.getByRole("button", { name: en.progress.reset }).element();
  expect(buttons[0]).toBe(reset);
  // The reset question puts Keep first; Close still ends the row.
  await dialog.getByRole("button", { name: en.progress.reset }).click();
  const keep = dialog.getByRole("button", { name: en.progress.keep }).element();
  expect(
    keep.compareDocumentPosition(close.element()) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(footerOf(close.element()).lastElementChild).toBe(close.element());
});
