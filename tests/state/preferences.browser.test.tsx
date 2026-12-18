import { RegistryContext, useAtom, useAtomValue } from "@effect/atom-react";
import { Schema } from "effect";
import { Atom, AtomRegistry } from "effect/reactivity";
import { beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { RegionId } from "../../src/data/schema.ts";
import { browserLocale } from "../../src/i18n/locales.ts";
import { defaultLocale, locales } from "../../src/i18n/settings.ts";
import { followPlayerAtom } from "../../src/saves/save-view.ts";
import { saveChoiceAtom } from "../../src/saves/save-store.ts";
import * as preferences from "../../src/state/preferences.ts";
import {
  filtersAtom,
  groupPinsAtom,
  interiorsOnMapAtom,
  lastViewAtom,
  localeAtom,
  spoilersAtom,
} from "../../src/state/preferences.ts";

const FIXTURE = Schema.decodeSync(RegionId)("fixture-land");
const OTHER = Schema.decodeSync(RegionId)("other-land");
const HIDE_BUFFS = "hide buffs";
const MOVE = "move";

function Panel() {
  const [filters, setFilters] = useAtom(filtersAtom);
  const [view, setView] = useAtom(lastViewAtom(FIXTURE));
  const other = useAtomValue(lastViewAtom(OTHER));
  const locale = useAtomValue(localeAtom);
  const spoilers = useAtomValue(spoilersAtom);
  const lines = [
    `hidden: ${filters.hiddenCategories.join(",")} / ${filters.hiddenExpansions.join(",")}`,
    `view: ${view === undefined ? "none" : `${view.x},${view.y},${view.res}`}`,
    `other view: ${other === undefined ? "none" : "some"}`,
    `locale: ${locale}`,
    `spoilers: ${spoilers.length}`,
  ];
  return (
    <div>
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
      <button
        onClick={() =>
          setFilters({ ...filters, hiddenCategories: [...filters.hiddenCategories, "buffs"] })
        }
      >
        {HIDE_BUFFS}
      </button>
      <button onClick={() => setView({ x: 12.5, y: -3, res: 2 })}>{MOVE}</button>
    </div>
  );
}
const mount = () =>
  render(
    <RegistryContext.Provider value={AtomRegistry.make()}>
      <Panel />
    </RegistryContext.Provider>,
  );

beforeEach(() => {
  localStorage.clear();
});

test("only hidden places start filtered out and filter changes survive reopening the map", async () => {
  const first = await mount();
  await expect.element(page.getByText("hidden: hidden /", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: HIDE_BUFFS }).click();
  const changed = page.getByText("hidden: hidden,buffs /", { exact: true });
  await expect.element(changed).toBeVisible();
  await first.unmount();
  await mount();
  await expect.element(changed).toBeVisible();
});

test("a stored value that fails its schema, or is not JSON, falls back to the default", async () => {
  localStorage.setItem(
    "atlas.filters",
    JSON.stringify({ hiddenCategories: "all", hiddenExpansions: [] }),
  );
  localStorage.setItem("atlas.view.fixture-land", "{not json");
  localStorage.setItem("atlas.locale", JSON.stringify(7));
  localStorage.setItem("atlas.spoilers", JSON.stringify({ quest: 1 }));
  await mount();
  await expect.element(page.getByText("hidden: hidden /")).toBeVisible();
  await expect.element(page.getByText("view: none")).toBeVisible();
  await expect.element(page.getByText(`locale: ${browserLocale()}`)).toBeVisible();
  await expect.element(page.getByText("spoilers: 0")).toBeVisible();
});

test("an expansion that does not exist makes the whole stored filter invalid", async () => {
  localStorage.setItem(
    "atlas.filters",
    JSON.stringify({ hiddenCategories: ["general"], hiddenExpansions: ["thronebreaker"] }),
  );
  await mount();
  await expect.element(page.getByText("hidden: hidden /")).toBeVisible();
});

test("the last view is kept for each region on its own", async () => {
  const first = await mount();
  await expect.element(page.getByText("view: none")).toBeVisible();
  await page.getByRole("button", { name: MOVE }).click();
  await expect.element(page.getByText("view: 12.5,-3,2")).toBeVisible();
  await expect.element(page.getByText("other view: none")).toBeVisible();
  await first.unmount();
  await mount();
  await expect.element(page.getByText("view: 12.5,-3,2")).toBeVisible();
  await expect.element(page.getByText("other view: none")).toBeVisible();
});

test("a view stored with the retired layer still reads as the view", async () => {
  localStorage.setItem(
    "atlas.view.fixture-land",
    JSON.stringify({ x: 1, y: 2, res: 4, layer: "outdoor" }),
  );
  await mount();
  await expect.element(page.getByText("view: 1,2,4")).toBeVisible();
});

test("a stored locale the atlas does not ship reads as the browser's first language", async () => {
  localStorage.setItem("atlas.locale", JSON.stringify("pl"));
  await mount();
  await expect.element(page.getByText(`locale: ${browserLocale()}`)).toBeVisible();
});

test("stored values with the right shape are read", async () => {
  const shipped = locales.at(-1) ?? defaultLocale;
  localStorage.setItem("atlas.locale", JSON.stringify(shipped));
  localStorage.setItem("atlas.spoilers", JSON.stringify(["q1", "q2"]));
  localStorage.setItem(
    "atlas.filters",
    JSON.stringify({ hiddenCategories: [], hiddenExpansions: ["blood-and-wine"] }),
  );
  await mount();
  await expect.element(page.getByText(`locale: ${shipped}`)).toBeVisible();
  await expect.element(page.getByText("spoilers: 2")).toBeVisible();
  await expect.element(page.getByText("hidden: / blood-and-wine")).toBeVisible();
});

// Atom.kvs stored a default on its first read, so a later change of default never reached a
// returning visitor (docs/ui.md 6.17).
test("reading every stored preference writes nothing; a change writes only its own key", async () => {
  const registry = AtomRegistry.make();
  const atoms: Array<Atom.Atom<unknown>> = [
    ...Object.values(preferences).flatMap((value: unknown) => (Atom.isAtom(value) ? [value] : [])),
    lastViewAtom(FIXTURE),
    saveChoiceAtom,
    followPlayerAtom,
  ];
  const unsubscribe = atoms.map((atom) => registry.subscribe(atom, () => {}));
  for (const atom of atoms) registry.get(atom);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(Object.keys(localStorage)).toEqual([]);
  expect(registry.get(interiorsOnMapAtom)).toBe(false);
  expect(registry.get(groupPinsAtom)).toBe(false);
  registry.set(groupPinsAtom, true);
  expect(registry.get(groupPinsAtom)).toBe(true);
  expect(Object.keys(localStorage)).toEqual(["atlas.groupPins.2"]);
  expect(localStorage.getItem("atlas.groupPins.2")).toBe("true");
  for (const stop of unsubscribe) stop();
});
