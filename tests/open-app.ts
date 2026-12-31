// Opens the whole app in the browser tests, and keeps their URL changes from leaking.
import { AtomRegistry } from "effect/reactivity";
import { createElement } from "react";
import { beforeAll, expect, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { App } from "../src/App.tsx";
import en from "../src/i18n/locales/en/ui.json" with { type: "json" };
import "../src/index.css";
import { createAppRouter, regionRoute } from "../src/router.tsx";
import { loadBestiary } from "../src/ui/panel-loaders.ts";
import { loadEntry, loadItemDialog } from "../src/ui/prepare.ts";
import { afterClicks, fill } from "./browser.ts";

// Each test file starts with no modules loaded. On a busy machine the app's lazy chunks take
// seconds to load, which would come out of the first test's own time.
beforeAll(async () => {
  await Promise.all([
    regionRoute.options.component?.preload?.(),
    // Loading tests release their mocks during or after the test, so the warm-up bypasses them.
    // Browser mode resolves importActual from the project root, not from this file.
    vi.importActual("/src/items/lazy-panels.ts"),
    loadBestiary(),
    loadEntry(),
    loadItemDialog(),
  ]);
});

// Vitest reuses a tab across test iframes. A push discards its forward entries, so the tab's
// history.length can stay the same or shrink even as this frame moves forward one step.
export const historyIndex = (): number => window.navigation.currentEntry!.index;

// An objective pushes its coordinates, then moveend replaces them with the panel-adjusted centre.
// The browser can deliver the click result after both writes.
export const expectObjectivePush = async (choose: () => Promise<unknown>, x: string, y: string) => {
  const controller = new AbortController();
  try {
    const pushed = new Promise<URLSearchParams>((resolve) => {
      window.navigation.addEventListener(
        "currententrychange",
        (event) => {
          if (event.navigationType === "push") resolve(new URLSearchParams(location.search));
        },
        { signal: controller.signal },
      );
    });
    await choose();
    const search = await pushed;
    expect([search.get("x"), search.get("y")]).toEqual([x, y]);
  } finally {
    controller.abort();
  }
};

// A parameter of the page's URL.
export const param = (name: string): string | null =>
  new URLSearchParams(location.search).get(name);
// The selected place in the page's URL.
export const sel = (): string | null => param("sel");

let savedUrl = "";
/** Remembers the page's URL; call from `beforeEach`. */
export const saveUrl = (): void => {
  savedUrl = location.href;
};
/** Puts back the URL {@link saveUrl} remembered; call from `afterEach`. */
export const restoreUrl = (): void => {
  history.replaceState(null, "", savedUrl);
};

/**
 * Opens the whole app at `url` with a new router; a new atom registry unless one is given.
 * `beforeRender` runs before the first paint, so a history subscription cannot miss a URL write.
 */
export const openApp = async (
  url: string,
  registry = AtomRegistry.make(),
  beforeRender?: (router: ReturnType<typeof createAppRouter>) => void,
) => {
  history.replaceState(null, "", url);
  const router = createAppRouter();
  beforeRender?.(router);
  const screen = await render(createElement(App, { router, registry }));
  return { router, screen, registry };
};

/** The expansion filter named `name`; its found / total badge is its description (docs/ui.md §6.5). */
export const row = (name: string) => page.getByRole("button", { name, exact: true });
export const pinFilterName = (name: string, id: string): string =>
  fill(en.filters.pinToggle, { name, id });
export const categoryFilterName = (name: string, id: string): string =>
  fill(en.filters.groupToggle, { name, id });
export const pinFilter = (name: string, id: string) =>
  page.getByRole("button", { name: pinFilterName(name, id), exact: true });
export const categoryFilter = (name: string, id: string) =>
  page.getByRole("button", { name: categoryFilterName(name, id), exact: true });
/** The Filters tab's View button, over Group nearby pins, Hide found and Hide counts (docs/ui.md §6.5). */
export const viewButton = () =>
  page.getByRole("button", { name: en.filters.viewOptions, exact: true });
export const openView = async (): Promise<void> => {
  await expect.element(viewButton()).toBeVisible();
  if (viewButton().element().getAttribute("aria-expanded") !== "true") await viewButton().click();
  await expect.element(viewButton()).toHaveAttribute("aria-expanded", "true");
};
/** Unfolds a Filters group, such as Herbs, by its header's name. */
export const openGroup = async (name: string): Promise<void> => {
  const fold = page.getByRole("button", {
    name: fill(en.filters.groupRows, { name }),
    exact: true,
  });
  await expect.element(fold).toBeVisible();
  if (fold.element().getAttribute("aria-expanded") !== "true") await fold.click();
  await expect.element(fold).toHaveAttribute("aria-expanded", "true");
};
/** A legend row's `aria-pressed` while its filter is shown. */
export const SHOWN = ["aria-pressed", "true"] as const;
/** A legend row's `aria-pressed` while its filter is hidden. */
export const HIDDEN = ["aria-pressed", "false"] as const;
/** The legend's summary once anything is counted, before the quests or the catalogue may add theirs. */
export const counted = () => page.getByText(/^\d+ of [1-9]\d* shown$/u);
/** The legend's summary of how many pins are shown. */
export const showing = (visible: number, total: number) =>
  page.getByText(fill(en.filters.showing, { visible, total }));

/** The region search combobox. */
export const field = () => page.getByRole("combobox", { name: en.search.label });

export const map = () => page.getByRole("application", { name: en.map.label });
/** A button of the map's level picker, named by its floor in words. */
export const levelButton = (name: string) =>
  page.getByRole("group", { name: en.interior.levels }).getByRole("button", { name });
export const card = () => page.getByRole("region", { name: en.feature.card });

// Retries a click on the map until `done`, each once OpenLayers has told the last one apart.
export const repeatUntil = async (act: () => Promise<void> | void, done: () => boolean) => {
  for (let attempt = 0; attempt < 5 && !done(); attempt++) await afterClicks(act);
  expect(done()).toBe(true);
};

export const clickMapUntil = (done: () => boolean) => repeatUntil(() => map().click(), done);

// Whether the URL's camera draws the world point (x, y) on the map where no panel lies over it.
export const inOpenMap = (x: number, y: number): boolean => {
  const search = new URLSearchParams(location.search);
  const [cx, cy, res] = ["x", "y", "res"].map((key) => Number(search.get(key)));
  if (cx === undefined || cy === undefined || res === undefined || !(res > 0)) return false;
  const box = map().element().getBoundingClientRect();
  const left = box.left + box.width / 2 + (x - cx) / res;
  const top = box.top + box.height / 2 - (y - cy) / res;
  const hit = document.elementFromPoint(left, top);
  return hit !== null && map().element().contains(hit);
};
