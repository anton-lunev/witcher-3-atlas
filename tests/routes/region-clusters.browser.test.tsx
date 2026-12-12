/// <reference types="@vitest/browser-playwright" />
import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import "../../src/index.css";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { CLUSTER_CARD_ROWS, cardPosition } from "../../src/map/ClusterCard.tsx";
import { CLUSTER_CARD_GRACE_MS } from "../../src/map/MapInteractions.tsx";
import { FAN_SPACING } from "../../src/map/features.ts";
import { HOVER_DELAY_MS } from "../../src/map/selection.ts";
import { fill, layerOf, manifestOf, quiet, recordImages, serve, wait } from "../browser.ts";
import { featureJson as pin } from "../builders.ts";
import { card, map, openApp, restoreUrl, saveUrl, showing } from "../open-app.ts";
import { resultOption } from "../search-box.tsx";

// The artwork's 8 and 4 m per pixel let the view range from 8 down to 2; clusters split from 4
// (twice the finest view), so they form only between 4 and 8, where 40 px span 160 to 320 m.
// Ten pins 20 m apart from (-200, -200) form one cluster, and 10 px apart at 2 m per pixel no stack;
// at (200, 200) two pins share one spot.
const ROW = ["PlayerStash", "Whetstone", "NoticeBoard"] as const;
const FEATURES = [
  ...Array.from({ length: 10 }, (_, index) =>
    pin(`west_${index}`, ROW[index % 3]!, -200 + 20 * index, -200),
  ),
  pin("fixture_crossing", "PlayerStash", 200, 200, { nameStringId: "9000001" }),
  pin("crossing_board", "NoticeBoard", 200, 200),
];
const CROSSING = "fixture-land/PlayerStash/fixture_crossing";
const BOARD = "fixture-land/NoticeBoard/crossing_board";
const FILES: Readonly<Record<string, unknown>> = {
  "/atlas.json": {
    schemaVersion: 1,
    gameBuild: "0.0.0.1",
    regions: [
      {
        id: "fixture-land",
        manifest: "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json",
        nameStringIds: ["9000000"],
      },
    ],
    locales: [{ tag: "en", table: "en", strings: "data/strings/en.cccccccccccccccc.json" }],
    coverage: "data/coverage.dddddddddddddddd.json",
    legend: "data/legend.eeeeeeeeeeeeeeee.json",
  },
  "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": manifestOf("fixture-land", [
    layerOf("regional"),
    layerOf("outdoor"),
  ]),
  "/data/regions/fixture-land/features.0000000000000000.json": {
    region: "fixture-land",
    features: FEATURES,
  },
  "/data/legend.eeeeeeeeeeeeeeee.json": {
    pinTypes: [
      { pinType: "Whetstone", nameStringId: "9000202" },
      { pinType: "NoticeBoard", nameStringId: "9000203" },
      { pinType: "PlayerStash", nameStringId: "9000201" },
    ],
    categories: [
      { id: "general" },
      { id: "exploration" },
      { id: "buffs" },
      { id: "other" },
      { id: "hidden" },
    ],
  },
  "/data/strings/en.cccccccccccccccc.json": {
    locale: "en",
    strings: {
      "9000000": "Fixture Land",
      "9000001": "Fixture Crossing",
      "9000201": "Stash",
      "9000202": "Grindstone",
      "9000203": "Notice board",
    },
  },
};

beforeEach(async () => {
  saveUrl();
  localStorage.clear();
  // These tests start from the open legend; below 1440 px a first visit opens it closed (docs/ui.md 9.2).
  localStorage.setItem("atlas.legendOpen", "true");
  await page.viewport(1280, 800);
  serve(FILES);
  recordImages();
});
afterEach(async () => {
  restoreUrl();
  await page.viewport(414, 896);
});

const sel = (): string | null => new URLSearchParams(location.search).get("sel");
const cluster = (count: number) =>
  page.getByRole("region", { name: fill(en.map.cluster.label_other, { formatted: count }) });
const row = (name: string) => fill(en.map.cluster.row, { name });
const groupPins = () => page.getByRole("checkbox", { name: en.filters.groupPins });

/** Opens the region centred on (0, 0) at `res` and waits for the pins. */
const open = async (res: number) => {
  await openApp(`/fixture-land?x=0&y=0&res=${res}`);
  await expect.element(showing(12, 12)).toBeVisible();
  await quiet();
};
/** The position inside the map element of a world point, with the view centred on (0, 0). */
const at = (x: number, y: number, res: number) => {
  const { width, height } = map().element().getBoundingClientRect();
  return { position: { x: Math.round(width / 2 + x / res), y: Math.round(height / 2 - y / res) } };
};

test("hovering a cluster shows a card of its pins by type, capped, and choosing one selects it", async () => {
  await open(8);
  await userEvent.hover(map(), at(-110, -200, 8));
  const shown = cluster(10);
  await expect.element(shown).toBeVisible();
  const names = shown
    .getByRole("button", { name: /\(map pin\)$/ })
    .elements()
    .map((button) => button.textContent);
  // Grindstone, then Notice board, then Stash; repeated names are numbered
  expect(names).toEqual([
    "Grindstone 1",
    "Grindstone 2",
    "Grindstone 3",
    "Notice board 1",
    "Notice board 2",
    "Notice board 3",
    "Stash 1",
    "Stash 2",
  ]);
  expect(names).toHaveLength(CLUSTER_CARD_ROWS);
  await expect
    .element(shown.getByText(fill(en.map.cluster.more_other, { formatted: 2 })))
    .toBeVisible();
  // the pointer moves onto the card, which stays, and a row selects its pin
  await userEvent.hover(shown.getByRole("button", { name: row("Grindstone 1") }));
  await wait(CLUSTER_CARD_GRACE_MS + 100);
  await shown.getByRole("button", { name: row("Grindstone 1") }).click();
  await expect.poll(sel).toBe("fixture-land/Whetstone/west_1");
  await expect.element(shown).not.toBeInTheDocument();
  await expect.element(card().getByRole("heading", { name: "Grindstone" })).toBeVisible();
});

test("a click on a cluster opens its card in place, and a chosen pin zooms in no further than the finest artwork", async () => {
  await open(8);
  await userEvent.click(map(), at(-110, -200, 8));
  const shown = cluster(10);
  await expect.element(shown).toBeVisible();
  expect(new URLSearchParams(location.search).get("res")).toBe("8");
  expect(sel()).toBeNull();
  // 20 m apart, the pins part only at 0.5 m per px; the finest artwork, 4 m per px, caps the zoom
  await shown.getByRole("button", { name: row("Notice board 1") }).click();
  await expect.poll(sel).toBe("fixture-land/NoticeBoard/west_2");
  await expect.poll(() => new URLSearchParams(location.search).get("res")).toBe("4");
});

test("the card waits for the hover delay and leaves after the grace once the pointer goes", async () => {
  await open(8);
  await userEvent.hover(map(), at(-110, -200, 8));
  await wait(HOVER_DELAY_MS / 2);
  expect(cluster(10).elements()).toHaveLength(0);
  await expect.element(cluster(10)).toBeVisible();
  await userEvent.hover(map(), at(0, 1800, 8));
  await expect.element(cluster(10)).not.toBeInTheDocument();
  expect(sel()).toBeNull();
});

test("a click on pins at one spot opens their card at the deepest zoom, and it stays", async () => {
  await open(2);
  await userEvent.click(map(), at(200, 200, 2));
  const shown = cluster(2);
  await expect.element(shown).toBeVisible();
  await userEvent.hover(map(), at(0, 0, 2));
  await wait(CLUSTER_CARD_GRACE_MS + 100);
  await expect.element(shown).toBeVisible();
  expect(sel()).toBeNull();
  await shown.getByRole("button", { name: row("Notice board") }).click();
  await expect.poll(sel).toBe(BOARD);
  expect(new URLSearchParams(location.search).get("res")).toBe("2");
});

test("at the deepest zoom pins near each other are drawn alone: hovering one shows no card", async () => {
  await open(2);
  await userEvent.hover(map(), at(-180, -200, 2));
  await wait(HOVER_DELAY_MS + 150);
  expect(page.getByRole("region", { name: /places here/ }).elements()).toHaveLength(0);
});

test("Group nearby pins, on by default, turns grouping off and is remembered", async () => {
  await open(8);
  await expect.element(groupPins()).toBeChecked();
  await groupPins().click();
  await expect.element(groupPins()).not.toBeChecked();
  expect(localStorage.getItem("atlas.groupPins")).toBe("false");
  // the ten pins are drawn alone, and the two at one spot too: a click selects one of them
  await userEvent.hover(map(), at(-110, -200, 8));
  await wait(HOVER_DELAY_MS + 150);
  expect(page.getByRole("region", { name: /places here/ }).elements()).toHaveLength(0);
  await userEvent.click(map(), at(200, 200, 8));
  await expect.poll(sel).toBeOneOf([CROSSING, BOARD]);
  await groupPins().click();
  await expect.element(groupPins()).toBeChecked();
  expect(localStorage.getItem("atlas.groupPins")).toBe("true");
});

test("with grouping off, at the place-name zoom the two pins at one spot stand apart, each clickable", async () => {
  localStorage.setItem("atlas.groupPins", "false");
  await openApp("/fixture-land?x=200&y=200&res=1");
  await expect.element(showing(12, 12)).toBeVisible();
  await quiet();
  const { width, height } = map().element().getBoundingClientRect();
  const side = (right: number) => ({
    position: { x: Math.round(width / 2 + right), y: Math.round(height / 2) },
  });
  // A ring of two, FAN_SPACING apart: the crossing, first in the data, on the left.
  await userEvent.click(map(), side(-FAN_SPACING / 2));
  await expect.poll(sel).toBe(CROSSING);
  await userEvent.click(map(), side(FAN_SPACING / 2));
  await expect.poll(sel).toBe(BOARD);
});

test("Escape closes only the card, with the focus on the map or in the card", async () => {
  const west = "fixture-land/PlayerStash/west_0";
  await openApp(`/fixture-land?x=0&y=0&res=2&sel=${west}`);
  await expect.element(showing(12, 12)).toBeVisible();
  await quiet();
  const shown = cluster(2);
  await userEvent.click(map(), at(200, 200, 2));
  await expect.element(shown).toBeVisible();
  expect(document.activeElement).toBe(map().element());
  map()
    .element()
    .dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", isComposing: true, bubbles: true }),
    );
  await expect.element(shown).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(shown).not.toBeInTheDocument();
  expect(sel()).toBe(west);
  // A second click on the same spot within 250 ms is the second half of a double click.
  await wait(300);
  await userEvent.click(map(), at(200, 200, 2));
  await expect.element(shown).toBeVisible();
  shown
    .getByRole("button", { name: row("Notice board") })
    .element()
    .focus();
  await userEvent.keyboard("{Escape}");
  await expect.element(shown).not.toBeInTheDocument();
  expect(sel()).toBe(west);
  expect(document.activeElement).toBe(map().element());
  // with no card open, Escape clears the selection as before
  await userEvent.keyboard("{Escape}");
  await expect.poll(sel).toBeNull();
});

test("a hover card closes when the map moves", async () => {
  await open(8);
  await userEvent.hover(map(), at(-110, -200, 8));
  await expect.element(cluster(10)).toBeVisible();
  await userEvent.hover(cluster(10).getByRole("button", { name: row("Grindstone 1") }));
  map().element().focus();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(cluster(10)).not.toBeInTheDocument();
});

test("with a card open, Escape in the search field goes to the field first", async () => {
  await open(2);
  const shown = cluster(2);
  await userEvent.click(map(), at(200, 200, 2));
  await expect.element(shown).toBeVisible();
  const search = page.getByRole("combobox", { name: en.search.label });
  await search.fill("fixture");
  await expect.element(resultOption("Fixture Crossing")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(resultOption("Fixture Crossing")).not.toBeInTheDocument();
  await expect.element(shown).toBeVisible();
});

test("Tab moves from the map into the card, Escape takes the focus back, and Enter chooses a row", async () => {
  await open(2);
  const shown = cluster(2);
  await userEvent.click(map(), at(200, 200, 2));
  await expect.element(shown).toBeVisible();
  expect(document.activeElement).toBe(map().element());
  await userEvent.keyboard("{Tab}");
  expect(document.activeElement).toBe(
    shown.getByRole("button", { name: row("Notice board") }).element(),
  );
  await userEvent.keyboard("{Escape}");
  await expect.element(shown).not.toBeInTheDocument();
  expect(document.activeElement).toBe(map().element());
  await wait(300);
  await userEvent.click(map(), at(200, 200, 2));
  await expect.element(shown).toBeVisible();
  await userEvent.keyboard("{Tab}");
  await userEvent.keyboard("{Enter}");
  await expect.poll(sel).toBe(BOARD);
  await expect.element(shown).not.toBeInTheDocument();
  expect(document.activeElement).toBe(map().element());
});

test("a hover card that holds the focus stays when the pointer leaves, until Escape", async () => {
  await open(8);
  await userEvent.hover(map(), at(-110, -200, 8));
  const shown = cluster(10);
  await expect.element(shown).toBeVisible();
  shown
    .getByRole("button", { name: row("Grindstone 1") })
    .element()
    .focus();
  await userEvent.hover(map(), at(0, 1800, 8));
  await wait(CLUSTER_CARD_GRACE_MS + 100);
  await expect.element(shown).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(shown).not.toBeInTheDocument();
  expect(document.activeElement).toBe(map().element());
});

test("near the map's right edge the card flips to the point's left and stays inside", async () => {
  await page.viewport(900, 600);
  const { router } = await openApp("/fixture-land?x=-256&y=0&res=2");
  await expect.element(map()).toBeVisible();
  await quiet();
  // The spot of two pins at (200, 200) moves to 228 px right of the map's centre and near its top.
  const area = map().element().getBoundingClientRect();
  const y = 200 - (area.height / 2 - 30) * 2;
  await router.navigate({
    to: "/$region",
    params: { region: "fixture-land" },
    search: (prev) => ({ ...prev, y }),
    replace: true,
  });
  await expect.poll(() => new URLSearchParams(location.search).get("y")).not.toBe("0");
  await quiet();
  // Where the camera ended, which the region's edge may hold back.
  const ended = Number(new URLSearchParams(location.search).get("y"));
  const point = {
    x: Math.round(area.width / 2 + 228),
    y: Math.round(area.height / 2 - (200 - ended) / 2),
  };
  expect(point.y).toBeLessThan(80);
  await userEvent.click(map(), { position: point });
  await expect.element(cluster(2)).toBeVisible();
  const box = cluster(2).element().getBoundingClientRect();
  expect(box.right).toBeLessThan(area.left + point.x);
  expect(box.left).toBeGreaterThanOrEqual(area.left);
  expect(box.top).toBeGreaterThanOrEqual(area.top);
});

test("the card's position flips at the right edge and shifts in at the bottom and left", () => {
  const card = { width: 240, height: 100 };
  const area = { width: 900, height: 600 };
  expect(cardPosition({ x: 100, y: 100 }, card, area)).toEqual({ left: 120, top: 80 });
  expect(cardPosition({ x: 700, y: 100 }, card, area)).toEqual({ left: 440, top: 80 });
  expect(cardPosition({ x: 100, y: 590 }, card, area)).toEqual({ left: 120, top: 500 });
  expect(cardPosition({ x: 10, y: 5 }, { width: 950, height: 700 }, area)).toEqual({
    left: 0,
    top: 0,
  });
});
