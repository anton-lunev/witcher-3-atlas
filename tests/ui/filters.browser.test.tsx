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
import { FilterSection } from "../../src/ui/FilterSection.tsx";
import { MapFilters } from "../../src/ui/MapFilters.tsx";
import { expectHover, fill } from "../browser.ts";
import { feature } from "../builders.ts";
import { transitionsDone } from "../contrast/paint.ts";
import { index } from "../quests/data.ts";
import { categoryFilter, HIDDEN, openView, pinFilter, row, SHOWN, showing } from "../open-app.ts";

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

function Harness({ named, features = FEATURES }: { named: boolean; features?: typeof FEATURES }) {
  const filters = useAtomValue(filtersAtom);
  return (
    <MapFilters
      legend={named ? LEGEND : undefined}
      strings={named ? STRINGS : undefined}
      counts={countFeatures(features, filters)}
      art={undefined}
      quests={index}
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
const general = () => categoryFilter(en.filters.group.travel, "general");
const action = (name: string) => page.getByRole("button", { name, exact: true });
// A command of the View popover, which stays open after it as after a check row; Escape closes it.
const choose = async (name: string) => {
  await openView();
  await action(name).click();
  await userEvent.keyboard("{Escape}");
  await expect.element(action(name)).not.toBeInTheDocument();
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
  // Eleven rows and the six groups' eyes.
  expect(document.querySelectorAll("button[aria-pressed]")).toHaveLength(17);
  expect(
    [...document.querySelectorAll('[role="toolbar"]')].map((group) =>
      group.getAttribute("aria-label"),
    ),
  ).toEqual([
    en.filters.group.travel,
    en.filters.category.exploration,
    en.quests.typeFilter,
    en.filters.expansions,
    "Workshops",
    en.filters.category.hidden,
  ]);
  // A group's heading reads its name alone, without the controls inside it.
  await expect
    .element(page.getByRole("heading", { level: 3, name: en.filters.group.travel, exact: true }))
    .toBeVisible();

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

test("a hidden pin type stays hidden on reopening until its mixed category is shown", async () => {
  const first = await mount();
  await signpost().click();
  await expect.element(signpost()).toHaveAttribute(...HIDDEN);
  await expect.element(harbor()).toHaveAttribute(...SHOWN);
  await expect.element(showing(3, 6)).toBeVisible();
  await expect.element(general()).toHaveAttribute("aria-pressed", "mixed");
  await first.unmount();
  await mount();
  await expect.element(signpost()).toHaveAttribute(...HIDDEN);
  await expect.element(harbor()).toHaveAttribute(...SHOWN);
  await expect.element(general()).toHaveAttribute("aria-pressed", "mixed");
  await general().click();
  await expect.element(showing(5, 6)).toBeVisible();
  await general().click();
  await expect.element(signpost()).toHaveAttribute(...HIDDEN);
  await expect.element(harbor()).toHaveAttribute(...HIDDEN);
  await expect.element(showing(2, 6)).toBeVisible();
  await expect.element(row(en.filters.expansion.base)).toHaveAttribute(...SHOWN);
});

test("Wild loot's eye covers the loot rows taken from their game category", async () => {
  const fixture = { features: [...FEATURES, feature("g", "HollowTree")] };
  const first = await mount(true, fixture);
  const loot = () => categoryFilter(en.filters.group.loot, "loot");
  const hollow = () => pinFilter(en.pin.hollowTree, "HollowTree");
  await expect.element(loot()).toHaveAttribute(...SHOWN);
  await expect.element(hollow()).toHaveAttribute(...SHOWN);
  await loot().click();
  await expect.element(loot()).toHaveAttribute(...HIDDEN);
  await expect.element(hollow()).toHaveAttribute(...HIDDEN);
  await first.unmount();
  await mount(true, fixture);
  await expect.element(hollow()).toHaveAttribute(...HIDDEN);
  await loot().click();
  await expect.element(hollow()).toHaveAttribute(...SHOWN);
});

test("a group folds from its header and stays folded in a new registry", async () => {
  const fold = () =>
    page.getByRole("button", {
      name: fill(en.filters.groupRows, { name: en.filters.group.travel }),
      exact: true,
    });
  const first = await mount();
  await expect.element(fold()).toHaveAttribute("aria-expanded", "true");
  await fold().click();
  await expect.element(fold()).toHaveAttribute("aria-expanded", "false");
  await expect.element(signpost()).not.toBeInTheDocument();
  // The eye still works on a folded group.
  await general().click();
  await expect.element(showing(2, 6)).toBeVisible();
  expect(JSON.parse(localStorage.getItem("atlas.collapsedFilterGroups") ?? "[]")).toContain(
    "general",
  );
  await first.unmount();
  await mount();
  await expect.element(fold()).toHaveAttribute("aria-expanded", "false");
  await fold().click();
  await expect.element(signpost()).toHaveAttribute(...HIDDEN);
});

test("hiding an expansion persists and keeps its pin type in the list", async () => {
  const first = await mount();
  const expansion = row(en.filters.expansion.heartsOfStone);
  await expansion.click();
  await expect.element(expansion).toHaveAttribute(...HIDDEN);
  await expect
    .element(pinFilter("Entrance", "Entrance"))
    .toHaveAccessibleDescription("0 of 1 found");
  await expect.element(showing(4, 6)).toBeVisible();
  await first.unmount();
  await mount();
  await expect.element(expansion).toHaveAttribute(...HIDDEN);
  await expect.element(showing(4, 6)).toBeVisible();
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

test("Hide counts removes the counts and survives a new registry until Reset", async () => {
  const hideCounts = () => page.getByRole("checkbox", { name: en.filters.hideCounts });
  const first = await mount();
  await action(en.filters.viewOptions).click();
  await hideCounts().click();
  await expect.element(hideCounts()).toBeChecked();
  await expect.element(signpost()).not.toHaveAttribute("aria-description");
  expect(signpost().element().querySelector("[data-part=label]")?.textContent).toBe("Signpost");
  await expect.element(action(en.filters.expansion.base)).toBeVisible();
  await first.unmount();
  await mount();
  await action(en.filters.viewOptions).click();
  await expect.element(hideCounts()).toBeChecked();
  await choose(en.filters.reset);
  await expect.element(signpost()).toHaveAccessibleDescription("0 of 2 found");
  await action(en.filters.viewOptions).click();
  await expect.element(hideCounts()).not.toBeChecked();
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

test("View, its rows and the groups visibly respond to hover", async () => {
  await page.viewport(1280, 900);
  await mount();
  await action(en.filters.viewOptions).click();
  const groupPinsLabel = page.getByText(en.filters.groupPins, { exact: true }).element();
  const groupPinsRow = page.elementLocator(groupPinsLabel.parentElement!);
  await expectHover(groupPinsRow, { paint: "background" });
  await expectHover(action(en.filters.showAll), { paint: "background" });
  // The open dropdown lies over the first group's eye.
  await userEvent.keyboard("{Escape}");
  for (const control of [
    action(en.filters.viewOptions),
    page.getByRole("button", {
      name: fill(en.filters.groupRows, { name: en.filters.group.travel }),
      exact: true,
    }),
    general(),
  ]) {
    await expectHover(control, { paint: "background" });
  }
});

test("legend pin, expansion and quest filters visibly respond to hover", async () => {
  await page.viewport(1280, 900);
  await mount();
  for (const control of [
    rift(),
    signpost(),
    harbor(),
    row(en.filters.expansion.heartsOfStone),
    contract(),
  ]) {
    await expectHover(control, { paint: "background" });
  }
});

test("Other leaves merchant filters in other regions and Wild loot unchanged", async () => {
  localStorage.setItem(
    "atlas.filters",
    JSON.stringify({ ...DEFAULT_FILTERS, pinTypeOverrides: { Blacksmith: false } }),
  );
  await mount(true, { features: [...FEATURES, feature("g", "Bed"), feature("h", "Corpse")] });
  await categoryFilter(en.filters.category.other, "other").click();
  const saved = JSON.parse(localStorage.getItem("atlas.filters")!);
  expect(saved.hiddenCategories).toContain("other");
  expect(saved.pinTypeOverrides).toMatchObject({
    Blacksmith: false,
    Archmaster: true,
    Corpse: true,
  });
});

// Toolbar toggles stay focusable when disabled, so :disabled never matches them.
test.each([false, "mixed", true] as const)(
  "a disabled group eye keeps its disabled colour (shown %s)",
  async (shown) => {
    await render(
      <RegistryContext.Provider value={AtomRegistry.make()}>
        <FilterSection id="probe" name="Probe" shown={shown} onShownChange={() => {}} disabled>
          <p>row</p>
        </FilterSection>
        <span data-testid="disabled-ink" className="text-w3-disabled">
          ink
        </span>
      </RegistryContext.Provider>,
    );
    const eye = categoryFilter("Probe", "probe");
    await expect.element(eye).toHaveAttribute("aria-disabled", "true");
    const ink = getComputedStyle(page.getByTestId("disabled-ink").element()).color;
    const button = eye.element();
    const icon = button.querySelector("svg")!;
    expect(getComputedStyle(icon).color).toBe(ink);
    expect(getComputedStyle(button).cursor).toBe("default");
    const background = getComputedStyle(button).backgroundColor;
    await eye.hover();
    await transitionsDone(button);
    expect(getComputedStyle(icon).color).toBe(ink);
    expect(getComputedStyle(button).backgroundColor).toBe(background);
  },
);
