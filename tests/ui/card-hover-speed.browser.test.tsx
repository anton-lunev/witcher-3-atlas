/// <reference types="@vitest/browser-playwright" />
import { beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { i18nReady } from "../../src/i18n/i18n.ts";
import "../../src/index.css";
import { card, hoverEdge, rect, row } from "./card-fixture.tsx";

// Its 150 and 300 ms windows check the card has no open or close delay, so it runs in the timing
// project, alone.
beforeEach(async () => {
  await i18nReady;
  await page.viewport(1280, 800);
});

const section = () => document.querySelector<HTMLElement>("section[aria-label]")!;
const title = () => page.getByRole("heading", { name: "Barrel, Fixture Tree" });

test("the hover target is the whole row, and the hover card opens at once, to the left of the card", async () => {
  await render(card(500));
  const trigger = row("Fixture Item 3");
  const line = trigger.element().closest("li")!;
  expect(rect(trigger.element()).left).toBe(rect(line).left);
  expect(rect(trigger.element()).right).toBe(rect(line).right);
  // The empty space at the row's far end opens it, with no delay: the card is there as soon as the
  // pointer is (the old delay was 350 ms).
  await hoverEdge("Fixture Item 3");
  const tip = page.getByRole("dialog", { name: "Fixture Item 3" });
  await expect.poll(() => tip.query(), { timeout: 150, interval: 10 }).not.toBeNull();
  const panel = rect(section());
  const box = rect(tip.element());
  expect(box.right).toBeLessThanOrEqual(panel.left);
  // Aligned with the hovered row.
  expect(Math.abs(box.top - rect(line).top)).toBeLessThanOrEqual(2);
  // Leaving closes it at once.
  await userEvent.hover(title());
  await expect.poll(() => tip.query(), { timeout: 300 }).toBeNull();
});
