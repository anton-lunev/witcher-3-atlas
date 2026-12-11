/// <reference types="@vitest/browser-playwright" />
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import "../../src/index.css";
import { card, hoverEdge, rect, registry, row, scroller } from "./card-fixture.tsx";
import { expectHeaderRow } from "./header-geometry.ts";

test("a container's contents are always shown, with no disclosure to open", async () => {
  await i18nReady;
  await page.viewport(1280, 800);
  const view = await render(card(500));
  await expect.element(page.getByRole("heading", { name: en.catalog.always })).toBeVisible();
  await expect
    .element(page.getByRole("heading", { name: en.catalog.rolls.replace("{{number}}", "1") }))
    .toBeVisible();
  await expect.element(page.getByRole("heading", { name: en.catalog.may })).toBeVisible();
  expect(page.getByText("Possible contents").query()).toBeNull();
  expect(
    document.querySelector("[data-details] button[aria-expanded]:not([aria-label])"),
  ).toBeNull();
  await view.unmount();
});

test("the card's title stays put and a group heading sticks under it while the rows scroll", async () => {
  await i18nReady;
  await page.viewport(1280, 800);
  const view = await render(card(500));
  const title = page.getByRole("heading", { name: "Barrel, Fixture Tree" }).element();
  const pool = page
    .getByRole("heading", { name: en.catalog.rolls.replace("{{number}}", "1") })
    .element();
  const body = scroller();
  expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
  const titleTop = rect(title).top;
  body.scrollTop = rect(pool).top - rect(body).top + body.scrollTop + 150;
  await expect.poll(() => body.scrollTop).toBeGreaterThan(0);
  // The title has not moved; the group's heading sits at the top of the scrolling body, under it.
  expect(rect(title).top).toBe(titleTop);
  expect(Math.abs(rect(pool).top - rect(body).top)).toBeLessThanOrEqual(1);
  expect(rect(pool).top).toBeGreaterThanOrEqual(rect(title).bottom - 1);
  // The first group's heading scrolled away with its rows.
  const always = page.getByRole("heading", { name: en.catalog.always }).element();
  expect(rect(always).bottom).toBeLessThanOrEqual(rect(body).top + 1);
  // Rows pass under the heading, so its fill is solid: inside the card's glass it takes no blur of
  // its own (docs/ui.md section 4.2).
  expect(getComputedStyle(pool).backgroundColor).toMatch(/^rgb\(/u);
  expect(getComputedStyle(pool).backdropFilter).toBe("none");
  await view.unmount();
});

test("the hover target is the whole row, and the hover card opens at once, to the left of the card", async () => {
  await i18nReady;
  await page.viewport(1280, 800);
  const view = await render(card(500));
  const trigger = row("Fixture Item 3");
  const line = trigger.element().closest("li")!;
  expect(rect(trigger.element()).left).toBe(rect(line).left);
  expect(rect(trigger.element()).right).toBe(rect(line).right);
  // The empty space at the row's far end opens it, with no delay: the card is there as soon as the
  // pointer is (the old delay was 350 ms).
  await hoverEdge("Fixture Item 3");
  const tip = page.getByRole("dialog", { name: "Fixture Item 3" });
  await expect.poll(() => tip.query(), { timeout: 150, interval: 10 }).not.toBeNull();
  const panel = rect(document.querySelector("section[aria-label]")!);
  const box = rect(tip.element());
  expect(box.right).toBeLessThanOrEqual(panel.left);
  // Aligned with the hovered row.
  expect(Math.abs(box.top - rect(line).top)).toBeLessThanOrEqual(2);
  // Leaving closes it at once.
  await userEvent.hover(page.getByRole("heading", { name: "Barrel, Fixture Tree" }));
  await expect.poll(() => tip.query(), { timeout: 300 }).toBeNull();
  await view.unmount();
});

test("the hover card flips to the right of the card only where the left has no room", async () => {
  await i18nReady;
  await page.viewport(1280, 800);
  const view = await render(card(40));
  await hoverEdge("Fixture Item 3");
  const tip = page.getByRole("dialog", { name: "Fixture Item 3" });
  await expect.element(tip).toBeVisible();
  const panel = rect(document.querySelector("section[aria-label]")!);
  const box = rect(tip.element());
  expect(box.left).toBeGreaterThanOrEqual(panel.right);
  expect(box.right).toBeLessThanOrEqual(window.innerWidth);
  await view.unmount();
});

test("a normal item's hover card has no scrollbar, also on a row low in the window", async () => {
  await i18nReady;
  await page.viewport(1280, 800);
  const view = await render(card(500));
  const body = scroller();
  body.scrollTop = body.scrollHeight;
  await hoverEdge("Fixture Item 12");
  const tip = page.getByRole("dialog", { name: "Fixture Item 12" });
  await expect.element(tip.getByText("Alchemy Ingredient")).toBeVisible();
  const details = tip.getByRole("region", { name: en.catalog.itemDetails }).element();
  // The whole card fits to the pixel (a one pixel overflow is what drew a scrollbar), and is not
  // forced to scroll.
  expect(details.scrollHeight).toBeLessThanOrEqual(details.clientHeight);
  expect(getComputedStyle(details).overflowY).not.toBe("scroll");
  const box = rect(tip.element());
  expect(box.top).toBeGreaterThanOrEqual(0);
  expect(box.bottom).toBeLessThanOrEqual(window.innerHeight);
  await view.unmount();
});

// A card of the desktop layout: half the window high until expanded (docs/ui.md section 6.8).
const section = () => document.querySelector<HTMLElement>("section[aria-label]")!;
const control = (name: string) => page.getByRole("button", { name, exact: true });
const compactCard = (registryValue = registry()) =>
  card(500, { floating: true, maxHeight: 740, registry: registryValue });
const inView = (element: Element, within: Element) => {
  const box = rect(element);
  const outer = rect(within);
  return box.top >= outer.top - 1 && box.bottom <= outer.bottom + 1 && box.bottom <= innerHeight;
};

const cardHeader = () =>
  page.getByRole("heading", { name: "Barrel, Fixture Tree" }).element().parentElement!;
const footer = () => section().lastElementChild!;

test("a place card opens compact, half the window high, with its title and its Copy link, Expand and X in view", async () => {
  await i18nReady;
  await page.viewport(1280, 800);
  const view = await render(compactCard());
  await expect.element(control(en.feature.expand)).toBeVisible();
  await expect.element(control(en.feature.expand)).not.toHaveAttribute("aria-expanded");
  expect(Math.abs(rect(section()).height - innerHeight / 2)).toBeLessThanOrEqual(1);
  // The body scrolls inside; the title with its X and the action row stay in the card.
  const body = scroller();
  expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
  const header = [en.share.place, en.feature.expand, en.feature.close];
  for (const name of header) {
    expect(inView(control(name).element(), section()), name).toBe(true);
  }
  // Copy link, Expand and the X sit at the header's right end, in that order from the left, and
  // the title does not run under them.
  const box = rect(cardHeader());
  const close = rect(control(en.feature.close).element());
  const heading = page.getByRole("heading", { name: "Barrel, Fixture Tree" }).element();
  expect(close.top).toBe(box.top);
  // The heading keeps as much room on its left as the controls take on its right.
  const room = getComputedStyle(heading);
  expect(room.paddingLeft).toBe(room.paddingRight);
  expect(Number.parseFloat(room.paddingRight)).toBe(3 * 44 + 4);
  expectHeaderRow(
    heading,
    header.map((name) => control(name).element()),
  );
  // None of them is in the footer.
  expect(footer().contains(control(en.feature.expand).element())).toBe(false);
  expect(footer().contains(control(en.share.place).element())).toBe(false);
  expect(rect(control(en.feature.expand).element()).bottom).toBeLessThanOrEqual(rect(body).top);
  await view.unmount();
});

test("Expand grows the card to its full height and Collapse brings it back, with X and the actions in view in both", async () => {
  await i18nReady;
  await page.viewport(1280, 800);
  const view = await render(compactCard());
  const compact = rect(section()).height;
  await control(en.feature.expand).click();
  await expect.element(control(en.feature.collapse)).toBeVisible();
  await expect.poll(() => rect(section()).height).toBeGreaterThan(compact + 100);
  // The full height is the host's cap.
  expect(rect(section()).height).toBeLessThanOrEqual(740);
  expect(inView(control(en.feature.close).element(), section())).toBe(true);
  expect(inView(control(en.feature.collapse).element(), section())).toBe(true);
  await control(en.feature.collapse).click();
  await expect.poll(() => rect(section()).height).toBe(compact);
  expect(inView(control(en.feature.close).element(), section())).toBe(true);
  expect(inView(control(en.feature.expand).element(), section())).toBe(true);
  await view.unmount();
});

test("the compact card's title and a group heading stay in view while its rows scroll, with nothing behind the title", async () => {
  await i18nReady;
  await page.viewport(1280, 800);
  const view = await render(compactCard());
  await expect.element(control(en.feature.expand)).toBeVisible();
  const title = page.getByRole("heading", { name: "Barrel, Fixture Tree" }).element();
  const pool = page
    .getByRole("heading", { name: en.catalog.rolls.replace("{{number}}", "1") })
    .element();
  const body = scroller();
  const header = cardHeader();
  const titleTop = rect(title).top;
  // The scrolling body starts at the header's lower edge, not under it, so the header needs no fill of
  // its own over the card's glass.
  expect(rect(body).top).toBeGreaterThanOrEqual(rect(header).bottom - 1);
  // A few pixels in, the first heading is cut at that edge; the pixel just above it is the header's.
  body.scrollTop = 6;
  await expect.poll(() => body.scrollTop).toBe(6);
  const above = document.elementFromPoint(
    rect(body).left + rect(body).width / 2,
    rect(body).top - 2,
  )!;
  expect(header.contains(above)).toBe(true);
  // Scrolled to the second group, its heading sits flush under the title.
  body.scrollTop = rect(pool).top - rect(body).top + body.scrollTop + 100;
  await expect.poll(() => body.scrollTop).toBeGreaterThan(6);
  expect(rect(title).top).toBe(titleTop);
  expect(Math.abs(rect(pool).top - rect(body).top)).toBeLessThanOrEqual(1);
  expect(rect(pool).top).toBeGreaterThanOrEqual(rect(header).bottom - 1);
  // The first row in view starts at or below the header's edge: nothing is drawn across the header.
  const rows = [...body.querySelectorAll("li")].filter((row) => rect(row).bottom > rect(body).top);
  const [first] = rows.sort((one, two) => rect(one).top - rect(two).top);
  expect(first).toBeDefined();
  const at = document.elementFromPoint(rect(body).left + 40, rect(body).top + 1)!;
  expect(header.contains(at)).toBe(false);
  expect(inView(control(en.feature.expand).element(), section())).toBe(true);
  await view.unmount();
});

test("the action row is a footer inside the frame with even padding, and the last row scrolls into view above it", async () => {
  await i18nReady;
  await page.viewport(1280, 800);
  const view = await render(compactCard());
  await expect.element(control(en.feature.goInside)).toBeVisible();
  const body = scroller();
  const bar = footer();
  expect(rect(bar).bottom).toBeLessThanOrEqual(rect(section()).bottom);
  expect(rect(bar).top).toBeGreaterThanOrEqual(rect(body).bottom);
  // The buttons have the same room above and below, inside the frame.
  const button = rect(control(en.feature.goInside).element());
  expect(
    Math.abs(button.top - rect(bar).top - (rect(bar).bottom - button.bottom)),
  ).toBeLessThanOrEqual(1);
  expect(rect(bar).bottom - button.bottom).toBeGreaterThanOrEqual(8);
  // The last row scrolls to just above the footer, none of it under the footer.
  body.scrollTop = body.scrollHeight;
  await expect
    .poll(() => body.scrollTop + body.clientHeight)
    .toBeGreaterThanOrEqual(body.scrollHeight - 1);
  const items = [...body.querySelectorAll("li")];
  const last = items.at(-1)!;
  expect(rect(last).bottom).toBeLessThanOrEqual(rect(bar).top + 1);
  expect(rect(last).top).toBeGreaterThanOrEqual(rect(body).top);
  // The footer's own pixels are its own: a point in it lands on it, not on a row.
  const under = document.elementFromPoint(rect(bar).left + 4, rect(bar).top + 4)!;
  expect(bar.contains(under)).toBe(true);
  await view.unmount();
});

test("the choice holds from one card to the next until the page is left", async () => {
  await i18nReady;
  await page.viewport(1280, 800);
  const shared = registry();
  const first = await render(compactCard(shared));
  await control(en.feature.expand).click();
  await expect.element(control(en.feature.collapse)).toBeVisible();
  await first.unmount();
  const second = await render(compactCard(shared));
  await expect.element(control(en.feature.collapse)).toBeVisible();
  expect(rect(section()).height).toBeGreaterThan(innerHeight / 2 + 100);
  await second.unmount();
  // A new visit, a new registry, starts compact again.
  const third = await render(compactCard());
  await expect.element(control(en.feature.expand)).toBeVisible();
  await third.unmount();
});

test("a card that fits in half the window, or sits in a panel, offers no Expand", async () => {
  await i18nReady;
  await page.viewport(1280, 800);
  const short = await render(card(500, { floating: true, maxHeight: 740, short: true }));
  await expect.element(page.getByRole("button", { name: en.feature.close })).toBeVisible();
  expect(page.getByRole("button", { name: en.feature.expand }).query()).toBeNull();
  await short.unmount();
  // A card in a panel (not floating) is not capped and has no control, however tall.
  const panel = await render(card(500, { maxHeight: 740 }));
  await expect.element(page.getByRole("button", { name: en.feature.close })).toBeVisible();
  expect(page.getByRole("button", { name: en.feature.expand }).query()).toBeNull();
  expect(rect(section()).height).toBeGreaterThan(innerHeight / 2 + 100);
  await panel.unmount();
});
