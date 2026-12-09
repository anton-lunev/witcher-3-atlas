import { RegistryContext } from "@effect/atom-react";
import { type HotkeyPlatform, HotkeysProvider } from "@tanstack/react-hotkeys";
import { AtomRegistry } from "effect/reactivity";
import { type ReactNode, Suspense } from "react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import type { SearchEntry } from "../../src/search/index.ts";
import { MapShortcuts } from "../../src/shortcuts/MapShortcuts.tsx";
import type { ShortcutId } from "../../src/shortcuts/registry.ts";
import { ShortcutHelp } from "../../src/shortcuts/ShortcutHelp.tsx";
import { SearchBox } from "../../src/ui/SearchBox.tsx";
import { Registrations, resetHotkeys } from "../hotkeys.tsx";
import { field } from "../open-app.ts";

const ENTRIES: ReadonlyArray<SearchEntry> = [
  { id: "fixture-land/RoadSign/fixture_crossing", text: "Fixture Crossing", kind: "feature" },
];
const calls: Array<ShortcutId> = [];
const record = (id: ShortcutId) => (): void => {
  calls.push(id);
};
const ALL: Readonly<Record<ShortcutId, (() => void) | undefined>> = {
  search: record("search"),
  searchPalette: record("searchPalette"),
  close: record("close"),
  layer: record("layer"),
  filters: record("filters"),
  floorDown: record("floorDown"),
  floorUp: record("floorUp"),
  help: record("help"),
  quests: record("quests"),
};
beforeEach(() => {
  localStorage.clear();
});
afterEach(async () => {
  await resetHotkeys();
  calls.length = 0;
});
const withKeys = (node: ReactNode, platform: HotkeyPlatform = "windows") =>
  render(
    <RegistryContext.Provider value={AtomRegistry.make()}>
      <HotkeysProvider defaultOptions={{ platform }}>
        <Suspense fallback={null}>{node}</Suspense>
        <Registrations />
      </HotkeysProvider>
    </RegistryContext.Provider>,
  );

test("MapShortcuts registers each entry once, and an entry without a handler as disabled", async () => {
  await withKeys(<MapShortcuts handlers={{ ...ALL, floorDown: undefined, floorUp: undefined }} />);
  await expect
    .element(page.getByTestId("registrations"))
    .toHaveTextContent(
      "close:on,filters:on,floorDown:off,floorUp:off,help:on,layer:on,quests:on,search:on,searchPalette:on",
    );
  await userEvent.keyboard("[[]");
  expect(calls).toEqual([]);
});

test("each key calls its handler", async () => {
  await withKeys(<MapShortcuts handlers={ALL} />);
  await userEvent.keyboard("/{Control>}k{/Control}{Escape}lf[[]?");
  expect(calls).toEqual([
    "search",
    "searchPalette",
    "close",
    "layer",
    "filters",
    "floorDown",
    "floorUp",
    "help",
  ]);
});

test("the shortcuts fire while the map's element has focus", async () => {
  await withKeys(
    <>
      <div role="application" aria-label="map" tabIndex={0} style={{ width: 100, height: 100 }} />
      <MapShortcuts handlers={ALL} />
    </>,
  );
  const map = page.getByRole("application", { name: "map" });
  map.element().focus();
  await userEvent.keyboard("lf?{Escape}");
  expect(calls).toEqual(["layer", "filters", "help", "close"]);
  await expect.element(map).toHaveFocus();
});

test("in the search field a single key is text, Mod+K and Escape still fire, and Escape yields to an open result list", async () => {
  await withKeys(
    <>
      <SearchBox entries={ENTRIES} onChoose={() => {}} />
      <MapShortcuts handlers={ALL} />
    </>,
  );
  await field().click();
  await userEvent.keyboard("l/f?[[]");
  await expect.element(field()).toHaveValue("l/f?[]");
  expect(calls).toEqual([]);
  await userEvent.keyboard("{Control>}k{/Control}");
  expect(calls).toEqual(["searchPalette"]);
  await userEvent.keyboard("{Escape}");
  expect(calls).toEqual(["searchPalette", "close"]);
  await expect.element(field()).toHaveValue("");
  await field().fill("fixture");
  await expect.element(page.getByRole("listbox")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
  expect(calls).toEqual(["searchPalette", "close"]);
});

test("the help lists every shortcut with its key, and its checkbox stores the choice", async () => {
  await withKeys(<ShortcutHelp open={true} onClose={() => {}} />);
  const help = page.getByRole("dialog", { name: en.shortcuts.heading });
  await expect.element(help).toBeVisible();
  const rows = [...help.element().querySelectorAll("dt")].map((term) => [
    term.textContent,
    term.nextElementSibling?.textContent,
  ]);
  expect(rows).toEqual([
    [en.shortcuts.search, "/"],
    [en.shortcuts.searchPalette, "Ctrl+K"],
    [en.shortcuts.close, "Esc"],
    [en.shortcuts.layer, "L"],
    [en.shortcuts.filters, "F"],
    [en.shortcuts.floorDown, "["],
    [en.shortcuts.floorUp, "]"],
    [en.shortcuts.help, "?"],
    [en.shortcuts.quests, "Q"],
  ]);
  const box = page.getByRole("checkbox", { name: en.shortcuts.singleKeys });
  await expect.element(box).toBeChecked();
  await box.click();
  await expect.element(box).not.toBeChecked();
  expect(localStorage.getItem("atlas.singleKeyShortcuts")).toBe("false");
});

test("on macOS Mod+K is Command+K, and the help shows it so", async () => {
  await withKeys(
    <>
      <ShortcutHelp open={true} onClose={() => {}} />
      <MapShortcuts handlers={ALL} />
    </>,
    "mac",
  );
  const help = page.getByRole("dialog", { name: en.shortcuts.heading });
  await expect.element(help).toBeVisible();
  expect([...help.element().querySelectorAll("kbd")].map((key) => key.textContent)[1]).toBe("⌘ K");
  await userEvent.keyboard("{Control>}k{/Control}");
  expect(calls).toEqual([]);
  await userEvent.keyboard("{Meta>}k{/Meta}");
  expect(calls).toEqual(["searchPalette"]);
});

test("the components were compiled by React Compiler", () => {
  expect(ShortcutHelp.toString()).toContain("$[");
  expect(MapShortcuts.toString()).toContain("$[");
});
