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
        />
      </div>
    </div>
  );
}

const box = (element: Element) => element.getBoundingClientRect();
const middle = (element: Element) => box(element).top + box(element).height / 2;
const rows = () =>
  [...document.querySelectorAll('[data-part="label"]')].map((label) => {
    const row = label.closest("button")!;
    const [icon] = [...row.children].filter((child) => child.querySelector("img") !== null);
    const badge = row.lastElementChild === label ? undefined : row.lastElementChild!;
    return { row, label, icon, badge };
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

  test("the grid fills the panel with equal-width badges aligned to each column’s right edge", async () => {
    const entries = await renderLegend(setup);
    const left = entries[0]!.row;
    const grid = left.parentElement!;
    expect(box(grid).width).toBe(setup.desktop ? 512 - 16 : setup.width - 20);
    const badges = entries.flatMap(({ badge }) => (badge === undefined ? [] : [badge]));
    expect(new Set(badges.map((badge) => box(badge).width)).size).toBe(1);
    const columns = new Map<number, Element[]>();
    for (const badge of badges) {
      const key = box(badge.parentElement!).left;
      columns.set(key, [...(columns.get(key) ?? []), badge]);
    }
    expect(columns.size).toBe(setup.desktop ? 2 : 1);
    for (const column of columns.values()) {
      expect(new Set(column.map((badge) => box(badge).right)).size).toBe(1);
      expect(box(column[0]!.parentElement!).right - box(column[0]!).right).toBe(
        parseFloat(getComputedStyle(left).paddingRight),
      );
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

  test("with a save's marks a badge reads 100 / 123, and its grid's badges widen together to fit it", async () => {
    // A save marks 100 of the 123 notice boards: the widest badge a 32 rem legend shows in practice.
    // FEATURES lists one road sign and 12 harbours before the notice boards.
    const marked = new Set(FEATURES.slice(13, 113).map(({ id }) => id));
    const general = (await renderLegend(setup, (id) => marked.has(id))).slice(0, 3);
    expect(general.map(({ badge }) => badge!.firstElementChild!.textContent)).toContain(
      "100 / 123",
    );
    const widths = new Set(general.map(({ badge }) => box(badge!).width));
    expect(widths.size).toBe(1);
    for (const { row, badge } of general) {
      const text = badge!.firstElementChild!;
      expect(box(text).width).toBeLessThanOrEqual(box(badge!).width - 2);
      expect(box(row).right - box(badge!).right).toBe(
        parseFloat(getComputedStyle(row).paddingRight),
      );
      expect(capsOffset(row, text)).toBeCloseTo(0, 0);
    }
  });

  test("rows grow for wrapped text and centre their labels, badges and symbols", async () => {
    const symbols = [...art.symbols.values()];
    const entries = await renderLegend(setup);
    expect(entries.filter(({ icon }) => icon !== undefined)).toHaveLength(symbols.length);
    const single = new Set<number>();
    let wrapped = false;
    for (const { row, label, icon, badge } of entries) {
      const centre = middle(row);
      if (lines(label) === 1) {
        single.add(box(row).height);
        expect(capsOffset(row, label)).toBeCloseTo(0, 0);
      } else {
        wrapped = true;
        expect(box(row).height).toBeGreaterThan(setup.rowHeight);
        expect(middle(label)).toBeCloseTo(centre, 0);
      }
      if (badge !== undefined) {
        expect(middle(badge)).toBeCloseTo(centre, 0);
        expect(capsOffset(row, badge.firstElementChild!)).toBeCloseTo(0, 0);
      }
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

  test("headers align with row content and have equal space above and below", async () => {
    const entries = await renderLegend(setup);
    const headers = [...document.querySelectorAll('[role="toolbar"] > :first-child')];
    expect(headers.length).toBeGreaterThan(1);
    const insets: Array<number> = [];
    for (const header of headers) {
      const text = header.querySelector("span") ?? header;
      const range = document.createRange();
      range.selectNodeContents(text);
      insets.push(range.getBoundingClientRect().left - box(header).left);
    }
    for (const { row, label, icon } of entries) {
      const range = document.createRange();
      range.selectNodeContents(label);
      const start = icon === undefined ? range.getBoundingClientRect().left : box(icon).left;
      insets.push(start - box(row).left);
    }
    expect(Math.max(...insets) - Math.min(...insets)).toBeLessThanOrEqual(0.5);
    const groups = [...document.querySelectorAll('[role="toolbar"]')];
    for (const [index, group] of groups.entries()) {
      if (index === 0) continue;
      const header = group.firstElementChild!;
      const above = box(header).top - box(groups[index - 1]!).bottom;
      const below = box(header.nextElementSibling!).top - box(header).bottom;
      expect(above).toBe(below);
    }
  });
});
