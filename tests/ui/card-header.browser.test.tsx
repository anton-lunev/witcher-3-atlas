/// <reference types="@vitest/browser-playwright" />
// The card's header holds Copy link and Expand beside the × (docs/ui.md section 6.8, Header
// controls), measured to 0.5 px at the desktop and phone sizes.
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import "../../src/index.css";
import { card, rect } from "./card-fixture.tsx";
import { expectHeaderRow } from "./header-geometry.ts";

const SHORT = "Barrel, Fixture Tree";
// Long enough to wrap in the narrowest header: the words are the game's own place names.
const LONG =
  "Endrega warriors and Endrega workers, Hindhold, in the Fixture Hills beyond the river";
const control = (name: string) => page.getByRole("button", { name, exact: true });
const section = () => document.querySelector<HTMLElement>("section[aria-label]")!;
const heading = (title: string) => page.getByRole("heading", { name: title }).element();

for (const [width, height, left, wide, label] of [
  [1440, 900, 500, 620, "desktop"],
  [390, 844, 10, 370, "phone"],
] as const) {
  for (const title of [SHORT, LONG]) {
    test(`the header's controls and the title line up at ${width} px, ${title === SHORT ? "a short" : "a wrapping"} title`, async () => {
      await i18nReady;
      await page.viewport(width, height);
      // The floating card is the desktop's; the phone's lives in the tab and has no Expand.
      const view = await render(
        card(left, { floating: label === "desktop", maxHeight: 740, width: wide, title }),
      );
      await expect.element(control(en.feature.close)).toBeVisible();
      const names =
        label === "desktop"
          ? [en.share.place, en.feature.expand, en.feature.close]
          : [en.share.place, en.feature.close];
      if (label === "phone") expect(control(en.feature.expand).query()).toBeNull();
      expectHeaderRow(
        heading(title),
        names.map((name) => control(name).element()),
      );
      if (title === LONG) {
        const lines = rect(heading(title)).height;
        expect(lines, "the long title wraps").toBeGreaterThan(40);
      }
      await view.unmount();
    });
  }
}

test("Copy link and Expand look like the ×: size, icon, colour and tooltip", async () => {
  await i18nReady;
  await page.viewport(1440, 900);
  const view = await render(card(500, { floating: true, maxHeight: 740 }));
  await expect.element(control(en.feature.expand)).toBeVisible();
  const close = control(en.feature.close).element();
  for (const name of [en.share.place, en.feature.expand]) {
    const own = control(name).element();
    expect(getComputedStyle(own).color, name).toBe(getComputedStyle(close).color);
    expect(getComputedStyle(own).backgroundColor, name).toBe(
      getComputedStyle(close).backgroundColor,
    );
    expect(own.getAttribute("title"), name).toBe(name);
    const icon = own.querySelector("svg")!;
    const mark = close.querySelector("svg")!;
    expect([rect(icon).width, rect(icon).height], name).toEqual([
      rect(mark).width,
      rect(mark).height,
    ]);
    expect(icon.getAttribute("aria-hidden")).toBe("true");
    expect(getComputedStyle(icon).strokeWidth).toBe(getComputedStyle(mark).strokeWidth);
  }
  // Collapse is the same control with its icon and name changed.
  await control(en.feature.expand).click();
  await expect.element(control(en.feature.collapse)).toBeVisible();
  expect(control(en.feature.expand).query()).toBeNull();
  expectHeaderRow(
    heading(SHORT),
    [en.share.place, en.feature.collapse, en.feature.close].map((name) => control(name).element()),
  );
  await view.unmount();
});

test("a card with no other action has no footer and no spacing where it stood", async () => {
  await i18nReady;
  await page.viewport(1440, 900);
  const view = await render(
    card(500, { floating: true, maxHeight: 740, short: true, footer: false }),
  );
  await expect.element(control(en.share.place)).toBeVisible();
  expect(document.querySelector("[data-card-actions]")).toBeNull();
  const body = section().querySelector<HTMLElement>(".overflow-y-auto")!;
  expect(section().lastElementChild).toBe(body);
  expect(Math.abs(rect(section()).bottom - rect(body).bottom)).toBeLessThanOrEqual(2);
  await view.unmount();
});
