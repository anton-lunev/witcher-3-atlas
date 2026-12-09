// Opens the whole app in the browser tests, and keeps their URL changes from leaking.
import { AtomRegistry } from "effect/reactivity";
import { createElement } from "react";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { App } from "../src/App.tsx";
import en from "../src/i18n/locales/en/ui.json" with { type: "json" };
import "../src/index.css";
import { createAppRouter } from "../src/router.tsx";
import { fill } from "./browser.ts";

let savedUrl = "";
/** Remembers the page's URL; call from `beforeEach`. */
export const saveUrl = (): void => {
  savedUrl = location.href;
};
/** Puts back the URL {@link saveUrl} remembered; call from `afterEach`. */
export const restoreUrl = (): void => {
  history.replaceState(null, "", savedUrl);
};

/** Opens the whole app at `url` with a new router; a new atom registry unless one is given. */
export const openApp = async (url: string, registry = AtomRegistry.make()) => {
  history.replaceState(null, "", url);
  const router = createAppRouter();
  const screen = await render(createElement(App, { router, registry }));
  return { router, screen };
};

/** The legend row of `name` with the count `number`. */
export const row = (name: string, number: number) =>
  page.getByRole("button", { name: fill(en.filters.option, { name, number }) });
/** A legend row's `aria-pressed` while its category or expansion is shown. */
export const SHOWN = ["aria-pressed", "true"] as const;
/** A legend row's `aria-pressed` while its category or expansion is hidden. */
export const HIDDEN = ["aria-pressed", "false"] as const;
/** The legend's summary of how many pins are shown. */
export const showing = (visible: number, total: number) =>
  page.getByText(fill(en.filters.showing, { visible, total }));

/** The region search combobox. */
export const field = () => page.getByRole("combobox", { name: en.search.label });
