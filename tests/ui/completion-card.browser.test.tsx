/// <reference types="@vitest/browser-playwright" />
import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { prepare } from "../agent/fixture.ts";
import { openApp, openView, restoreUrl, viewButton } from "../open-app.ts";

beforeEach(prepare);
afterEach(restoreUrl);

test("the completion card opens on hover without taking focus, and View opens its options", async () => {
  await page.viewport(1440, 900);
  await openApp("/fixture-land");
  const trigger = page.getByRole("button", { name: en.completion.details, exact: true });
  await expect.element(viewButton()).toBeEnabled();
  viewButton().element().focus();
  await trigger.hover();
  const card = page.getByRole("dialog", { name: en.completion.details });
  await expect.element(card).toBeVisible();
  await expect.element(viewButton()).toHaveFocus();
  await userEvent.unhover(trigger);
  await expect.element(card).not.toBeInTheDocument();
  await openView();
  const dropdown = page.getByRole("dialog", { name: en.filters.viewOptions });
  for (const name of [en.filters.groupPins, en.progress.hideFound, en.filters.hideCounts])
    await expect.element(dropdown.getByRole("checkbox", { name })).toBeVisible();
});

test("Tab passes the completion card, Enter and Space open it, and View stays open for toggles", async () => {
  await page.viewport(1440, 900);
  await openApp("/fixture-land");
  const trigger = page.getByRole("button", { name: en.completion.details, exact: true });
  const card = page.getByRole("dialog", { name: en.completion.details });
  await expect.element(trigger).toBeVisible();
  page.getByRole("tab", { name: en.filters.heading }).element().focus();
  await userEvent.tab();
  await expect.element(trigger).toHaveFocus();
  await expect.element(card).not.toBeInTheDocument();
  await userEvent.tab();
  await expect.element(viewButton()).toHaveFocus();
  await userEvent.tab({ shift: true });
  await expect.element(trigger).toHaveFocus();
  for (const key of ["{Enter}", " "]) {
    await userEvent.keyboard(key);
    await expect.element(card).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect.element(card).not.toBeInTheDocument();
    await expect.element(trigger).toHaveFocus();
  }
  await userEvent.keyboard("{Enter}");
  await expect.element(card).toHaveFocus();
  await userEvent.tab();
  await expect.element(viewButton()).toHaveFocus();
  await expect.element(card).not.toBeInTheDocument();
  await openView();
  const hideFound = page.getByRole("checkbox", { name: en.progress.hideFound });
  await hideFound.click();
  await expect.element(hideFound).toBeChecked();
  await expect.element(viewButton()).toHaveAttribute("aria-expanded", "true");
  await userEvent.keyboard("{Escape}");
  await expect.element(viewButton()).toHaveAttribute("aria-expanded", "false");
  await expect.element(viewButton()).toHaveFocus();
  await expect.element(hideFound).not.toBeInTheDocument();
});
