/// <reference types="@vitest/browser-playwright" />
import { beforeEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import "../../src/index.css";
import { FeatureCard } from "../../src/ui/FeatureCard.tsx";
import { card, rect, scroller } from "./card-fixture.tsx";

const SHORT = "Barrel, Fixture Tree";
// Long enough to wrap in the narrowest header: the words are the game's own place names.
const LONG =
  "Endrega warriors and Endrega workers, Hindhold, in the Fixture Hills beyond the river";
const control = (name: string) => page.getByRole("button", { name, exact: true });
const section = () => document.querySelector<HTMLElement>("section[aria-label]")!;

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
    for (const name of controls) await expect.element(control(name)).toBeVisible();
  };

  test("the found box works by keyboard and shows its tooltip", async () => {
    await renderHeader(LONG, "feature:fixture-land/Cave/cave");
    const name = en.progress.markFeature.replace("{{name}}", LONG);
    const check = page.getByRole("checkbox", { name });
    await expect.element(check).toBeVisible();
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

test("Copy link and Expand use the atlas's tooltip, hide their icons, and Expand becomes Collapse", async () => {
  await page.viewport(1440, 900);
  await render(card(500, { floating: true, maxHeight: 740 }));
  await expect.element(control(en.feature.expand)).toBeVisible();
  for (const name of [en.share.place, en.feature.expand]) {
    const own = control(name).element();
    expect(own.hasAttribute("title"), name).toBe(false);
    expect(own.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
  }
  // Collapse is the same control with its icon and name changed.
  await control(en.feature.expand).click();
  await expect.element(control(en.feature.collapse)).toBeVisible();
  expect(control(en.feature.expand).query()).toBeNull();
});

test("a card with no other action has no footer", async () => {
  await page.viewport(1440, 900);
  await render(card(500, { floating: true, maxHeight: 740, short: true, footer: false }));
  await expect.element(control(en.share.place)).toBeVisible();
  expect(document.querySelector("[data-card-actions]")).toBeNull();
  const body = scroller();
  expect(section().lastElementChild).toBe(body);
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
  const natural = rect(section()).height;
  const expand = control(en.feature.expand);
  expect(expand.query()).toBeNull();

  await page.viewport(1440, Math.floor(2 * (natural - 8)));
  await expect.element(expand).toBeVisible();

  await page.viewport(1440, Math.ceil(2 * (natural + 8)));
  await expect.element(expand).not.toBeInTheDocument();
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
