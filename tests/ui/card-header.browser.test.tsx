/// <reference types="@vitest/browser-playwright" />
// The card's header holds Copy link and Expand beside the × (docs/ui.md section 6.8, Header
// controls), measured to 0.5 px at the desktop and phone sizes.
import { beforeEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import "../../src/index.css";
import { FeatureCard } from "../../src/ui/FeatureCard.tsx";
import { card, rect, scroller } from "./card-fixture.tsx";
import { expectHeaderRow, headingLines } from "./header-geometry.ts";

const SHORT = "Barrel, Fixture Tree";
// Long enough to wrap in the narrowest header: the words are the game's own place names.
const LONG =
  "Endrega warriors and Endrega workers, Hindhold, in the Fixture Hills beyond the river";
const control = (name: string) => page.getByRole("button", { name, exact: true });
const section = () => document.querySelector<HTMLElement>("section[aria-label]")!;
const heading = (title: string) => page.getByRole("heading", { name: title }).element();

beforeEach(async () => {
  await i18nReady;
});

describe.each([
  { width: 1440, height: 900, left: 500, wide: 620, floating: true },
  { width: 390, height: 844, left: 10, wide: 370, floating: false },
])("card header at $width px", ({ width, height, left, wide, floating }) => {
  const controls = floating
    ? [en.share.place, en.feature.expand, en.feature.close]
    : [en.share.place, en.feature.close];
  const renderHeader = async (title: string, progressKey?: string) => {
    await page.viewport(width, height);
    await render(
      card(left, {
        floating,
        maxHeight: 740,
        width: wide,
        title,
        ...(progressKey ? { progressKey } : {}),
      }),
    );
    await expect.element(control(en.feature.close)).toBeVisible();
    await document.fonts.ready;
    if (!floating) expect(control(en.feature.expand).query()).toBeNull();
    expectHeaderRow(
      heading(title),
      controls.map((name) => control(name).element()),
    );
  };

  test.each([SHORT, LONG])("the controls line up with %s", async (title) => {
    await renderHeader(title);
    if (title === LONG) expect(headingLines(heading(title)).length).toBeGreaterThan(1);
  });

  test("the found box mirrors the ×, clears the title and works by keyboard", async () => {
    await renderHeader(LONG, "feature:fixture-land/Cave/cave");
    const name = en.progress.markFeature.replace("{{name}}", LONG);
    const check = page.getByRole("checkbox", { name });
    await expect.element(check).toBeVisible();
    const box = check.element().closest("label")!;
    const close = control(en.feature.close).element();
    const titleElement = heading(LONG);
    const header = rect(titleElement.parentElement!);
    const own = rect(box);
    const x = rect(close);
    expect(Math.abs(own.width - 44), "width").toBeLessThanOrEqual(0.5);
    expect(Math.abs(own.height - 44), "height").toBeLessThanOrEqual(0.5);
    expect(Math.abs(own.left - header.left - 4), "4 px inset on the left").toBeLessThanOrEqual(0.5);
    expect(
      Math.abs(header.right - x.right - (own.left - header.left)),
      "mirrors the ×",
    ).toBeLessThanOrEqual(0.5);
    expect(
      Math.abs((own.top + own.bottom) / 2 - (x.top + x.bottom) / 2),
      "on the ×'s centre line",
    ).toBeLessThanOrEqual(0.5);
    const glyph = rect(box.querySelector("button")!);
    expect(
      Math.abs((glyph.left + glyph.right) / 2 - (own.left + own.right) / 2),
      "box centred in its target",
    ).toBeLessThanOrEqual(0.5);
    for (const line of headingLines(titleElement)) {
      expect(line.left, "title clear of the found box").toBeGreaterThanOrEqual(own.right - 0.5);
    }
    await expect.element(check).toBeEnabled();
    control(en.share.place).element().focus();
    await userEvent.tab({ shift: true });
    await expect.element(check).toHaveFocus();
    const tip = page.getByRole("tooltip", {
      name: en.progress.source.mark.replace("{{state}}", en.progress.notFound),
    });
    await expect.element(tip).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(tip).not.toBeInTheDocument();
    await expect.element(check).toHaveFocus();
    await userEvent.keyboard(" ");
    await expect.element(check).toBeChecked();
    await userEvent.keyboard("{Enter}");
    await expect.element(check).not.toBeChecked();
    await userEvent.tab();
    await expect.element(control(en.share.place)).toHaveFocus();
    await check.hover();
    await expect.element(tip).toBeVisible();
    await userEvent.unhover(check);
  });
});

test("the header icons show the atlas's tooltip on keyboard focus and hover, not the native one", async () => {
  await page.viewport(1440, 900);
  await render(card(500, { floating: true, maxHeight: 740 }));
  const [copy, expand, close] = [en.share.place, en.feature.expand, en.feature.close];
  const tip = (name: string) => page.getByRole("tooltip", { name, exact: true });
  await expect.element(control(copy)).toBeVisible();
  for (const name of [copy, expand, close])
    expect(control(name).element().hasAttribute("title"), name).toBe(false);
  control(copy).element().focus();
  for (const [shift, name] of [
    [false, expand],
    [false, close],
    [true, expand],
    [true, copy],
  ] as const) {
    await userEvent.tab({ shift });
    await expect.element(control(name)).toHaveFocus();
    await expect.element(tip(name)).toBeVisible();
  }
  await userEvent.keyboard("{Escape}");
  await expect.element(tip(copy)).not.toBeInTheDocument();
  await expect.element(control(copy)).toHaveFocus();
  control(copy).element().blur();
  for (const name of [copy, expand, close]) {
    await control(name).hover();
    await expect.element(tip(name)).toBeVisible();
    await userEvent.unhover(control(name));
    await expect.element(tip(name)).not.toBeInTheDocument();
  }
});

test("an unbroken title wraps before the phone header controls", async () => {
  await page.viewport(320, 844);
  const title = "Fixturenamewithoutspacesfromthelocalisedcatalogue";
  await render(card(10, { title, width: 300, short: true, footer: false }));
  await document.fonts.ready;
  const titleElement = heading(title);
  const controls = [en.share.place, en.feature.close].map((name) => control(name).element());
  expect(headingLines(titleElement).length).toBeGreaterThan(1);
  expectHeaderRow(titleElement, controls);
});

test("Copy link and Expand look like the ×: size, icon, colour and tooltip", async () => {
  await page.viewport(1440, 900);
  await render(card(500, { floating: true, maxHeight: 740 }));
  await expect.element(control(en.feature.expand)).toBeVisible();
  const close = control(en.feature.close).element();
  for (const name of [en.share.place, en.feature.expand]) {
    const own = control(name).element();
    expect(getComputedStyle(own).color, name).toBe(getComputedStyle(close).color);
    expect(getComputedStyle(own).backgroundColor, name).toBe(
      getComputedStyle(close).backgroundColor,
    );
    expect(own.hasAttribute("title"), name).toBe(false);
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
});

test("a card with no other action has no footer and no spacing where it stood", async () => {
  await page.viewport(1440, 900);
  await render(card(500, { floating: true, maxHeight: 740, short: true, footer: false }));
  await expect.element(control(en.share.place)).toBeVisible();
  expect(document.querySelector("[data-card-actions]")).toBeNull();
  const body = scroller();
  expect(section().lastElementChild).toBe(body);
  expect(Math.abs(rect(section()).bottom - rect(body).bottom)).toBeLessThanOrEqual(2);
});

test("a guide-only card has no footer while guide sites are disabled", async () => {
  const readSetting = Object.getOwnPropertyDescriptor(Storage.prototype, "getItem")?.value;
  using _settings = vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (
    this: Storage,
    key,
  ) {
    return key === "atlas.guideSites" ? "[]" : Reflect.apply(readSetting, this, [key]);
  });
  await render(
    <FeatureCard
      title={SHORT}
      guideTitle={SHORT}
      onGoInside={undefined}
      onCopyLink={() => {}}
      onClose={() => {}}
    />,
  );
  await expect.element(control(en.share.place)).toBeVisible();
  await expect.poll(() => section().querySelector("[data-card-actions]")).toBeNull();
});

test("Expand disappears when the card fits with the title space it has without Expand", async () => {
  await page.viewport(1440, 900);
  const title = "Endrega warriors, Hindhold";
  await render(
    <div className="fixed right-4 bottom-4 flex w-125 flex-col">
      <FeatureCard
        title={title}
        floating
        details={<div className="h-60" />}
        onGoInside={undefined}
        onCopyLink={() => {}}
        onClose={() => {}}
      />
    </div>,
  );
  await document.fonts.ready;
  const oneLine = rect(heading(title)).height;
  const natural = rect(section()).height;
  const expand = control(en.feature.expand);
  expect(expand.query()).toBeNull();

  await page.viewport(1440, Math.floor(2 * (natural - 8)));
  await expect.element(expand).toBeVisible();
  expect(rect(heading(title)).height).toBeGreaterThan(oneLine);

  await page.viewport(1440, Math.ceil(2 * (natural + 8)));
  await expect.element(expand).not.toBeInTheDocument();
  expect(rect(heading(title)).height).toBe(oneLine);
});

test("keyboard focus goes through the header before the body and stays on the size control", async () => {
  await page.viewport(1440, 900);
  await render(card(500, { floating: true, maxHeight: 740 }));
  const expand = control(en.feature.expand);
  const collapse = control(en.feature.collapse);
  await expect.element(expand).toBeVisible();

  for (const name of [en.share.place, en.feature.expand, en.feature.close]) {
    await userEvent.tab();
    const target = control(name);
    await expect.element(target).toHaveFocus();
    expect(target.element().matches(":focus-visible")).toBe(true);
    expect(getComputedStyle(target.element()).outlineStyle).toBe("solid");
  }
  await userEvent.tab();
  expect(scroller().contains(document.activeElement)).toBe(true);
  await userEvent.tab({ shift: true });
  await userEvent.tab({ shift: true });
  await expect.element(expand).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(collapse).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(expand).toHaveFocus();
});
