import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { App } from "../../src/App.tsx";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { createAppRouter } from "../../src/router.tsx";
import { About } from "../../src/routes/About.tsx";

let start = "";
beforeEach(() => {
  start = location.href;
});
afterEach(() => {
  history.replaceState(null, "", start);
});

test("the home route shows the translated title and the fan-work notice", async () => {
  history.replaceState(null, "", "/");
  await render(<App router={createAppRouter()} />);
  await expect.element(page.getByRole("heading", { level: 1, name: en.app.title })).toBeVisible();
  await expect.element(page.getByRole("contentinfo")).toHaveTextContent(en.about.notice);
});

test("the about link navigates and shows the credits", async () => {
  history.replaceState(null, "", "/");
  await render(<App router={createAppRouter()} />);
  await page.getByRole("link", { name: en.nav.about }).click();
  await expect.element(page.getByText(en.about.credits)).toBeVisible();
  await expect.element(page.getByRole("contentinfo")).toHaveTextContent(en.about.notice);
  expect(location.pathname).toBe("/about");
});

test("opening /about directly renders the about page", async () => {
  history.replaceState(null, "", "/about");
  await render(<App router={createAppRouter()} />);
  await expect.element(page.getByRole("heading", { name: en.about.heading })).toBeVisible();
});

test("an unknown path shows the not-found text and a way home", async () => {
  history.replaceState(null, "", "/no/such/page");
  await render(<App router={createAppRouter()} />);
  await expect.element(page.getByText(en.notFound.message)).toBeVisible();
  await expect
    .element(page.getByRole("main").getByRole("link", { name: en.nav.home }))
    .toBeVisible();
});

test("the component under test was compiled by React Compiler", () => {
  expect(About.toString()).toContain("$[");
});
