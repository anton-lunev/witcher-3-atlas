// Opens the whole app in the browser tests, and keeps their URL changes from leaking.
import { AtomRegistry } from "effect/reactivity";
import { createElement } from "react";
import { render } from "vitest-browser-react";
import { App } from "../src/App.tsx";
import "../src/index.css";
import { createAppRouter } from "../src/router.tsx";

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
