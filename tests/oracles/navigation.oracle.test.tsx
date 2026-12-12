// docs/ui.md §§6.17 and 6.27. A card follows its subject, a view follows the camera,
// and only a selection's own plan leaves with it. Observe the clipboard, fresh visits and Back.
import { Schema } from "effect";
import fc from "fast-check";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { FeatureId, FloorId, QuestId, QuestIndex } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { MapInteractions } from "../../src/map/MapInteractions.tsx";
import { CATALOG_FILES, CROSSING, DOOR, FILES, PLACES, param, prepare } from "../agent/fixture.ts";
import { quiet, serve, urlOf } from "../browser.ts";
import { featureJson } from "../builders.ts";
import { card, historyIndex, inOpenMap, map, openApp, restoreUrl, row } from "../open-app.ts";
import { Q1, Q2, index } from "../quests/data.ts";

vi.mock(import("../../src/map/MapInteractions.tsx"), { spy: true });
const actions = () => vi.mocked(MapInteractions).mock.calls.at(-1)![0];
const upstairs = featureJson("upstairs", "RoadSign", -100, -150, {
  floorId: "house.2",
  nameStringId: "9000001",
});
const interiorFile = "/data/regions/fixture-land/interiors.9999999999999999.json";
const quests = Schema.encodeSync(QuestIndex)(index);
const indoors = {
  ...FILES,
  "/data/regions/fixture-land/features.0000000000000000.json": {
    region: "fixture-land",
    features: [...PLACES, upstairs],
  },
  "/data/regions/fixture-land/quests.0123456789abcdef.json": {
    ...quests,
    quests: quests.quests.map((q) => ({
      ...q,
      starts: q.starts.map((s) => ({
        ...s,
        location:
          s.location._tag === "Point"
            ? { ...s.location, position: { x: -100, y: -150, z: 24 }, floorId: "house.2" }
            : s.location,
      })),
    })),
  },
};
const camera = () => ({ x: param("x"), y: param("y"), res: param("res") });
const levels = () => page.getByRole("group", { name: en.interior.levels });
let app: Awaited<ReturnType<typeof openApp>> | undefined;
let clipboard: string[] = [];
beforeEach(async () => {
  await prepare();
  clipboard = [];
  vi.spyOn(navigator.clipboard, "writeText").mockImplementation(async (text) => {
    clipboard.push(text);
  });
});
afterEach(async () => {
  await app?.screen.unmount();
  app = undefined;
  vi.restoreAllMocks();
  restoreUrl();
});
async function visit(query: string) {
  await app?.screen.unmount();
  app = await openApp("/fixture-land?" + query);
  await expect.element(row(en.share.view)).toBeVisible();
  await expect.poll(() => param("x")).not.toBeNull();
  await quiet();
  return app.router;
}
async function copy(name: string) {
  const before = clipboard.length;
  await row(name).click();
  await expect.poll(() => clipboard.length).toBe(before + 1);
  const url = new URL(clipboard[before]!);
  expect([url.origin, url.pathname]).toEqual([location.origin, "/fixture-land"]);
  return url.searchParams;
}

// The oracle runtime is Node-only. Sample repeatable visits here and judge the actual Chromium map.
const recipients = fc.sample(
  fc.record({
    x: fc.integer({ min: -125, max: -90 }),
    y: fc.integer({ min: 90, max: 125 }),
    res: fc.constantFrom(0.125, 0.25),
  }),
  { seed: 5302, numRuns: 2 },
);
const storeView = (camera: object) =>
  localStorage.setItem("atlas.view.fixture-land", JSON.stringify(camera));
const room = "x=-100&y=-150&res=0.125";

test.each([
  { sel: DOOR, floor: undefined, x: -100, y: -152 },
  { sel: CROSSING, floor: undefined, x: 100, y: 50 },
  { sel: upstairs.id, floor: "house.2", x: -100, y: -150 },
])("card links use only the pin's floor for $sel", async ({ sel, floor, x, y }) => {
  serve(indoors);
  await visit(room + "&floor=house.1&sel=" + sel);
  const link = await copy(en.share.place);
  expect(Object.fromEntries(link)).toEqual(floor === undefined ? { sel } : { sel, floor });
  storeView(recipients[0]!);
  await visit(link.toString());
  await expect.element(card()).toBeVisible();
  expect(inOpenMap(x, y)).toBe(true);
  if (floor !== undefined) await expect.element(levels()).toBeVisible();
});

test.each([
  { start: Q1, x: 60, y: -60, floor: undefined },
  { start: Q2, x: 80, y: -90, floor: undefined },
  { start: Q1, x: -100, y: -150, floor: "house.2" },
])(
  "start $start at $x opens in the visible map over a stored camera",
  async ({ start, x, y, floor }) => {
    if (floor !== undefined) serve(indoors);
    await visit("x=" + x + "&y=" + y + "&res=0.125&start=" + start);
    const link = await copy(en.share.place);
    expect(Object.fromEntries(link)).toEqual(floor === undefined ? { start } : { start, floor });
    for (const old of recipients) {
      storeView(old);
      await visit(link.toString());
      await expect.element(page.getByRole("region", { name: en.quests.startCard })).toBeVisible();
      expect(inOpenMap(x, y)).toBe(true);
      if (floor !== undefined) await expect.element(levels()).toBeVisible();
    }
  },
);

test("a bare indoor start discovers its level and releases it on close", async () => {
  serve(indoors);
  storeView(recipients[0]!);
  await visit("start=" + Q1);
  expect([param("floor"), inOpenMap(-100, -150)]).toEqual(["house.2", true]);
  await expect.element(levels()).toBeVisible();
  await row(en.feature.close).click();
  await expect.poll(() => param("start")).toBeNull();
  expect(param("floor")).toBeNull();
});

test("a linked camera wins even if a different viewport leaves the plan outside", async () => {
  await visit("x=100&y=50&res=0.125&floor=house.2");
  expect(camera()).toEqual({ x: "100", y: "50", res: "0.125" });
  expect((await copy(en.share.view)).has("floor")).toBe(false);
});

test.each([0, 1, 4])(
  "Copy view survives %i pans after Go inside",
  async (moves) => {
    await visit(room + "&sel=" + DOOR);
    await row(en.feature.goInside).click();
    await expect.element(levels()).toBeVisible();
    await quiet();
    map().element().focus();
    for (let i = 0; i < moves; i++) {
      const x = param("x");
      await userEvent.keyboard("{ArrowRight}");
      await expect.poll(() => param("x")).not.toBe(x);
    }
    // One 128 px pan keeps the house in the open middle at 1920 px. Four take it past that box.
    const shown = moves < 4;
    await expect.poll(() => levels().elements().length > 0).toBe(shown);
    const before = camera();
    const link = await copy(en.share.view);
    const expected = { ...before, ...(shown ? { floor: "house.1" } : {}) };
    storeView(recipients[1]!);
    await visit(link.toString());
    expect({ link: Object.fromEntries(link), reopened: camera() }).toEqual({
      link: expected,
      reopened: before,
    });
  },
  12000,
);

test.each([true, false])(
  "normalised choices survive camera replacement and copying in either order (%s)",
  async (reverse) => {
    serve(CATALOG_FILES);
    const fields = ["sel=" + CROSSING, "start=" + Q1, "item=9000702", "items=[9000703]"];
    const router = await visit(room + "&" + (reverse ? fields.toReversed() : fields).join("&"));
    const initial = historyIndex();
    const atArrival = [param("sel"), param("start"), param("item"), param("items")];
    const before = param("x");
    map().element().focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(() => param("x")).not.toBe(before);
    const view = await copy(en.share.view);
    expect([atArrival, historyIndex() - initial, Object.fromEntries(view)]).toEqual([
      [CROSSING, null, "9000702", null],
      0,
      { ...camera(), item: "9000702" },
    ]);
    await router.navigate({
      to: "/$region",
      params: { region: "fixture-land" },
      search: (prev) => ({ ...prev, sel: undefined, item: undefined }),
    });
    expect(historyIndex() - initial).toBe(1);
    router.history.back();
    await expect.poll(() => param("sel")).toBe(CROSSING);
    expect([param("start"), param("items")]).toEqual([null, null]);
  },
);

// Construct both histories at the same URL. Only the history owner distinguishes a player's
// Go inside from a plan opened by a selection. Hold the actual fetch across a dismissal.
test.each(
  [true, false].flatMap((selection) =>
    ["own start", "close", "pending"].map((action) => ({ selection, action })),
  ),
)("plan lifetime with selection=$selection and $action", async ({ selection, action }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const fetch = serve(FILES);
  const answer = fetch.getMockImplementation()!;
  let waiting = false;
  if (action === "pending")
    fetch.mockImplementation(async (input) => {
      if (urlOf(input) === interiorFile) {
        waiting = true;
        await gate;
      }
      return answer(input);
    });
  try {
    const router = await visit(room + "&quest=" + Q1);
    actions().onGoInside(Schema.decodeSync(FloorId)("house.1"), Schema.decodeSync(FeatureId)(DOOR));
    await expect.poll(() => param("floor")).toBe("house.1");
    if (!selection)
      await router.navigate({
        to: "/$region",
        params: { region: "fixture-land" },
        search: true,
        replace: true,
        state: { atlasRegion: {} },
      });
    await expect
      .poll(() => router.state.location.state.atlasRegion?.floorBy)
      .toBe(selection ? "selection" : undefined);
    await expect.element(card()).toBeVisible();
    if (action === "pending") expect(waiting).toBe(true);
    if (action === "own start") {
      actions().onSelectStart(Schema.decodeSync(QuestId)(Q1));
      await expect.element(page.getByRole("region", { name: en.quests.heading })).toBeVisible();
    } else await card().getByRole("button", { name: en.feature.close, exact: true }).click();
    await expect.poll(() => param("sel")).toBeNull();
    const left = () => [param("floor"), router.state.location.state.atlasRegion?.hiddenFloor];
    const expected = selection ? [null, "house.1"] : ["house.1", undefined];
    expect(left()).toEqual(expected);
    release();
    await quiet();
    expect(param("floor")).toBe(expected[0]);
  } finally {
    release();
  }
});
