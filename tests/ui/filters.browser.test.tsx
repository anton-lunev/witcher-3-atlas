import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { Schema } from "effect";
import { AtomRegistry } from "effect/reactivity";
import { Suspense } from "react";
import { beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import "../../src/i18n/i18n.ts";
import { LegendFile, PinSymbol, StringsFile } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { countFeatures } from "../../src/map/filters.ts";
import { filtersAtom } from "../../src/state/preferences.ts";
import { FilterRow, LegendIcon } from "../../src/ui/FilterRow.tsx";
import { MapFilters } from "../../src/ui/MapFilters.tsx";
import { feature } from "../builders.ts";
import { HIDDEN, row, SHOWN, showing } from "../open-app.ts";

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
  pinTypes: [],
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
  strings: { "9000210": "Common places", "9000212": "Workshops" },
});

function Harness({ named }: { named: boolean }) {
  const filters = useAtomValue(filtersAtom);
  return (
    <MapFilters
      legend={named ? LEGEND : undefined}
      strings={named ? STRINGS : undefined}
      counts={countFeatures(FEATURES, filters)}
      art={undefined}
    />
  );
}
const mount = (named = true) =>
  render(
    <Suspense fallback={null}>
      <RegistryContext.Provider value={AtomRegistry.make()}>
        <Harness named={named} />
      </RegistryContext.Provider>
    </Suspense>,
  );
const stored = (): unknown => JSON.parse(localStorage.getItem("atlas.filters") ?? "null");

beforeEach(() => {
  localStorage.clear();
});

test("each category and expansion has a row with its name and count, and the hidden category starts hidden", async () => {
  await mount();
  await expect.element(showing(5, 6)).toBeVisible();
  await expect.element(page.getByRole("group", { name: en.filters.categories })).toBeVisible();
  await expect
    .element(page.getByRole("group", { name: en.filters.expansions }))
    .toBeInTheDocument();
  // the game's name where the legend and the strings have one, the catalog's otherwise
  await expect.element(row("Common places", 3)).toHaveAttribute(...SHOWN);
  await expect.element(row(en.filters.category.exploration, 1)).toHaveAttribute(...SHOWN);
  await expect.element(row("Workshops", 1)).toHaveAttribute(...SHOWN);
  await expect.element(row(en.filters.category.other, 0)).toHaveAttribute(...SHOWN);
  await expect.element(row(en.filters.category.hidden, 1)).toHaveAttribute(...HIDDEN);
  await expect.element(row(en.filters.expansion.base, 4)).toHaveAttribute(...SHOWN);
  await expect.element(row(en.filters.expansion.heartsOfStone, 1)).toHaveAttribute(...SHOWN);
  await expect.element(row(en.filters.expansion.bloodAndWine, 0)).toHaveAttribute(...SHOWN);
  expect(document.querySelectorAll("button[aria-pressed]")).toHaveLength(12);
});

test("a hidden row's label is #bf1f1f, a shown one's is not (section 6.5)", async () => {
  await mount();
  const label = (name: string, number: number) =>
    getComputedStyle(row(name, number).element().querySelector("[data-part=label]")!).color;
  await expect.element(row(en.filters.category.hidden, 1)).toBeInTheDocument();
  expect(label(en.filters.category.hidden, 1)).toBe("rgb(191, 31, 31)");
  expect(label("Common places", 3)).not.toBe("rgb(191, 31, 31)");
});

test("hiding a category is stored and changes the summary and the expansion counts", async () => {
  await mount();
  await row("Common places", 3).click();
  await expect.element(row("Common places", 3)).toHaveAttribute(...HIDDEN);
  await expect.element(showing(2, 6)).toBeVisible();
  await expect.element(row(en.filters.expansion.base, 1)).toHaveAttribute(...SHOWN);
  expect(stored()).toEqual({ hiddenCategories: ["hidden", "general"], hiddenExpansions: [] });
  await row(en.filters.category.hidden, 1).click();
  await expect.element(showing(3, 6)).toBeVisible();
  await expect.element(row(en.filters.expansion.base, 2)).toHaveAttribute(...SHOWN);
  expect(stored()).toEqual({ hiddenCategories: ["general"], hiddenExpansions: [] });
});

test("hiding an expansion is stored and changes the category counts", async () => {
  await mount();
  await row(en.filters.expansion.heartsOfStone, 1).click();
  await expect.element(row(en.filters.expansion.heartsOfStone, 1)).toHaveAttribute(...HIDDEN);
  await expect.element(row(en.filters.category.exploration, 0)).toHaveAttribute(...SHOWN);
  await expect.element(showing(4, 6)).toBeVisible();
  expect(stored()).toEqual({ hiddenCategories: ["hidden"], hiddenExpansions: ["hearts-of-stone"] });
});

test("the choice survives a remount with a new registry", async () => {
  const first = await mount();
  await row("Workshops", 1).click();
  await expect.element(row("Workshops", 1)).toHaveAttribute(...HIDDEN);
  await first.unmount();
  await mount();
  await expect.element(row("Workshops", 1)).toHaveAttribute(...HIDDEN);
  await expect.element(showing(4, 6)).toBeVisible();
});

test("a stored filter without quest types loads and a hidden type survives a remount", async () => {
  const original = { hiddenCategories: ["buffs"], hiddenExpansions: ["hearts-of-stone"] };
  localStorage.setItem("atlas.filters", JSON.stringify(original));
  const contract = page
    .getByRole("group", { name: en.quests.typeFilter })
    .getByRole("button", { name: en.quests.legendType.contract });
  const first = await mount();
  await expect.element(row("Workshops", 1)).toHaveAttribute(...HIDDEN);
  await expect.element(row(en.filters.expansion.heartsOfStone, 1)).toHaveAttribute(...HIDDEN);
  await expect.element(contract).toHaveAttribute(...SHOWN);
  await contract.click();
  await expect.poll(stored).toEqual({ ...original, hiddenQuestTypes: ["contract"] });
  await first.unmount();
  await mount();
  await expect.element(contract).toHaveAttribute(...HIDDEN);
  await expect.element(row("Workshops", 1)).toHaveAttribute(...HIDDEN);
  await expect.element(row(en.filters.expansion.heartsOfStone, 1)).toHaveAttribute(...HIDDEN);
});

test("without the legend the catalog's names are used, and a click on the label toggles the row", async () => {
  await mount(false);
  await expect.element(row(en.filters.category.general, 3)).toHaveAttribute(...SHOWN);
  await page.getByText(en.filters.category.buffs, { exact: true }).click();
  await expect.element(row(en.filters.category.buffs, 1)).toHaveAttribute(...HIDDEN);
});

// Ten rows, six in view: the first (the categories' header) at the bottom, four above the view.
test("the arrows show while there are rows to scroll to, and a click scrolls one row", async () => {
  await mount();
  const up = page.getByRole("button", { name: en.filters.scrollUp });
  const down = page.getByRole("button", { name: en.filters.scrollDown });
  await expect.element(up).toBeInTheDocument();
  await expect.element(down).not.toBeInTheDocument();
  const list = row("Common places", 3).element().closest(".overflow-y-auto")!;
  await up.click();
  await expect.poll(() => list.scrollTop).toBe(-35);
  await expect.element(down).toBeInTheDocument();
  await down.click();
  await expect.poll(() => list.scrollTop).toBe(0);
  await expect.element(down).not.toBeInTheDocument();
});

test("Tab to a row above the view scrolls it into view", async () => {
  await mount();
  const base = row(en.filters.expansion.base, 4);
  const list = base.element().closest(".overflow-y-auto")!;
  const inView = (element: Element): boolean => {
    const box = element.getBoundingClientRect();
    const view = list.getBoundingClientRect();
    return box.top >= view.top - 0.5 && box.bottom <= view.bottom + 0.5;
  };
  expect(inView(base.element())).toBe(false);
  row(en.filters.category.hidden, 1).element().focus();
  await userEvent.tab();
  await expect.element(base).toHaveFocus();
  await expect.poll(() => inView(base.element())).toBe(true);
  await expect
    .element(page.getByRole("button", { name: en.filters.scrollDown }))
    .toBeInTheDocument();
});

test("a row puts its symbol's origin where the game puts it, not its box's centre (section 6.5)", async () => {
  // A symbol reaching 100 twips left and 200 up of its origin and 300 right and 100 down: at ×1.8
  // its origin is at (19.85, 18.35) in the row, its canvas the whole pixels round it.
  const symbol = Schema.decodeSync(PinSymbol)({
    id: "Bed",
    frame: 0,
    viewBox: [-100, -200, 400, 300],
    layers: [
      { _tag: "Fill", d: "M-100 -200L300 -200L300 100L-100 100Z", paint: { colour: "#ffffff" } },
    ],
  });
  const art = { symbols: new Map([[symbol.id, symbol]]), images: new Map(), glow: undefined };
  await render(
    <FilterRow
      name="Lopsided"
      number={1}
      shown
      icon={<LegendIcon symbol={symbol} art={art} />}
      onToggle={() => undefined}
    />,
  );
  const canvas = page.getByRole("button").element().querySelector("canvas");
  expect([
    canvas?.style.left,
    canvas?.style.top,
    canvas?.style.width,
    canvas?.style.height,
  ]).toEqual(["10px", "0px", "37px", "28px"]);
});

test("the panel was compiled by React Compiler", () => {
  expect(MapFilters.toString()).toContain("$[");
});
