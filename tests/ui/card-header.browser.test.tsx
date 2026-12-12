/// <reference types="@vitest/browser-playwright" />
// The card's header holds Copy link and Expand beside the × (docs/ui.md section 6.8, Header
// controls), measured to 0.5 px at the desktop and phone sizes.
import { expect, test, vi } from "vitest";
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
      await document.fonts.ready;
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
        expect(headingLines(heading(title)).length, "the long title wraps").toBeGreaterThan(1);
      }
      await view.unmount();
    });
  }
}

// The found box sits in the header's top left, mirroring the × (owner, 2026-12-12).
for (const [width, height, left, wide, label] of [
  [1440, 900, 500, 620, "desktop"],
  [390, 844, 10, 370, "phone"],
] as const) {
  test(`the found box lines up with the × and the title at ${width} px`, async () => {
    await i18nReady;
    await page.viewport(width, height);
    const view = await render(
      card(left, {
        floating: label === "desktop",
        maxHeight: 740,
        width: wide,
        title: LONG,
        progressKey: "feature:fixture-land/Cave/cave",
      }),
    );
    const name = en.progress.markFeature.replace("{{name}}", LONG);
    await expect.element(page.getByRole("checkbox", { name })).toBeVisible();
    await document.fonts.ready;
    const box = page.getByRole("checkbox", { name }).element().closest("label")!;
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
    expectHeaderRow(
      titleElement,
      (label === "desktop"
        ? [en.share.place, en.feature.expand, en.feature.close]
        : [en.share.place, en.feature.close]
      ).map((n) => control(n).element()),
    );
    const check = page.getByRole("checkbox", { name });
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
    await view.unmount();
  });
}

test("an unbroken title wraps before the phone header controls", async () => {
  await i18nReady;
  await page.viewport(320, 844);
  const title = "Fixturenamewithoutspacesfromthelocalisedcatalogue";
  const view = await render(card(10, { title, width: 300, short: true, footer: false }));
  await document.fonts.ready;
  const titleElement = heading(title);
  const controls = [en.share.place, en.feature.close].map((name) => control(name).element());
  expect(headingLines(titleElement).length).toBeGreaterThan(1);
  expectHeaderRow(titleElement, controls);
  await view.unmount();
});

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

test("a guide-only card has no footer while guide sites are disabled", async () => {
  await i18nReady;
  const readSetting = Object.getOwnPropertyDescriptor(Storage.prototype, "getItem")?.value;
  using _settings = vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (
    this: Storage,
    key,
  ) {
    return key === "atlas.guideSites" ? "[]" : Reflect.apply(readSetting, this, [key]);
  });
  const view = await render(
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
  await view.unmount();
});

test("Expand disappears when the card fits with the title space it has without Expand", async () => {
  await i18nReady;
  await page.viewport(1440, 900);
  const title = "Endrega warriors, Hindhold";
  const view = await render(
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
  await view.unmount();
});

test("keyboard focus goes through the header before the body and stays on the size control", async () => {
  await i18nReady;
  await page.viewport(1440, 900);
  const view = await render(card(500, { floating: true, maxHeight: 740 }));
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
  await view.unmount();
});
