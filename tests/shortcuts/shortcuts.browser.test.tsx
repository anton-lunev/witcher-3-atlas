import { RegistryContext } from "@effect/atom-react";
import { type HotkeyPlatform, HotkeysProvider } from "@tanstack/react-hotkeys";
import { RouterProvider } from "@tanstack/react-router";
import { AtomRegistry } from "effect/reactivity";
import { type ReactNode, Suspense, useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { bindServerEntry, SERVER_ENTRY_ID } from "../../src/seo/server-entry.ts";
import { MapShortcuts } from "../../src/shortcuts/MapShortcuts.tsx";
import type { ShortcutId } from "../../src/shortcuts/registry.ts";
import { ShortcutCheckRow, ShortcutHelp } from "../../src/shortcuts/ShortcutHelp.tsx";
import { GameUiContext } from "../../src/ui/gameUi.tsx";
import { SearchBox } from "../../src/ui/SearchBox.tsx";
import { gameSymbols } from "../browser.ts";
import { resetHotkeys } from "../hotkeys.tsx";
import { PLACES } from "../agent/fixture.ts";
import { field } from "../open-app.ts";
import { regionRouter, serveSearch } from "../search-box.tsx";

const calls: Array<ShortcutId> = [];
const record = (id: ShortcutId) => (): void => {
  calls.push(id);
};
const ALL: Readonly<Record<ShortcutId, (() => void) | undefined>> = {
  search: record("search"),
  searchPalette: record("searchPalette"),
  close: record("close"),
  filters: record("filters"),
  zoomIn: record("zoomIn"),
  zoomOut: record("zoomOut"),
  nextPin: record("nextPin"),
  previousPin: record("previousPin"),
  floorDown: record("floorDown"),
  floorUp: record("floorUp"),
  help: record("help"),
  quests: record("quests"),
  markFound: record("markFound"),
};
beforeEach(() => {
  localStorage.clear();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await resetHotkeys();
  calls.length = 0;
});
const withKeys = (node: ReactNode, platform: HotkeyPlatform = "windows") =>
  render(
    <RegistryContext.Provider value={AtomRegistry.make()}>
      <HotkeysProvider defaultOptions={{ platform }}>
        <Suspense fallback={null}>{node}</Suspense>
      </HotkeysProvider>
    </RegistryContext.Provider>,
  );

test("the prerendered entry leaves Escape to the input method", () => {
  const entry = document.createElement("div");
  entry.id = SERVER_ENTRY_ID;
  document.body.append(entry);
  const close = vi.fn();
  bindServerEntry(close);
  entry.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true, isComposing: true }),
  );
  const stayed = entry.isConnected;
  entry.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(stayed).toBe(true);
  expect(close).toHaveBeenCalledOnce();
});

test("Escape during composition or key repeat does not dismiss anything", async () => {
  await withKeys(<MapShortcuts handlers={ALL} />);
  for (const options of [{ isComposing: true }, { keyCode: 229 }, { repeat: true }]) {
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        code: "Escape",
        bubbles: true,
        cancelable: true,
        ...options,
      }),
    );
    expect(calls, JSON.stringify(options)).toEqual([]);
  }
});

test("each shortcut triggers its action once", async () => {
  await withKeys(<MapShortcuts handlers={ALL} />);
  await userEvent.keyboard("/{Control>}k{/Control}{Escape}lf+-n{Shift>}n{/Shift}[[]?qm");
  // L no longer has a shortcut: the one base map has no layer to switch (docs/ui.md section 6.6)
  expect(calls).toEqual([
    "search",
    "searchPalette",
    "close",
    "filters",
    "zoomIn",
    "zoomOut",
    "nextPin",
    "previousPin",
    "floorDown",
    "floorUp",
    "help",
    "quests",
    "markFound",
  ]);
});

test("Space is no shortcut: it stays the page's and a focused button's own key", async () => {
  let pressed = 0;
  await withKeys(
    <>
      <div role="application" aria-label="map" tabIndex={0} style={{ width: 100, height: 100 }} />
      <button type="button" onClick={() => (pressed += 1)}>
        press
      </button>
      <MapShortcuts handlers={ALL} />
    </>,
  );
  page.getByRole("application", { name: "map" }).element().focus();
  await userEvent.keyboard(" ");
  page.getByRole("button", { name: "press" }).element().focus();
  await userEvent.keyboard(" ");
  expect(calls).toEqual([]);
  expect(pressed).toBe(1);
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
  await userEvent.keyboard("f?{Escape}");
  expect(calls).toEqual(["filters", "help", "close"]);
  await expect.element(map).toHaveFocus();
});

test("in search a single key is text, Mod+K still fires, and Escape clears a query before reaching the page", async () => {
  serveSearch(PLACES);
  await withKeys(
    <>
      <RouterProvider
        router={regionRouter((region) => (
          <SearchBox region={region} />
        ))}
      />
      <MapShortcuts handlers={ALL} />
    </>,
  );
  await field().click();
  await userEvent.keyboard("l/f?[[]+-n");
  await expect.element(field()).toHaveValue("l/f?[]+-n");
  expect(calls).toEqual([]);
  await userEvent.keyboard("{Control>}k{/Control}");
  expect(calls).toEqual(["searchPalette"]);
  await userEvent.keyboard("{Escape}");
  expect(calls).toEqual(["searchPalette"]);
  await expect.element(field()).toHaveValue("");
  await userEvent.keyboard("{Escape}");
  expect(calls).toEqual(["searchPalette", "close"]);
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
    [en.shortcuts.filters, "F"],
    [en.shortcuts.zoomIn, "+"],
    [en.shortcuts.zoomOut, "-"],
    [en.shortcuts.nextPin, "N"],
    [en.shortcuts.previousPin, "Shift+N"],
    [en.shortcuts.floorDown, "["],
    [en.shortcuts.floorUp, "]"],
    [en.shortcuts.help, "?"],
    [en.shortcuts.quests, "Q"],
    [en.progress.shortcut, "M"],
    [en.shortcuts.pan, "←↑↓→"],
    [en.shortcuts.orbit, `${en.shortcuts.keys.shift}←↑↓→`],
    [en.shortcuts.goInside, en.shortcuts.keys.enter],
    [en.shortcuts.results, `↑↓${en.shortcuts.keys.enter}`],
  ]);
  const box = page.getByRole("checkbox", { name: en.shortcuts.singleKeys });
  await expect.element(box).toBeChecked();
  // On narrow screens the checkbox starts below the dialog's scrollport.
  await expect.element(help).toHaveFocus();
  await document.fonts.ready;
  box.element().scrollIntoView({ block: "center" });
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

test("the focused checkbox shows the art for its state", async () => {
  const art = gameSymbols({ checkOn: [12, 12], checkOff: [16, 16] });
  function Harness() {
    const [checked, setChecked] = useState(true);
    return (
      <GameUiContext value={art}>
        <ShortcutCheckRow checked={checked} onChange={setChecked} />
      </GameUiContext>
    );
  }
  await withKeys(<Harness />);
  await userEvent.tab();
  const checkbox = page.getByRole("checkbox", { name: en.shortcuts.singleKeys });
  await expect.element(checkbox).toHaveFocus();
  const element = checkbox.element();
  const expectHighlight = (symbol: string) => {
    const visible = [...element.querySelectorAll("img")].filter((image) => image.checkVisibility());
    expect(visible).toHaveLength(1);
    expect(visible[0]?.src).toContain(symbol);
  };
  expectHighlight("checkOn");
  await userEvent.keyboard(" ");
  await expect.element(checkbox).not.toBeChecked();
  expectHighlight("checkOff");
});
