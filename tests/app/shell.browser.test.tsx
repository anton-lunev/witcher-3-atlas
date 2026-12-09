import { AtomRegistry } from "effect/reactivity";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { App } from "../../src/App.tsx";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { createAppRouter } from "../../src/router.tsx";
import { About } from "../../src/routes/About.tsx";
import { serve } from "../browser.ts";

let start = "";
beforeEach(() => {
  start = location.href;
  // Every file answers 404, so the home page's request for the entry stays off the network.
  serve({});
});
afterEach(() => {
  vi.restoreAllMocks();
  history.replaceState(null, "", start);
});

async function renderAt(path: string) {
  history.replaceState(null, "", path);
  await render(<App router={createAppRouter()} registry={AtomRegistry.make()} />);
}

test("the home route shows the translated title and the fan-work notice", async () => {
  await renderAt("/");
  await expect.element(page.getByRole("heading", { level: 1, name: en.app.title })).toBeVisible();
  await expect.element(page.getByText(en.home.intro)).toBeVisible();
  await expect.element(page.getByRole("contentinfo")).toHaveTextContent(en.about.notice);
});

test("the about link navigates and shows the credits", async () => {
  await renderAt("/");
  await page.getByRole("link", { name: en.nav.about }).click();
  await expect.element(page.getByText(en.about.credits)).toBeVisible();
  await expect.element(page.getByRole("contentinfo")).toHaveTextContent(en.about.notice);
  expect(location.pathname).toBe("/about");
});

test("opening /about directly renders the about page", async () => {
  await renderAt("/about");
  await expect
    .element(page.getByRole("heading", { level: 2, name: en.about.heading }))
    .toBeVisible();
});

test("an unknown path shows the not-found text and a way home", async () => {
  await renderAt("/no/such/page");
  await expect.element(page.getByText(en.notFound.message)).toBeVisible();
  await expect
    .element(page.getByRole("main").getByRole("link", { name: en.nav.home }))
    .toBeVisible();
});

test("the component under test was compiled by React Compiler", () => {
  expect(About.toString()).toContain("$[");
});
