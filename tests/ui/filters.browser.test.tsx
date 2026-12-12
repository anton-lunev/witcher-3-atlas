import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { Schema } from "effect";
import { AtomRegistry } from "effect/reactivity";
import { Suspense } from "react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import "../../src/i18n/i18n.ts";
import { LegendFile, StringsFile } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { countFeatures } from "../../src/map/filters.ts";
import { DEFAULT_FILTERS, filtersAtom } from "../../src/state/preferences.ts";
import { FilterRow, LegendIcon } from "../../src/ui/FilterRow.tsx";
import { MapFilters } from "../../src/ui/MapFilters.tsx";
import { expectHover, pinArtSet } from "../browser.ts";
import { feature } from "../builders.ts";
import { index } from "../quests/data.ts";
import { categoryFilter, HIDDEN, pinFilter, row, SHOWN, showing } from "../open-app.ts";

const FEATURES = [
  feature("a", "RoadSign"),
  feature("b", "Harbor"),
  feature("c", "Whetstone"),
  feature("d", "RoadSign"),
  feature("e", "Rift"),
  feature("f", "Entrance", 0, 0, { expansion: "hearts-of-stone" }),
];
// the legend names three categories; the strings hold two of those names
const LEGEND = Schema.decodeSync(LegendFile)({
  pinTypes: [
    { pinType: "RoadSign", nameStringId: "9000201" },
    { pinType: "Harbor" },
    { pinType: "Whetstone" },
    { pinType: "Entrance" },
    { pinType: "NoticeBoard" },
  ],
  categories: [
    { id: "general", nameStringId: "9000210" },
    { id: "exploration", nameStringId: "77" },
    { id: "buffs", nameStringId: "9000212" },
    { id: "other" },
    { id: "hidden" },
  ],
});
const STRINGS = Schema.decodeSync(StringsFile)({
  locale: "en",
  strings: { "9000201": "Signpost", "9000210": "Common places", "9000212": "Workshops" },
});

function Harness({
  named,
  features = FEATURES,
  catalogPinTypes,
}: {
  named: boolean;
  features?: typeof FEATURES;
  catalogPinTypes?: ReadonlyArray<string>;
}) {
  const filters = useAtomValue(filtersAtom);
  return (
    <MapFilters
      legend={named ? LEGEND : undefined}
      strings={named ? STRINGS : undefined}
      counts={countFeatures(features, filters)}
      art={undefined}
      quests={index}
      {...(catalogPinTypes === undefined ? {} : { catalogPinTypes })}
    />
  );
}
const mount = (named = true, extra: Omit<Parameters<typeof Harness>[0], "named"> = {}) =>
  render(
    <Suspense fallback={null}>
      <RegistryContext.Provider value={AtomRegistry.make()}>
        <Harness named={named} {...extra} />
      </RegistryContext.Provider>
    </Suspense>,
  );
const stored = (): unknown => JSON.parse(localStorage.getItem("atlas.filters") ?? "null");

beforeEach(() => {
  localStorage.clear();
});

afterEach(async () => {
  await page.viewport(414, 896);
});

const signpost = () => pinFilter("Signpost", "RoadSign");
const harbor = () => pinFilter("Harbor", "Harbor");
const rift = () => pinFilter("Rift", "Rift");
const whetstone = () => pinFilter("Whetstone", "Whetstone");
const general = () => categoryFilter("Common places", "general");
const action = (name: string) => page.getByRole("button", { name, exact: true });
const menuItem = (name: string) => page.getByRole("menuitem", { name, exact: true });
const choose = async (name: string) => {
  await action(en.filters.actions).click();
  await menuItem(name).click();
};
const contract = () => action(en.quests.legendType.contract);

test("regional pin rows show localized names and counts, even when a type is hidden", async () => {
  await mount();
  await expect.element(showing(5, 6)).toBeVisible();
  await expect.element(general()).toHaveAttribute(...SHOWN);
  await expect.element(categoryFilter("Workshops", "buffs")).toHaveAttribute(...SHOWN);
  await expect.element(signpost()).toHaveAccessibleDescription("0 of 2 found");
  await expect.element(harbor()).toHaveAccessibleDescription("0 of 1 found");
  await expect.element(rift()).toHaveAttribute(...HIDDEN);
  await expect.element(rift()).toHaveAccessibleDescription("0 of 1 found");
  await expect.element(pinFilter("Notice Board", "NoticeBoard")).not.toBeInTheDocument();
  await expect.element(categoryFilter(en.filters.category.other, "other")).not.toBeInTheDocument();
  await expect.element(row(en.filters.expansion.base)).toHaveAttribute(...SHOWN);
  await expect.element(row(en.filters.expansion.heartsOfStone)).toHaveAttribute(...SHOWN);
  await expect.element(row(en.filters.expansion.bloodAndWine)).not.toBeInTheDocument();
  expect(document.querySelectorAll("button[aria-pressed]")).toHaveLength(15);
  expect([...document.querySelectorAll("h3")].map((header) => header.textContent)).toEqual([
    "Common places",
    en.filters.category.exploration,
    "Workshops",
    en.filters.category.hidden,
    en.filters.expansions,
    en.quests.typeFilter,
  ]);

  const label = (element: Element) =>
    getComputedStyle(element.querySelector("[data-part=label]")!).color;
  expect(label(rift().element())).not.toBe(label(signpost().element()));
});

test("each legend group is one Tab stop, the arrow keys move inside it, and it remembers its row", async () => {
  await page.viewport(1280, 800);
  await mount();
  const groupOf = (element: Element | null) => element?.closest('[role="toolbar"]');
  const generalGroup = groupOf(general().element());
  expect(generalGroup?.getAttribute("aria-orientation")).toBe("vertical");
  general().element().focus();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(signpost()).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(harbor()).toHaveFocus();
  await userEvent.keyboard("{Tab}");
  expect(groupOf(document.activeElement)).not.toBe(generalGroup);
  expect(groupOf(document.activeElement)).toBeTruthy();
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  await expect.element(harbor()).toHaveFocus();
  // one stop per group: the legend's Tab order holds each toolbar once
  const stops = [...document.querySelectorAll<HTMLElement>('[role="toolbar"] [tabindex="0"]')];
  expect(stops.map(groupOf)).toEqual([...document.querySelectorAll('[role="toolbar"]')]);
});

test("a legend row without a game name shows the atlas's translated name", async () => {
  const legend = Schema.decodeSync(LegendFile)({
    pinTypes: [{ pinType: "HollowTree" }, { pinType: "Beehive", nameStringId: "9000204" }],
    categories: [{ id: "other" }],
  });
  const strings = Schema.decodeSync(StringsFile)({
    locale: "en",
    strings: { "9000204": "Honeycomb" },
  });
  await render(
    <RegistryContext.Provider value={AtomRegistry.make()}>
      <MapFilters
        legend={legend}
        strings={strings}
        counts={countFeatures(
          [feature("a", "HollowTree"), feature("b", "Beehive")],
          DEFAULT_FILTERS,
        )}
        art={undefined}
      />
    </RegistryContext.Provider>,
  );
  await expect.element(pinFilter(en.pin.hollowTree, "HollowTree")).toBeVisible();
  await expect.element(pinFilter("Honeycomb", "Beehive")).toBeVisible();
});

test("a pin toggle preserves its siblings and a mixed category click shows the whole group", async () => {
  await mount();
  await signpost().click();
  await expect.element(signpost()).toHaveAttribute(...HIDDEN);
  await expect.element(harbor()).toHaveAttribute(...SHOWN);
  await expect.element(showing(3, 6)).toBeVisible();
  await expect.element(general()).toHaveAttribute("aria-pressed", "mixed");
  expect(stored()).toEqual({
    hiddenCategories: ["hidden"],
    hiddenExpansions: [],
    pinTypeOverrides: { RoadSign: false },
  });
  await general().click();
  await expect.element(showing(5, 6)).toBeVisible();
  await general().click();
  await expect.element(signpost()).toHaveAttribute(...HIDDEN);
  await expect.element(harbor()).toHaveAttribute(...HIDDEN);
  await expect.element(showing(2, 6)).toBeVisible();
  await expect.element(row(en.filters.expansion.base)).toHaveAttribute(...SHOWN);
});

test("a category header covers a catalogue row of its category, such as Notable containers", async () => {
  localStorage.setItem(
    "atlas.filters",
    JSON.stringify({ ...DEFAULT_FILTERS, pinTypeOverrides: { Container: false } }),
  );
  await mount(true, {
    features: [...FEATURES, feature("g", "HollowTree")],
    catalogPinTypes: ["Container"],
  });
  const other = () => categoryFilter(en.filters.category.other, "other");
  await expect.element(other()).toHaveAttribute("aria-pressed", "mixed");
  await other().click();
  await expect.element(other()).toHaveAttribute(...SHOWN);
  expect(stored()).toMatchObject({ hiddenCategories: ["hidden"], pinTypeOverrides: {} });
  await other().click();
  await expect.element(other()).toHaveAttribute(...HIDDEN);
});

test("hiding an expansion keeps its pin type in the list", async () => {
  await mount();
  const expansion = row(en.filters.expansion.heartsOfStone);
  await expansion.click();
  await expect.element(expansion).toHaveAttribute(...HIDDEN);
  await expect
    .element(pinFilter("Entrance", "Entrance"))
    .toHaveAccessibleDescription("0 of 1 found");
  await expect.element(showing(4, 6)).toBeVisible();
  expect(stored()).toEqual({ hiddenCategories: ["hidden"], hiddenExpansions: ["hearts-of-stone"] });
});

test("an older stored filter loads and individual pin and quest choices survive a new registry", async () => {
  const original = { hiddenCategories: ["buffs"], hiddenExpansions: ["hearts-of-stone"] };
  localStorage.setItem("atlas.filters", JSON.stringify(original));
  const first = await mount();
  await expect.element(whetstone()).toHaveAttribute(...HIDDEN);
  await expect.element(row(en.filters.expansion.heartsOfStone)).toHaveAttribute(...HIDDEN);
  await expect.element(contract()).toHaveAttribute(...SHOWN);
  await contract().click();
  await whetstone().click();
  await expect.poll(stored).toEqual({
    ...original,
    hiddenQuestTypes: ["contract"],
    pinTypeOverrides: { Whetstone: true },
  });
  await first.unmount();
  await mount();
  await expect.element(contract()).toHaveAttribute(...HIDDEN);
  await expect.element(whetstone()).toHaveAttribute(...SHOWN);
  await expect.element(row(en.filters.expansion.heartsOfStone)).toHaveAttribute(...HIDDEN);
});

test("the bulk actions reach the quest types, allow individual recovery, and Reset restores the defaults", async () => {
  await mount();
  await choose(en.filters.hideAll);
  await expect.element(showing(0, 6)).toBeVisible();
  // Hide all empties the map, quest starts included (docs/ui.md §6.5).
  await expect.element(contract()).toHaveAttribute(...HIDDEN);
  await signpost().click();
  await expect.element(showing(2, 6)).toBeVisible();
  await choose(en.filters.showAll);
  await expect.element(showing(6, 6)).toBeVisible();
  await expect.element(contract()).toHaveAttribute(...SHOWN);
  await contract().click();
  await choose(en.filters.reset);
  await expect.element(showing(5, 6)).toBeVisible();
  await expect.element(rift()).toHaveAttribute(...HIDDEN);
  await expect.element(contract()).toHaveAttribute(...SHOWN);
});

test("Hide counts removes badges and survives a new registry until Reset", async () => {
  const counts = menuItem(en.filters.hideCounts);
  const showCounts = menuItem(en.filters.showCounts);
  const first = await mount();
  await choose(en.filters.hideCounts);
  await action(en.filters.actions).click();
  await expect.element(showCounts).not.toHaveAttribute("aria-pressed");
  await expect.element(signpost()).not.toHaveAttribute("aria-description");
  expect(signpost().element().textContent).toBe("Signpost");
  await expect.element(action(en.filters.expansion.base)).toBeVisible();
  await first.unmount();
  await mount();
  await action(en.filters.actions).click();
  await expect.element(showCounts).toBeVisible();
  await menuItem(en.filters.reset).click();
  await action(en.filters.actions).click();
  await expect.element(counts).not.toHaveAttribute("aria-pressed");
  await expect.element(signpost()).toHaveAccessibleDescription("0 of 2 found");
});

test("without a legend, the regional types and catalog category names still work", async () => {
  await mount(false);
  await expect
    .element(pinFilter("Road Sign", "RoadSign"))
    .toHaveAccessibleDescription("0 of 2 found");
  await categoryFilter(en.filters.category.buffs, "buffs").click();
  await expect.element(whetstone()).toHaveAttribute(...HIDDEN);
});

test("the legend has two columns on desktop and a single column on phones", async () => {
  await page.viewport(1280, 900);
  await mount();
  const x = (element: Element) => element.getBoundingClientRect().left;
  expect(x(signpost().element())).toBeLessThan(x(harbor().element()));
  await page.viewport(390, 844);
  await expect.poll(() => x(signpost().element())).toBe(x(harbor().element()));
});

test("all the legend controls visibly respond to hover", async () => {
  await page.viewport(1280, 900);
  await mount();
  const groupPinsLabel = page.getByText(en.filters.groupPins, { exact: true }).element();
  const groupPinsRow = page.elementLocator(groupPinsLabel.parentElement!);
  await expectHover(groupPinsRow, { paint: "background" });
  for (const control of [
    action(en.filters.actions),
    general(),
    rift(),
    signpost(),
    harbor(),
    row(en.filters.expansion.heartsOfStone),
    contract(),
  ]) {
    await expectHover(control, { paint: "background" });
  }
});

test("on a phone a row centres its symbol in the same 28 px box as on a desktop (section 6.5)", async () => {
  await page.viewport(414, 896);
  const art = await pinArtSet(["Bed"]);
  const symbol = art.symbols.get("Bed");
  if (symbol === undefined) throw new Error("no symbol");
  await render(
    <FilterRow
      name="Lopsided"
      number={1}
      shown
      icon={<LegendIcon symbol={symbol} />}
      onToggle={() => undefined}
    />,
  );
  const image = page.getByRole("button").element().querySelector("img")!;
  const symbolBox = image.parentElement!.getBoundingClientRect();
  const iconBox = image.parentElement!.parentElement!.getBoundingClientRect();
  expect([symbolBox.width, symbolBox.height]).toEqual([28, 28]);
  expect(symbolBox.top + 14).toBeCloseTo(iconBox.top + iconBox.height / 2, 0);
  expect(getComputedStyle(image).transform).not.toBe("none");
});

test("the panel was compiled by React Compiler", () => {
  expect(MapFilters.toString()).toContain("$[");
});
