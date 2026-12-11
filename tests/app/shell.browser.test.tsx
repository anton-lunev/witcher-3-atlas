import { createAgent } from "@ui-sdk/react/agent";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { About } from "../../src/routes/About.tsx";
import { expectHover, fill, serve } from "../browser.ts";
import { openApp, restoreUrl, saveUrl } from "../open-app.ts";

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
  const home = await agent.act({ steps: [{ ref: en.nav.home, action: "press" }] });
  expect(home.ok, home.error?.message).toBe(true);
  await expect.element(page.getByText(en.home.intro)).toBeVisible();
});

test("opening /about directly renders the about page", async () => {
  await openApp("/about");
  await expect
    .element(page.getByRole("heading", { level: 2, name: en.about.heading }))
    .toBeVisible();
});

test("an unknown path shows the not-found text and a way home", async () => {
  await openApp("/no/such/page");
  await expect.element(page.getByText(en.notFound.message)).toBeVisible();
  await expect
    .element(page.getByRole("main").getByRole("link", { name: en.nav.home }))
    .toBeVisible();
});

test("every link on the home page is a button an agent can press, each with a name of its own", async () => {
  serve(ENTRY);
  await openApp("/");
  await expect.element(page.getByRole("link", { name: "outdoor-only" })).toBeVisible();
  expect(links()).toEqual([
    ["Fixture Land", "button", null, null],
    ["outdoor-only", "button", null, null],
    [en.nav.about, "button", null, null],
  ]);
  const names = pressable();
  // The language switch ends the attribution after About; it is a menu, not a link.
  expect(names).toEqual([
    "Fixture Land",
    "outdoor-only",
    en.nav.about,
    fill(en.language.choose, { name: "English" }),
  ]);
  for (const name of names) {
    expect(names.filter((other) => contains(other, name))).toEqual([name]);
  }
  await expectHover(page.getByRole("link", { name: "Fixture Land" }));
  const result = await agent.act({ steps: [{ ref: "Fixture Land", action: "press" }] });
  expect(result.ok, result.error?.message).toBe(true);
  await expect.poll(() => location.pathname).toBe("/fixture-land");
  const about = await agent.act({ steps: [{ ref: en.nav.about, action: "press" }] });
  expect(about.ok, about.error?.message).toBe(true);
  await expect.element(page.getByText(en.about.credits)).toBeVisible();
});

test("the not-found page's way home is a button an agent can press", async () => {
  await openApp("/no/such/page");
  await expect.element(page.getByText(en.notFound.message)).toBeVisible();
  expect(links()).toEqual([
    [en.nav.home, "button", null, null],
    [en.nav.about, "button", null, null],
  ]);
  const result = await agent.act({ steps: [{ ref: en.nav.home, action: "press" }] });
  expect(result.ok, result.error?.message).toBe(true);
  await expect.element(page.getByText(en.home.intro)).toBeVisible();
  expect(location.pathname).toBe("/");
});

test("the component under test was compiled by React Compiler", () => {
  expect(About.toString()).toContain("$[");
});
