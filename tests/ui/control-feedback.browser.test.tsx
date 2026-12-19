/// <reference types="@vitest/browser-playwright" />
import { afterEach, beforeEach, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { QuestDetailHeader } from "../../src/quests/QuestPanel.tsx";
import { SeoArticle } from "../../src/seo/SeoArticle.tsx";
import { prepare } from "../agent/fixture.ts";
import { serve } from "../browser.ts";
import { FULL_ENTRY_FILES } from "../monsters/browser-fixture.ts";
import { openApp, openView, restoreUrl } from "../open-app.ts";

beforeEach(async () => {
  await prepare();
  serve(FULL_ENTRY_FILES);
});
afterEach(async () => {
  restoreUrl();
  await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await cdp().send("Emulation.setEmulatedMedia", { features: [] });
});

test.each([false, true])("article links take a whole touch target (guide %s)", async (plain) => {
  await page.viewport(320, 844);
  await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true });
  const home = { href: "/", text: "Home" };
  const items = { href: "/items", text: "Items" };
  await render(
    <SeoArticle
      plain={plain}
      body={{
        kind: plain ? "region" : "index",
        heading: "Fixture",
        intro: [],
        facts: [],
        breadcrumbs: [home, items],
        sections: [{ heading: "Loot", links: [{ href: "/items/oil", text: "Oil" }] }],
      }}
    />,
  );
  const links = page.getByRole("link").elements();
  expect(links).toHaveLength(plain ? 1 : 2);
  for (const link of links) {
    const { width, height } = link.getBoundingClientRect();
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(43.5);
    expect(getComputedStyle(link).textDecorationLine).toBe("underline");
  }
});

test("the quest level clears the title's focus outline", async () => {
  await page.viewport(390, 844);
  await render(
    <QuestDetailHeader
      type="secondary"
      crest="crestAny"
      title="The Fixture Errand"
      level="Level 5"
    />,
  );
  await document.fonts.ready;
  const title = page.getByRole("heading").element();
  const gap =
    title.nextElementSibling!.getBoundingClientRect().top - title.getBoundingClientRect().bottom;
  expect(Math.abs(gap - 4)).toBeLessThanOrEqual(0.5);
});

test("the picture button keeps its focus outline inside the bottom scroll edge", async () => {
  await openApp("/fixture-land?entity=bestiary/fixture-wolf");
  const enlarge = page.getByRole("button", { name: /Enlarge picture/ });
  await expect.element(enlarge).toBeVisible();
  const button = enlarge.element();
  const scroller = button.closest<HTMLElement>(".w3-scroll")!;
  scroller.style.maxHeight = button.getBoundingClientRect().height + 4 + "px";
  await userEvent.keyboard("{Tab}");
  button.focus();
  scroller.scrollTop +=
    button.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom;
  expect(
    Math.abs(button.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom),
  ).toBeLessThanOrEqual(0.5);
  const style = getComputedStyle(button);
  expect([style.outlineWidth, style.outlineOffset]).toEqual(["2px", "-4px"]);
});

const touch = (target: Element, type: string) =>
  target.dispatchEvent(
    new PointerEvent(type, { bubbles: true, isPrimary: true, pointerType: "touch" }),
  );

test("tapping the words presses the checkbox and cancelling releases it", async () => {
  await openApp("/fixture-land");
  await openView();
  const label = page.getByText(en.filters.groupPinsLabel, { exact: true });
  await expect.element(label).toBeVisible();
  const checkbox = page.getByRole("checkbox", { name: en.filters.groupPins }).element();
  touch(label.element(), "pointerdown");
  expect(getComputedStyle(checkbox).filter).toBe("brightness(1.25)");
  touch(label.element(), "pointercancel");
  expect(checkbox.hasAttribute("data-touch-press")).toBe(false);
});

test("View's command rows brighten on touch and on mouse down after hover", async () => {
  await openApp("/fixture-land");
  await openView();
  const view = page.getByRole("dialog", { name: en.filters.viewOptions });
  const reset = view.getByRole("button", { name: en.filters.reset });
  await reset.hover();
  const item = reset.element();
  const style = getComputedStyle(item);
  const hover = style.filter;
  let down = "";
  item.addEventListener(
    "mousedown",
    () => {
      down = style.filter;
    },
    { once: true },
  );
  await reset.click();
  expect.soft(down).not.toBe(hover);
  expect.soft(down).toBe("brightness(1.25)");
  // A command leaves the popover open, as its check rows do.
  await expect.element(reset).toBeVisible();
  const items = view.getByRole("button").elements();
  expect(items).toHaveLength(3);
  for (const command of items) {
    touch(command, "pointerdown");
    expect(getComputedStyle(command).filter).toBe("brightness(1.25)");
    touch(command, "pointercancel");
  }
});

test.each(["overview", "picture"])(
  "%s hover changes paint and respects reduced motion",
  async (kind) => {
    const overview = kind === "overview";
    await openApp(overview ? "/fixture-land" : "/fixture-land?entity=bestiary/fixture-wolf");
    const target = page.getByRole("button", {
      name: overview ? en.overview.centre : /Enlarge picture/,
    });
    await expect.element(target).toBeVisible();
    const style = getComputedStyle(target.element());
    const paint = () => (overview ? style.borderTopColor : style.filter);
    const rest = paint();
    await target.hover();
    expect(parseFloat(style.transitionDuration)).toBeGreaterThan(0);
    await expect.poll(paint).not.toBe(rest);
    if (overview) expect(style.borderTopWidth).toBe("1px");
    else await expect.poll(paint).toBe("brightness(1.25)");
    await cdp().send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    expect(style.transitionDuration).toBe("0s");
  },
);
