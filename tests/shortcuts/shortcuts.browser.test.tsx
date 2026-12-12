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
import { KeyHint, ShortcutCheckRow, ShortcutHelp } from "../../src/shortcuts/ShortcutHelp.tsx";
import { GameUiContext } from "../../src/ui/gameUi.tsx";
import { SearchBox } from "../../src/ui/SearchBox.tsx";
import { gameSymbols } from "../browser.ts";
import { Registrations, resetHotkeys } from "../hotkeys.tsx";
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
        <Registrations />
      </HotkeysProvider>
    </RegistryContext.Provider>,
  );

test("MapShortcuts registers each entry once, and an entry without a handler as disabled", async () => {
  await withKeys(<MapShortcuts handlers={{ ...ALL, floorDown: undefined, floorUp: undefined }} />);
  await expect
    .element(page.getByTestId("registrations"))
    .toHaveTextContent(
      "close:on,filters:on,floorDown:off,floorUp:off,help:on,markFound:on,nextPin:on,previousPin:on,quests:on,search:on,searchPalette:on,zoomIn:on,zoomOut:on",
    );
  await userEvent.keyboard("[[]");
  expect(calls).toEqual([]);
});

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

test("each key calls its handler", async () => {
  await withKeys(<MapShortcuts handlers={ALL} />);
  await userEvent.keyboard("/{Control>}k{/Control}{Escape}lf+-n{Shift>}n{/Shift}[[]?m");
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

/** Where an element's last line has its baseline: an empty inline block sits on it. */
function baseline(element: Element): number {
  const mark = document.createElement("span");
  mark.style.display = "inline-block";
  element.append(mark);
  const top = mark.getBoundingClientRect().top;
  mark.remove();
  return top;
}

test("a key hint keeps the cap 31.52 px tall and sets its letter and label where worldmap 214 sets them (section 4.4)", async () => {
  await withKeys(<KeyHint hotkey="/" label={en.shortcuts.search} />);
  await document.fonts.ready;
  const cap = document.querySelector("kbd");
  if (cap === null) throw new Error("no key cap");
  const letter = page.getByText("/").element();
  const label = page.getByText(en.shortcuts.search).element();
  const box = cap.getBoundingClientRect();
  expect(box.height).toBe(32);
  expect(label.getBoundingClientRect().left - box.right).toBe(7);
  expect(Math.abs(baseline(letter) - box.top - 22.88)).toBeLessThanOrEqual(2);
  expect(Math.abs(baseline(label) - box.top - 23.8)).toBeLessThanOrEqual(2);
});

/**
 * The declarations the stylesheet gives `element` under `@supports not (…)`: what a browser
 * without the condition's feature applies. Tailwind nests the condition inside the class's rule.
 */
function unsupportedStyle(element: Element): Record<string, string> {
  const found: Record<string, string> = {};
  const walk = (rules: CSSRuleList, selector: string | undefined, negated: boolean): void => {
    for (const rule of rules) {
      if (rule instanceof CSSStyleRule) {
        if (negated && selector === undefined && element.matches(rule.selectorText)) {
          for (const name of rule.style) found[name] = rule.style.getPropertyValue(name);
        }
        walk(rule.cssRules, rule.selectorText, negated);
      } else if (rule instanceof CSSSupportsRule) {
        walk(rule.cssRules, selector, negated || rule.conditionText.trim().startsWith("not"));
      } else if (rule instanceof CSSNestedDeclarations) {
        if (negated && selector !== undefined && element.matches(selector)) {
          for (const name of rule.style) found[name] = rule.style.getPropertyValue(name);
        }
      } else if (rule instanceof CSSGroupingRule) {
        walk(rule.cssRules, selector, negated);
      }
    }
  };
  for (const sheet of document.styleSheets) walk(sheet.cssRules, undefined, false);
  return found;
}

test("without text-box-trim the key cap stays 31.52 px tall and the letter and label keep their baselines (section 13)", async () => {
  await withKeys(<KeyHint hotkey="/" label={en.shortcuts.search} />);
  await document.fonts.ready;
  const cap = document.querySelector("kbd");
  if (cap === null) throw new Error("no key cap");
  const letter = page.getByText("/").element();
  const label = page.getByText(en.shortcuts.search).element();
  for (const element of [letter, label]) {
    if (!(element instanceof HTMLElement)) throw new Error("not an element");
    const fallback = unsupportedStyle(element);
    expect(Object.keys(fallback)).toEqual(["margin-top"]);
    element.style.setProperty("text-box", "normal");
    element.style.marginTop = fallback["margin-top"] ?? "";
  }
  const box = cap.getBoundingClientRect();
  expect(box.height).toBe(32);
  expect(Math.abs(baseline(letter) - box.top - 22.88)).toBeLessThanOrEqual(2);
  expect(Math.abs(baseline(label) - box.top - 23.8)).toBeLessThanOrEqual(2);
});

test("the check box row starts its label 24.9 px right of the check's centre, as overlay 406 does", async () => {
  await withKeys(<ShortcutCheckRow checked onChange={() => {}} />);
  const check = page.getByRole("checkbox").element().parentElement;
  const label = page.getByText(en.shortcuts.singleKeys).element();
  if (check === null) throw new Error("no check box");
  const box = check.getBoundingClientRect();
  expect(label.getBoundingClientRect().left - (box.left + box.width / 2)).toBe(25);
});

test("keyboard focus highlights the row alone while its checkbox art is loaded", async () => {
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
  const row = element.closest("label")!;
  expect(element.querySelector('[data-slot="checkbox-indicator"] img')).not.toBeNull();
  expect(getComputedStyle(element).outlineStyle).toBe("none");
  expect(getComputedStyle(row, "::after").visibility).toBe("visible");
  await userEvent.keyboard(" ");
  await expect.element(checkbox).not.toBeChecked();
  expect(element.querySelector('[data-slot="checkbox-indicator"] img')).toBeNull();
  expect(getComputedStyle(element).outlineStyle).toBe("none");
  expect(getComputedStyle(row, "::after").visibility).toBe("visible");
});

test("the components were compiled by React Compiler", () => {
  expect(ShortcutHelp.toString()).toContain("$[");
  expect(MapShortcuts.toString()).toContain("$[");
});
