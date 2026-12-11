import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import { Suspense } from "react";
import { beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import "../../src/i18n/i18n.ts";
import type { Feature } from "../../src/data/schema.ts";
import { countFeatures } from "../../src/map/filters.ts";
import type { PinArtSet } from "../../src/map/pin-art.ts";
import { LEGEND_SCALE, TWIPS_PER_PIXEL } from "../../src/map/pin-symbols.ts";
import { filtersAtom } from "../../src/state/preferences.ts";
import { MapFilters } from "../../src/ui/MapFilters.tsx";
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

function Harness(props: {
  readonly art: PinArtSet;
  readonly found?: (id: Feature["id"]) => boolean;
}) {
  const filters = useAtomValue(filtersAtom);
  return (
    // The 32 rem panel's content box: 512 px less its 8 px inset on each side.
    <div className="w-124">
      <MapFilters
        legend={undefined}
        strings={undefined}
        counts={countFeatures(FEATURES, filters, props.found)}
        art={props.art}
      />
    </div>
  );
}

const box = (element: Element) => element.getBoundingClientRect();
const middle = (element: Element) => box(element).top + box(element).height / 2;
const rows = (root: ParentNode = document) =>
  [...root.querySelectorAll('[data-part="label"]')].map((label) => {
    const row = label.closest("button")!;
    const [icon] = [...row.children].filter((child) => child.querySelector("img") !== null);
    const badge = row.lastElementChild === label ? undefined : row.lastElementChild!;
    return { row, label, icon, badge };
  });

// The middle of the caps: the baseline, read from an empty inline box, less half the cap height.
const capMiddle = (element: Element) => {
  const marker = document.createElement("span");
  marker.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
  element.prepend(marker);
  const baseline = box(marker).top;
  marker.remove();
  const style = getComputedStyle(document.documentElement);
  const cap = Number(style.getPropertyValue("--w3-cap"));
  return baseline - (cap * parseFloat(getComputedStyle(element).fontSize)) / 2;
};

let art: PinArtSet;

beforeEach(async () => {
  localStorage.clear();
  await page.viewport(1920, 1080);
  art = await pinArtSet(["RoadSign", "Harbor", "NoticeBoard", "Whetstone", "Rift", "Entrance"]);
  await render(
    <Suspense fallback={null}>
      <RegistryContext.Provider value={AtomRegistry.make()}>
        <Harness art={art} />
      </RegistryContext.Provider>
    </Suspense>,
  );
  await expect.poll(() => rows().length).toBeGreaterThan(5);
});

test("every single-line row has one height", () => {
  const heights = new Set(rows().map(({ row }) => box(row).height));
  expect([...heights]).toEqual([30]);
});

test("the badges share one width and, per column, one right edge", () => {
  const badges = rows().flatMap(({ badge }) => (badge === undefined ? [] : [badge]));
  expect(new Set(badges.map((badge) => box(badge).width)).size).toBe(1);
  const left = rows()[0]!.row;
  const columns = new Map<number, Element[]>();
  for (const badge of badges) {
    const key = box(badge.parentElement!).left;
    columns.set(key, [...(columns.get(key) ?? []), badge]);
  }
  expect(columns.size).toBe(2);
  for (const column of columns.values()) {
    expect(new Set(column.map((badge) => box(badge).right)).size).toBe(1);
    expect(box(column[0]!.parentElement!).right - box(column[0]!).right).toBe(
      parseFloat(getComputedStyle(left).paddingRight),
    );
  }
});

test("with a save's marks a badge reads 100 / 123, and its grid's badges widen together to fit it", async () => {
  // A save marks 100 of the 123 notice boards: the widest badge a 32 rem legend shows in practice.
  // FEATURES lists one road sign and 12 harbours before the notice boards.
  const marked = new Set(FEATURES.slice(13, 113).map(({ id }) => id));
  const view = await render(
    <Suspense fallback={null}>
      <RegistryContext.Provider value={AtomRegistry.make()}>
        <Harness art={art} found={(id) => marked.has(id)} />
      </RegistryContext.Provider>
    </Suspense>,
  );
  await expect.poll(() => rows(view.container).length).toBeGreaterThan(5);
  const general = rows(view.container).slice(0, 3);
  expect(general.map(({ badge }) => badge!.firstElementChild!.textContent)).toContain("100 / 123");
  const widths = new Set(general.map(({ badge }) => box(badge!).width));
  expect(widths.size).toBe(1);
  for (const { row, badge } of general) {
    const text = badge!.firstElementChild!;
    expect(box(text).width).toBeLessThanOrEqual(box(badge!).width - 2);
    expect(box(row).right - box(badge!).right).toBe(parseFloat(getComputedStyle(row).paddingRight));
    expect(capMiddle(text)).toBeCloseTo(middle(row), 0);
  }
  await view.unmount();
});

test("the label's caps, the icon box and the badge's caps share the row's middle", () => {
  for (const { row, label, icon, badge } of rows()) {
    const centre = middle(row);
    expect(capMiddle(label)).toBeCloseTo(centre, 0);
    if (icon !== undefined) expect(middle(icon)).toBeCloseTo(centre, 0);
    if (badge !== undefined) {
      expect(middle(badge)).toBeCloseTo(centre, 0);
      expect(capMiddle(badge.firstElementChild!)).toBeCloseTo(centre, 0);
    }
  }
});

test("a symbol is centred in its icon box by its bounds", () => {
  const symbols = [...art.symbols.values()];
  for (const { icon } of rows()) {
    if (icon === undefined) continue;
    const symbolBox = icon.firstElementChild!;
    const picture = symbolBox.querySelector("img")!;
    expect(middle(symbolBox)).toBeCloseTo(middle(icon), 0);
    expect(box(symbolBox).width).toBe(28);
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
});

test("a header's text is inset as far as the rows' icons and icon-less labels", () => {
  const headers = [...document.querySelectorAll('[role="toolbar"] > :first-child')];
  expect(headers.length).toBeGreaterThan(1);
  const insets = new Set<number>();
  for (const header of headers) {
    const text = header.querySelector("span") ?? header;
    const range = document.createRange();
    range.selectNodeContents(text);
    insets.add(Math.round(range.getBoundingClientRect().left - box(header).left));
  }
  for (const { row, label, icon } of rows()) {
    const range = document.createRange();
    range.selectNodeContents(label);
    const start = icon === undefined ? range.getBoundingClientRect().left : box(icon).left;
    insets.add(Math.round(start - box(row).left));
  }
  expect([...insets]).toHaveLength(1);
});

test("a header has the same room above and below it", () => {
  const groups = [...document.querySelectorAll('[role="toolbar"]')];
  for (const [index, group] of groups.entries()) {
    if (index === 0) continue;
    const header = group.firstElementChild!;
    const above = box(header).top - box(groups[index - 1]!).bottom;
    const below = box(header.nextElementSibling!).top - box(header).bottom;
    expect(above).toBe(below);
  }
});

test("an odd grid's empty cell is a row band as tall as a row", () => {
  const grid = rows()[0]!.row.parentElement!;
  expect(grid.children).toHaveLength(3);
  const filler = getComputedStyle(grid, "::after");
  const band = getComputedStyle(rows()[0]!.row);
  expect(filler.content).not.toBe("none");
  expect(filler.backgroundColor).toBe(band.backgroundColor);
  const lastRow = grid.lastElementChild!;
  // The filler takes the cell beside the last row, so the grid is no taller than its rows.
  expect(box(grid).bottom).toBe(box(lastRow).bottom);
});
