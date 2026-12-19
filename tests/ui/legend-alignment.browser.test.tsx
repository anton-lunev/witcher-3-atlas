import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import { Schema } from "effect";
import { Suspense } from "react";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import { type Feature, LegendFile, StringsFile } from "../../src/data/schema.ts";
import i18n from "../../src/i18n/i18n.ts";
import { countFeatures } from "../../src/map/filters.ts";
import type { PinArtSet } from "../../src/map/pin-art.ts";
import { LEGEND_SCALE, TWIPS_PER_PIXEL } from "../../src/map/pin-symbols.ts";
import { filtersAtom } from "../../src/state/preferences.ts";
import { PANEL_SCROLL } from "../../src/ui/classes.ts";
import { CompletionMeter } from "../../src/ui/CompletionMeter.tsx";
import { FilterGrid, FilterRow } from "../../src/ui/FilterRow.tsx";
import { MapFilters } from "../../src/ui/MapFilters.tsx";
import { capsOffset } from "./caps.ts";
import { pinArtSet } from "../browser.ts";
import { feature } from "../builders.ts";

// Three General rows (an odd count, so the grid ends with an empty cell), totals of one to three
// digits, and an expansion row without an icon (docs/ui.md section 6.5).
const FEATURES = [
  feature("a", "RoadSign"),
  ...Array.from({ length: 12 }, (_, index) => feature(`b${index}`, "Harbor")),
  ...Array.from({ length: 123 }, (_, index) => feature(`n${index}`, "NoticeBoard")),
  feature("c", "Whetstone"),
  feature("d", "Rift"),
  feature("f", "Entrance", 0, 0, { expansion: "hearts-of-stone" }),
];

// A name that wraps in the narrowest legend: the long Russian wording the game gives some pin types.
const LONG_NAME =
  "Очень длинное название вида отметки, которое переносится на вторую и третью строки списка";
const LONG_LEGEND = Schema.decodeSync(LegendFile)({
  pinTypes: [{ pinType: "Harbor", nameStringId: "9500001" }],
  categories: [],
});
const LONG_STRINGS = Schema.decodeSync(StringsFile)({
  locale: "ru",
  strings: { "9500001": LONG_NAME },
});

const SETUPS = [
  { width: 1920, height: 1080, locale: "en", desktop: true, rowHeight: 30 },
  { width: 1440, height: 900, locale: "en", desktop: true, rowHeight: 30 },
  { width: 1024, height: 600, locale: "en", desktop: true, rowHeight: 30 },
  { width: 414, height: 896, locale: "en", desktop: false, rowHeight: 35 },
  { width: 390, height: 844, locale: "en", desktop: false, rowHeight: 35 },
  { width: 390, height: 844, locale: "ru", desktop: false, rowHeight: 35 },
] as const;
type Setup = (typeof SETUPS)[number];

// The panel's own width: the left panel's token (32 rem from 2xl, as the region page sets it) and
// its scroller's padding on a desktop, and the window less the 10 px gutters on a phone (section 9.4).
function Harness(props: {
  readonly art: PinArtSet;
  readonly desktop: boolean;
  readonly longName: boolean;
  readonly found?: ((id: Feature["id"]) => boolean) | undefined;
}) {
  const filters = useAtomValue(filtersAtom);
  return (
    <div
      className={
        props.desktop
          ? "w-(--spacing-w3-legend-wide) 2xl:[--spacing-w3-legend-wide:--spacing(128)]"
          : "w-[calc(100vw-2*--spacing(2.5))]"
      }
    >
      <div className={props.desktop ? PANEL_SCROLL : ""}>
        <MapFilters
          legend={props.longName ? LONG_LEGEND : undefined}
          strings={props.longName ? LONG_STRINGS : undefined}
          counts={countFeatures(FEATURES, filters, props.found)}
          art={props.art}
          summary={
            <CompletionMeter label="Region completion" caption="Completion" found={3} total={140} />
          }
        />
      </div>
    </div>
  );
}

const box = (element: Element) => element.getBoundingClientRect();
const middle = (element: Element) => box(element).top + box(element).height / 2;
// The row's gap, between a count and the state column after it.
const gap = (row: Element) => parseFloat(getComputedStyle(row).columnGap);
const rows = () =>
  [...document.querySelectorAll('[data-part="label"]')].map((label) => {
    const row = label.closest("button")!;
    const [icon] = [...row.children].filter((child) => child.querySelector("img") !== null);
    const count = label.nextElementSibling?.matches('[data-part="state"]')
      ? undefined
      : label.nextElementSibling!;
    const state = row.querySelector('[data-part="state"]')!;
    return { row, label, icon, count, state };
  });
const headers = () =>
  [...document.querySelectorAll("[data-group] > h3")].map((header) => {
    const buttons = header.querySelectorAll("button");
    const [trigger, eye] = [buttons[0]!, buttons[1]!];
    const [arrow, name, count] = [...trigger.children] as [Element, Element, Element | undefined];
    return { header, trigger, eye, arrow, name, count };
  });

let art: PinArtSet;

afterEach(async () => {
  await i18n.changeLanguage("en");
});

const renderLegend = async (setup: Setup, found?: (id: Feature["id"]) => boolean) => {
  await render(
    <Suspense fallback={null}>
      <RegistryContext.Provider value={AtomRegistry.make()}>
        <Harness art={art} desktop={setup.desktop} longName={setup.locale === "ru"} found={found} />
      </RegistryContext.Provider>
    </Suspense>,
  );
  await expect.poll(() => rows().length).toBeGreaterThan(5);
  await document.fonts.ready;
  return rows();
};

// A label of more than one line: the row grows and the label's box, not its first line, is centred.
const lines = (label: Element) => {
  const range = document.createRange();
  range.selectNodeContents(label);
  return new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size;
};

describe.each(SETUPS)("legend rows at $width px in $locale", (setup) => {
  beforeEach(async () => {
    localStorage.clear();
    await page.viewport(setup.width, setup.height);
    await i18n.changeLanguage(setup.locale);
    art = await pinArtSet(["RoadSign", "Harbor", "NoticeBoard", "Whetstone", "Rift", "Entrance"]);
  });

  test("the grid fills the panel and every count ends on its column's state column", async () => {
    const entries = await renderLegend(setup);
    const left = entries[0]!.row;
    const grid = left.parentElement!;
    expect(box(grid).width).toBe(
      setup.desktop ? (setup.width >= 1536 ? 512 : 448) - 16 : setup.width - 20,
    );
    const columns = new Map<number, typeof entries>();
    for (const entry of entries) {
      const key = box(entry.row).left;
      columns.set(key, [...(columns.get(key) ?? []), entry]);
    }
    expect(columns.size).toBe(setup.desktop ? 2 : 1);
    for (const column of columns.values()) {
      const ends = column.flatMap(({ count }) => (count === undefined ? [] : [box(count).right]));
      expect(Math.max(...ends) - Math.min(...ends)).toBeLessThanOrEqual(0.5);
      for (const { row, count, state } of column) {
        expect(box(row).right - box(state).right).toBeCloseTo(0, 1);
        if (count !== undefined)
          expect(box(state).left - box(count).right).toBeCloseTo(gap(row), 1);
      }
    }
    // Every header's count and eye stand over the last column's counts and marks.
    const last = [...columns.values()].at(-1)!;
    const end = box(last.find(({ count }) => count !== undefined)!.count!).right;
    for (const { count, eye } of headers()) {
      if (count !== undefined) expect(box(count).right).toBeCloseTo(end, 0);
      expect(box(eye).width).toBe(box(last[0]!.state).width);
      expect(box(eye).right).toBeCloseTo(box(last[0]!.state).right, 1);
    }
    if (!setup.desktop) return;
    expect(grid.children).toHaveLength(3);
    const filler = getComputedStyle(grid, "::after");
    const band = getComputedStyle(left);
    expect(filler.content).not.toBe("none");
    expect(filler.backgroundColor).toBe(band.backgroundColor);
    const lastRow = grid.lastElementChild!;
    // The filler takes the cell beside the last row, so the grid is no taller than its rows.
    expect(box(grid).bottom).toBe(box(lastRow).bottom);
  });

  test("with a save's marks a count reads 100 / 123 and still ends on the state column", async () => {
    // A save marks 100 of the 123 notice boards: the widest count a 32 rem legend shows in practice.
    // FEATURES lists one road sign and 12 harbours before the notice boards.
    const marked = new Set(FEATURES.slice(13, 113).map(({ id }) => id));
    const general = (await renderLegend(setup, (id) => marked.has(id))).slice(0, 3);
    expect(general.map(({ count }) => count!.textContent)).toContain("100 / 123");
    for (const { row, count, state } of general) {
      expect(box(state).left - box(count!).right).toBeCloseTo(gap(row), 1);
      expect(capsOffset(row, count!)).toBeCloseTo(0, 0);
    }
  });

  test("rows grow for wrapped text and centre their labels, counts, marks and symbols", async () => {
    const symbols = [...art.symbols.values()];
    const entries = await renderLegend(setup);
    expect(entries.filter(({ icon }) => icon !== undefined)).toHaveLength(symbols.length);
    const single = new Set<number>();
    let wrapped = false;
    for (const { row, label, icon, count, state } of entries) {
      const centre = middle(row);
      if (lines(label) === 1) {
        single.add(box(row).height);
        expect(capsOffset(row, label)).toBeCloseTo(0, 0);
      } else {
        wrapped = true;
        expect(box(row).height).toBeGreaterThan(setup.rowHeight);
        expect(middle(label)).toBeCloseTo(centre, 0);
      }
      expect(middle(state.firstElementChild!)).toBeCloseTo(centre, 0);
      if (count !== undefined) expect(capsOffset(row, count)).toBeCloseTo(0, 0);
      if (icon === undefined) continue;
      expect(middle(icon)).toBeCloseTo(centre, 0);
      const symbolBox = icon.firstElementChild!;
      const picture = symbolBox.querySelector("img")!;
      expect(middle(symbolBox)).toBeCloseTo(middle(icon), 0);
      expect([box(symbolBox).width, box(symbolBox).height]).toEqual([28, 28]);
      const symbol = symbols.find(({ legend }) => picture.src.endsWith(legend.files[0]))!;
      const [x, y, width, height] = symbol.viewBox;
      const perTwip = LEGEND_SCALE / TWIPS_PER_PIXEL;
      const scale = box(picture).height / symbol.legend.height;
      // The bounds' middle, in the picture's pixels, lands on the box's middle.
      const centreX =
        box(picture).left + (symbol.legend.anchor[0] + (x + width / 2) * perTwip) * scale;
      const centreY =
        box(picture).top + (symbol.legend.anchor[1] + (y + height / 2) * perTwip) * scale;
      expect(centreX).toBeCloseTo(box(symbolBox).left + box(symbolBox).width / 2, 0);
      expect(centreY).toBeCloseTo(middle(symbolBox), 0);
      expect(Math.max(width, height) * perTwip * scale).toBeLessThanOrEqual(26);
    }
    expect([...single]).toEqual([setup.rowHeight]);
    expect(wrapped).toBe(setup.locale === "ru");
  });

  test("a group header's arrow, name and count line up with its rows' icon, label and count", async () => {
    const entries = await renderLegend(setup);
    const iconRow = entries.find(({ icon }) => icon !== undefined)!;
    const labelStart = (label: Element) => {
      const range = document.createRange();
      range.selectNodeContents(label);
      return range.getBoundingClientRect().left;
    };
    const all = headers();
    expect(all.length).toBeGreaterThan(2);
    for (const { header, trigger, arrow, name, count } of all) {
      expect(box(header).height).toBe(setup.rowHeight + 1);
      expect(box(arrow).left - box(header).left).toBeCloseTo(
        box(iconRow.icon!).left - box(iconRow.row).left,
        1,
      );
      expect(box(arrow).width).toBe(box(iconRow.icon!).width);
      expect(labelStart(name) - box(header).left).toBeCloseTo(
        labelStart(iconRow.label) - box(iconRow.row).left,
        0,
      );
      expect(Math.abs(capsOffset(trigger, name)!)).toBeLessThanOrEqual(0.5);
      if (count !== undefined)
        expect(Math.abs(capsOffset(trigger, count)!)).toBeLessThanOrEqual(0.5);
    }
    // A group stands 4 px below the one before; its rows 4 px below its header's rule.
    const groups = [...document.querySelectorAll("[data-group]")];
    for (const [index, group] of groups.entries()) {
      const header = group.querySelector("h3")!;
      const rowsBox = header.nextElementSibling!;
      expect(box(rowsBox.firstElementChild!).top - box(header).bottom).toBeCloseTo(4, 1);
      if (index > 0) expect(box(header).top - box(groups[index - 1]!).bottom).toBeCloseTo(4, 1);
    }
  });

  test("the top row's completion and View share a middle, and the row ends on the rows' edge", async () => {
    const entries = await renderLegend(setup);
    const view = page
      .getByRole("button", { name: i18n.t("filters.viewOptions"), exact: true })
      .element();
    const meter = page.getByRole("meter").element();
    const grid = entries[0]!.row.parentElement!;
    expect(Math.abs(middle(view) - middle(meter))).toBeLessThanOrEqual(0.5);
    // On a phone the language button follows View (docs/ui.md section 6.3).
    const end = view.parentElement!.lastElementChild!;
    expect(end === view).toBe(setup.desktop);
    expect(box(end).right).toBeCloseTo(box(grid).right, 1);
    expect(middle(end)).toBeCloseTo(middle(view), 1);
    expect(box(view).left - box(meter).right).toBeCloseTo(6, 1);
    // No touch here, so 40 px on a phone too; touch makes it 44 (tests/ui/spacing-scale).
    expect(box(view).height).toBe(40);
    expect(Math.abs(capsOffset(view)!)).toBeLessThanOrEqual(0.5);
  });

  test("View opens the tool popover under its end, check rows then commands on one label column", async () => {
    await renderLegend(setup);
    const trigger = page.getByRole("button", { name: i18n.t("filters.viewOptions"), exact: true });
    await trigger.click();
    const panel = page.getByRole("dialog", { name: i18n.t("filters.viewOptions") });
    await expect.element(panel).toBeVisible();
    const view = box(trigger.element());
    const rect = box(panel.element());
    if (setup.desktop) {
      expect(Math.abs(rect.left - box(trigger.element().parentElement!).left)).toBeLessThanOrEqual(
        0.5,
      );
    }
    expect(Math.abs(rect.right - view.right)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(rect.top - view.bottom - 4)).toBeLessThanOrEqual(0.5);
    const checks = [...panel.element().querySelectorAll("label")];
    const commands = [...panel.element().querySelectorAll("button:not([role=checkbox])")];
    expect(commands.map((command) => command.textContent)).toEqual([
      i18n.t("filters.showAll"),
      i18n.t("filters.hideAll"),
      i18n.t("filters.reset"),
    ]);
    const rows = [...checks, ...commands].map(box);
    for (const row of rows) {
      expect(row.height).toBe(40);
      expect(Math.abs(row.left - rect.left - 8)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(rect.right - row.right - 8)).toBeLessThanOrEqual(0.5);
    }
    expect(Math.abs(rows[0]!.top - rect.top - 8)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(rect.bottom - rows.at(-1)!.bottom - 8)).toBeLessThanOrEqual(0.5);
    // 6 px between rows; the rule between the two kinds takes 6 px on each side and its 1 px.
    for (const [index, row] of rows.entries()) {
      if (index === 0) continue;
      const gap = index === checks.length ? 13 : 6;
      expect(Math.abs(row.top - rows[index - 1]!.bottom - gap)).toBeLessThanOrEqual(0.5);
    }
    const text = (row: Element) => box(row.querySelector("span.pt-px")!).left;
    for (const command of commands) {
      expect(Math.abs(text(command) - text(checks[0]!))).toBeLessThanOrEqual(0.5);
    }
  });
});

test("narrow desktop legend keeps herb names intact and clear of their counts", async () => {
  await page.viewport(1280, 720);
  const names = ["Mandrake root", "Lemmingbrush", "White myrtle", "Путешественник"];
  await render(
    <div className="w-(--spacing-w3-legend-wide)">
      <div className={PANEL_SCROLL}>
        <FilterGrid>
          {names.map((name) => (
            <FilterRow
              key={name}
              name={name}
              icon={null}
              number={123}
              found={0}
              shown
              onToggle={() => {}}
            />
          ))}
        </FilterGrid>
      </div>
    </div>,
  );
  await document.fonts.ready;
  const entries = rows();
  expect(entries).toHaveLength(names.length);
  const first = entries[0]!.row;
  const grid = first.parentElement!;
  expect(box(first).width * 2 + gap(grid)).toBe(box(grid).width);
  expect(box(entries.at(-1)!.row).width).toBe(box(grid).width);
  expect(box(grid).bottom).toBe(box(entries.at(-1)!.row).bottom);
  for (const { label, count } of entries) {
    expect.soft(lines(label), label.textContent).toBe(1);
    expect.soft(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
    expect.soft(box(label).right).toBeLessThanOrEqual(box(count!).left);
  }
});
