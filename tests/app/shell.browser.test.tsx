/// <reference types="@vitest/browser-playwright" />
import { createAgent } from "@ui-sdk/react/agent";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cdp, page } from "vitest/browser";
import i18n from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
import { expectHover, fill, serve } from "../browser.ts";
import { openApp, restoreUrl, saveUrl } from "../open-app.ts";
import { press } from "../agent/bridge.ts";

const agent = createAgent({ allow: () => true });
const ENTRY: Readonly<Record<string, unknown>> = {
  "/atlas.json": {
    schemaVersion: 1,
    gameBuild: "0.0.0.1",
    regions: [
      {
        id: "fixture-land",
        manifest: "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json",
        nameStringIds: ["9000000"],
      },
      {
        id: "outdoor-only",
        manifest: "data/regions/outdoor-only/manifest.bbbbbbbbbbbbbbbb.json",
        nameStringIds: [],
      },
    ],
    locales: [{ tag: "en", table: "en", strings: "data/strings/en.cccccccccccccccc.json" }],
    coverage: "data/coverage.dddddddddddddddd.json",
    legend: "data/legend.eeeeeeeeeeeeeeee.json",
  },
  "/data/strings/en.cccccccccccccccc.json": {
    locale: "en",
    strings: { "9000000": "Fixture Land" },
  },
};
// The links of the page as they are in its markup: name, slot and the state attributes set.
const links = () =>
  [...document.querySelectorAll("a")].map((link) => [
    link.textContent,
    link.dataset["slot"],
    link.getAttribute("aria-disabled"),
    link.getAttribute("aria-pressed"),
  ]);
// The labels of the agent bridge's buttons, which it can press.
const pressable = () =>
  agent
    .snapshot()
    .filter((entry) => !entry.offPage && entry.actions.includes("press"))
    .map((entry) => entry.label ?? "");
const contains = (name: string, other: string): boolean =>
  ` ${name.toLowerCase()} `.includes(` ${other.toLowerCase()} `);

beforeEach(() => {
  saveUrl();
  // Every file answers 404, so the home page's request for the entry stays off the network.
  serve({});
});
afterEach(() => {
  vi.restoreAllMocks();
  restoreUrl();
});

test("the home route shows the translated title and the fan-work notice", async () => {
  await openApp("/");
  await expect.element(page.getByRole("heading", { level: 1, name: en.app.title })).toBeVisible();
  await expect.element(page.getByText(en.home.intro)).toBeVisible();
  await expect.element(page.getByRole("contentinfo").getByText(en.about.notice)).toBeVisible();
});

test("the about link navigates and shows the credits", async () => {
  await openApp("/");
  const about = page.getByRole("link", { name: en.nav.about });
  await expectHover(about);
  await about.click();
  await expect.element(page.getByText(en.about.credits)).toBeVisible();
  await expect.element(page.getByRole("contentinfo").getByText(en.about.notice)).toBeVisible();
  expect(location.pathname).toBe("/about");
  await press(en.nav.home);
  await expect.element(page.getByText(en.home.intro)).toBeVisible();
});

test("opening /about directly renders the about page", async () => {
  await openApp("/about");
  await expect
    .element(page.getByRole("heading", { level: 2, name: en.about.heading }))
    .toBeVisible();
});

const external = (name: string) => {
  const link = page.getByRole("link", { name, exact: true }).element();
  return [link.getAttribute("href"), link.getAttribute("target"), link.getAttribute("rel")];
};

test("the attribution links the repository and the author, and the About page names both in full", async () => {
  await openApp("/");
  const footer = page.getByRole("contentinfo");
  await expect.element(footer.getByRole("link", { name: en.nav.github })).toBeVisible();
  await expect.element(footer.getByText("Made by Anton Lunev")).toBeVisible();
  expect(external(en.nav.github)).toEqual([
    "https://github.com/anton-lunev/witcher-3-atlas",
    "_blank",
    "noopener noreferrer",
  ]);
  expect(external("Anton Lunev")).toEqual([
    "https://github.com/anton-lunev",
    "_blank",
    "noopener noreferrer",
  ]);
  await press(en.nav.about);
  await expect.element(page.getByRole("link", { name: en.about.source })).toBeVisible();
  expect(external(en.about.source)).toEqual([
    "https://github.com/anton-lunev/witcher-3-atlas",
    "_blank",
    "noopener noreferrer",
  ]);
  expect(external("Anton Lunev")).toEqual([
    "https://github.com/anton-lunev",
    "_blank",
    "noopener noreferrer",
  ]);
  await expect.element(page.getByRole("main").getByText("Made by Anton Lunev")).toBeVisible();
  // The footer leaves its two out here, so no name holds another's words.
  expect(footer.getByRole("link", { name: en.nav.github, exact: true }).query()).toBeNull();
  const names = pressable();
  for (const name of names) {
    expect(names.filter((other) => contains(other, name))).toEqual([name]);
  }
});

test("the notice comes first and the attribution and credit links have full touch targets in both languages", async () => {
  await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true });
  try {
    await page.viewport(320, 640);
    await openApp("/");
    for (const [locale, labels, author] of [
      ["en", en, "Anton Lunev"],
      ["ru", ru, "Антон Лунев"],
    ] as const) {
      await i18n.changeLanguage(locale);
      const footer = page.getByRole("contentinfo");
      await expect.element(footer.getByText(labels.about.notice)).toBeVisible();
      expect(footer.element().firstElementChild?.textContent).toBe(labels.about.notice);
      const links = footer.getByRole("link").all();
      expect(links).toHaveLength(3);
      const boxes = links.map((link) => link.element().getBoundingClientRect());
      expect(new Set(boxes.map((box) => box.top)).size).toBe(1);
      for (const box of boxes) {
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      }
      expect(pressable()).toEqual(expect.arrayContaining([labels.nav.github, author]));
      await press(labels.nav.about);
      await expect.element(page.getByRole("link", { name: labels.about.source })).toBeVisible();
      const names = pressable();
      for (const name of [labels.about.source, author]) {
        expect(names.filter((other) => contains(other, name))).toEqual([name]);
        const box = page.getByRole("link", { name }).element().getBoundingClientRect();
        expect(Math.min(box.width, box.height), name).toBeGreaterThanOrEqual(44);
      }
      await press(labels.nav.home);
      await expect.element(footer.getByText(labels.nav.github)).toBeVisible();
    }
  } finally {
    await i18n.changeLanguage("en");
    await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false });
    await page.viewport(414, 896);
  }
});

test("every link on the home page is a button an agent can press, each with a name of its own", async () => {
  serve(ENTRY);
  await openApp("/");
  await expect.element(page.getByRole("link", { name: "outdoor-only" })).toBeVisible();
  expect(links()).toEqual([
    ["Fixture Land", "button", null, null],
    ["outdoor-only", "button", null, null],
    [en.nav.about, "button", null, null],
    [en.nav.github, "button", null, null],
    ["Anton Lunev", "button", null, null],
  ]);
  const names = pressable();
  // The language switch comes before the attribution as its own control; it is a menu, not a link.
  expect(names).toEqual([
    "Fixture Land",
    "outdoor-only",
    fill(en.language.choose, { name: "English" }),
    en.nav.about,
    en.nav.github,
    "Anton Lunev",
  ]);
  for (const name of names) {
    expect(names.filter((other) => contains(other, name))).toEqual([name]);
  }
  await expectHover(page.getByRole("link", { name: "Fixture Land" }));
  await press("Fixture Land");
  await expect.poll(() => location.pathname).toBe("/fixture-land");
  await press(en.nav.about);
  await expect.element(page.getByText(en.about.credits)).toBeVisible();
});

test("an unknown path shows the not-found message and an agent can follow its home link", async () => {
  await openApp("/no/such/page");
  await expect.element(page.getByText(en.notFound.message)).toBeVisible();
  await expect
    .element(page.getByRole("main").getByRole("link", { name: en.nav.home }))
    .toBeVisible();
  expect(links()).toEqual([
    [en.nav.home, "button", null, null],
    [en.nav.about, "button", null, null],
    [en.nav.github, "button", null, null],
    ["Anton Lunev", "button", null, null],
  ]);
  await press(en.nav.home);
  await expect.element(page.getByText(en.home.intro)).toBeVisible();
  expect(location.pathname).toBe("/");
});
