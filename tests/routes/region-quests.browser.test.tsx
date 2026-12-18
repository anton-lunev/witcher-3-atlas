import { createAgent } from "@ui-sdk/react/agent";
import { Schema } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { QuestIndex, StringsFile } from "../../src/data/schema.ts";
import i18n from "../../src/i18n/i18n.ts";
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import {
  answerArtImages,
  artIndexFiles,
  expectHover,
  layerOf,
  manifestOf,
  NO_ARTWORK,
  settled,
  recordImages,
  requestedUrls,
  serve,
} from "../browser.ts";
import { resetHotkeys } from "../hotkeys.tsx";
import { featureJson, floor, interior, rect } from "../builders.ts";
import { CATALOG_FILES, param } from "../agent/fixture.ts";
import {
  card,
  expectObjectivePush,
  field,
  inOpenMap,
  map,
  openApp,
  restoreUrl,
  saveUrl,
} from "../open-app.ts";
import { resultOption } from "../search-box.tsx";
import { Q1, Q2, errand, index, strings, vaultFloor } from "../quests/data.ts";
import { ATLAS, composedMap, drawnStops, watchRegionMap } from "./atlas.ts";

const MANIFEST = manifestOf("fixture-land", [layerOf("regional"), layerOf("outdoor")]);
const VAULT = interior("vault", [
  floor(vaultFloor, "vault", { x: 170, y: -170 }, 0, rect(166, -174, 174, -166), 0, 8, [64, 64]),
  floor(
    "upper-floor",
    "upper",
    { x: 170, y: -170 },
    0,
    rect(166, -174, 174, -166),
    8,
    16,
    [64, 64],
  ),
]);
const QUEST_FILE = "/data/regions/fixture-land/quests.0123456789abcdef.json";
const FEATURE_FILE = "/data/regions/fixture-land/features.0000000000000000.json";
const MANIFEST_FILE = "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json";
const STRINGS_FILE = "/data/strings/en.cccccccccccccccc.json";
const QUEST_MANIFEST = {
  ...MANIFEST,
  files: {
    ...MANIFEST.files,
    quests: "quests.0123456789abcdef.json",
    interiors: "interiors.0123456789abcdef.json",
  },
};
const FILES: Readonly<Record<string, unknown>> = {
  "/atlas.json": ATLAS,
  [MANIFEST_FILE]: QUEST_MANIFEST,
  [FEATURE_FILE]: {
    region: "fixture-land",
    features: [],
  },
  [QUEST_FILE]: Schema.encodeSync(QuestIndex)(index),
  "/data/regions/fixture-land/interiors.0123456789abcdef.json": {
    region: "fixture-land",
    interiors: [VAULT],
  },
  [STRINGS_FILE]: {
    locale: "en",
    strings: { "9000000": "Fixture Land", ...Schema.encodeSync(StringsFile)(strings).strings },
  },
};

beforeEach(async () => {
  saveUrl();
  localStorage.clear();
  // These tests start from the open legend; below 1440 px a first visit opens it closed (docs/ui.md 9.2).
  localStorage.setItem("atlas.legendOpen", "true");
  // Indoor maps off: only a floor chosen in the URL is drawn.
  localStorage.setItem("atlas.interiorsOnMap.2", "false");
  // These tests start on the left panel's Quest journal tab (docs/ui.md 9.2).
  localStorage.setItem("atlas.leftTab", '"quests"');
  await page.viewport(1280, 800);
  serve(FILES);
  recordImages();
});
afterEach(async () => {
  await resetHotkeys();
  vi.restoreAllMocks();
  restoreUrl();
  history.scrollRestoration = "auto";
  await page.viewport(414, 896);
});
const open = async (url: string) => (await openApp(url)).screen;
const panel = () => page.getByRole("region", { name: en.quests.heading });
const toggle = () => page.getByRole("tab", { name: en.quests.heading });
const bounds = (element: Element) => element.getBoundingClientRect();

const LONG_OBJECTIVE =
  "Use the Axii Sign to make the cursed pigs follow you along the road to the distant hog hut.";
const LONG_TITLE = "The Long Road to the Abandoned Crossing Beyond the Forest";

function serveLongQuest(): void {
  // Revealed, so all 30 rows show.
  localStorage.setItem("atlas.spoilers", JSON.stringify([Q1]));
  const sample = Schema.encodeSync(QuestIndex)(index);
  const quest = sample.quests[0]!;
  const objectives = Array.from({ length: 30 }, (_, order) => ({
    ...quest.objectives[0]!,
    id: `${Q1}/B0000000-00000000-00000000-${String(order).padStart(8, "0")}`,
    order,
    textStringId: String(9100000 + order),
  }));
  serve({
    ...FILES,
    [QUEST_FILE]: { ...sample, quests: [{ ...quest, objectives }] },
    [STRINGS_FILE]: {
      locale: "en",
      strings: {
        "9000000": "Fixture Land",
        [quest.titleStringId]: LONG_TITLE,
        ...Object.fromEntries(
          objectives.map(({ textStringId, order }) => [
            textStringId,
            order === 0 ? LONG_OBJECTIVE : `Read notice ${order}.`,
          ]),
        ),
      },
    },
  });
}

const questScrollArea = () => {
  const area = panel().element().querySelector("[data-part=quest-scroll]");
  if (area === null) throw new Error("Expected the quest scroll area");
  return area;
};

test("returning from a quest restores the journal row and scroll", async () => {
  await page.viewport(1280, 440);
  await open("/fixture-land");
  const row = panel().getByRole("button", { name: "The Fixture Errand" });
  await expect.element(row).toBeVisible();
  row.element().scrollIntoView({ block: "center" });
  (row.element() as HTMLElement).focus();
  const top = questScrollArea().scrollTop;
  expect(top).toBeGreaterThan(0);
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => param("quest")).toBe(Q1);
  history.back();
  await expect.poll(() => param("quest")).toBeNull();
  await expect.element(row).toHaveFocus();
  expect(questScrollArea().scrollTop).toBe(top);
  history.forward();
  await expect.poll(() => param("quest")).toBe(Q1);
  await expect.element(panel().getByRole("heading", { name: "The Fixture Errand" })).toBeVisible();
  history.back();
  await expect.element(row).toHaveFocus();
  expect(questScrollArea().scrollTop).toBe(top);
});

test("translating a long quest detail keeps the journal scrolled", async () => {
  await page.viewport(1280, 440);
  serveLongQuest();
  await open("/fixture-land");
  await panel().getByRole("button", { name: LONG_TITLE, exact: true }).click();
  const last = panel().getByRole("button", { name: "Read notice 29." });
  await expect.element(last).toBeInTheDocument();
  last.element().scrollIntoView({ block: "center" });
  await settled();
  expect(questScrollArea().scrollTop).toBeGreaterThan(0);
  try {
    await i18n.changeLanguage("ru");
    const journal = page.getByRole("region", { name: ru.quests.heading });
    await expect.element(journal).toBeVisible();
    await settled();
    expect(journal.element().querySelector("[data-part=quest-scroll]")!.scrollTop).toBeGreaterThan(
      0,
    );
  } finally {
    await i18n.changeLanguage("en");
  }
});

test("a translated journal returns to the chosen row and Forward restores a long detail", async () => {
  await page.viewport(1280, 440);
  serveLongQuest();
  try {
    // Back restores the URL's language, so both history entries must belong to the translated journal.
    await i18n.changeLanguage("ru");
    await open("/ru/fixture-land");
    const journal = page.getByRole("region", { name: ru.quests.heading });
    const row = journal.getByRole("button", { name: LONG_TITLE, exact: true });
    await expect.element(row).toBeVisible();
    await row.click();
    const last = journal.getByRole("button", { name: "Read notice 29." });
    await expect.element(last).toBeInTheDocument();
    last.element().scrollIntoView({ block: "center" });
    const scroll = () => journal.element().querySelector("[data-part=quest-scroll]")!;
    await settled();
    const detail = scroll().scrollTop;
    expect(detail).toBeGreaterThan(0);
    history.back();
    await expect.element(row).toHaveFocus();
    expect(bounds(row.element()).top).toBeLessThan(bounds(scroll()).bottom);
    expect(bounds(row.element()).bottom).toBeGreaterThan(bounds(scroll()).top);
    history.forward();
    await expect.element(last).toBeInTheDocument();
    expect(scroll().scrollTop).toBe(detail);
  } finally {
    await i18n.changeLanguage("en");
  }
});

test("the desktop journal keeps the stage width and inset of the group header", async () => {
  await page.viewport(1920, 1080);
  await open("/fixture-land");
  const groupHeader = panel().getByRole("button", { name: en.quests.journalType.secondary });
  const firstRow = panel().getByRole("button", { name: "The Fixture Errand" });
  await expect.element(firstRow).toBeVisible();
  const header = bounds(groupHeader.element());
  const row = bounds(firstRow.element());
  expect(Math.abs(row.width - header.width - 10)).toBeLessThanOrEqual(2);
  expect(Math.abs(header.left - row.left - 12)).toBeLessThanOrEqual(2);
});

// Below 64 rem the sheet draws the frame around the journal (docs/ui.md section 9.4).
test.each([[1920, 1080]])(
  "the journal frame stays above the scrolling rows at %i × %i",
  async (width, height) => {
    await page.viewport(width, height);
    serveLongQuest();
    await open(`/fixture-land?quest=${Q1}&x=0&y=0&res=4`);
    const last = panel().getByRole("button", { name: "Read notice 29." });
    await expect.element(last).toBeInTheDocument();
    await document.fonts.ready;
    const frame = panel().element();
    if (!(frame instanceof HTMLElement)) throw new Error("Expected the journal frame");
    // Supply the frame tokens locally because the browser fixture has no extracted frame art.
    frame.style.setProperty("--w3-frame-map", "linear-gradient(gold, gold)");
    frame.style.setProperty("--w3-frame-map-slice", "1");
    frame.scrollIntoView({ block: "nearest" });
    // In page coordinates, so a scroll of the page would show too.
    const onPage = () => {
      const { x, y, width, height } = bounds(frame);
      return { x, y: y + scrollY, width, height };
    };
    const before = onPage();
    const scrollArea = questScrollArea();
    expect(scrollArea.scrollTop).toBe(0);

    await expectObjectivePush(() => last.click(), "60", "-60");
    expect(scrollArea.scrollTop).toBeGreaterThan(0);
    expect(onPage()).toEqual(before);
    expect(frame.scrollTop).toBe(0);
    const decoration = getComputedStyle(frame, "::before");
    expect(decoration.borderImageSource).not.toBe("none");
    expect(getComputedStyle(scrollArea, "::before").content).toBe("none");
    expect(decoration.pointerEvents).toBe("none");

    const first = panel().getByRole("button", { name: LONG_OBJECTIVE }).element();
    scrollArea.scrollTop += bounds(first).top - bounds(scrollArea).top + 4;
    const row = bounds(first);
    const topLineHit = () =>
      document.elementFromPoint(row.left + row.width / 2, bounds(frame).top + 0.5);
    expect(first.contains(topLineHit())).toBe(true);

    // Make the decorative pseudo-element hit-testable to check its paint order over the row.
    const hitTestStyle = document.createElement("style");
    hitTestStyle.textContent =
      ".w3-frame:has(> [data-part=quest-scroll])::before { pointer-events: auto; }";
    frame.append(hitTestStyle);
    try {
      expect(topLineHit()).toBe(frame);
    } finally {
      hitTestStyle.remove();
    }
  },
);

test.each([
  [390, 844],
  [1024, 768],
  [1048, 768],
])("objectives wrap without horizontal scrolling at %i × %i", async (width, height) => {
  await page.viewport(width, height);
  serveLongQuest();
  await open(`/fixture-land?quest=${Q1}`);
  // Below 64 rem the journal is a tab of the bottom sheet.
  if (width < 1024) await page.getByRole("tab", { name: en.layout.quests }).click();
  const objective = panel().getByText(LONG_OBJECTIVE, { exact: true });
  await expect.element(objective).toBeVisible();

  const frame = panel().element();
  const scrollArea = questScrollArea();
  expect.soft(frame.scrollWidth).toBeLessThanOrEqual(frame.clientWidth);
  expect.soft(scrollArea.scrollWidth).toBeLessThanOrEqual(scrollArea.clientWidth);
  const text = bounds(objective.element());
  expect.soft(text.left).toBeGreaterThanOrEqual(bounds(frame).left);
  expect.soft(text.right).toBeLessThanOrEqual(bounds(frame).right);
  const range = document.createRange();
  range.selectNodeContents(objective.element());
  expect(range.getClientRects().length).toBeGreaterThan(1);
});

test("the desktop Filters, Quest journal and Gwent tabs start and end their tools at one x (docs/ui.md section 9.6)", async () => {
  await page.viewport(1920, 1080);
  serve(CATALOG_FILES);
  await open("/fixture-land");
  const tab = (name: string) => page.getByRole("tab", { name });
  const range = (element: Element) => [bounds(element).left, bounds(element).right];
  // The legend's action row, then the journal's and the Gwent list's filter fields.
  await tab(en.filters.heading).click();
  const actions = page.getByRole("button", { name: en.filters.actions });
  await expect.element(actions).toBeVisible();
  const filters = range(actions.element().parentElement!);
  await tab(en.quests.heading).click();
  const quests = page.getByRole("searchbox", { name: en.quests.filter });
  await expect.element(quests).toBeVisible();
  await tab(en.gwent.checklist.heading).click();
  const cards = page.getByRole("searchbox", { name: en.gwent.checklist.filter });
  await expect.element(cards).toBeVisible();
  const frame = (field: Element) => field.closest(".w3-frame-input")?.parentElement ?? field;
  expect(range(frame(cards.element()))).toEqual(filters);
  await tab(en.quests.heading).click();
  expect(range(frame(quests.element()))).toEqual(filters);
});

test("on a phone the tracker title and journal fit within the 10 px gutters", async () => {
  localStorage.removeItem("atlas.questJournal");
  await page.viewport(390, 844);
  serveLongQuest();
  await open(`/fixture-land?quest=${Q1}`);
  const tracker = page.getByRole("region", { name: en.quests.tracker });
  const title = tracker.getByText(LONG_TITLE);
  await expect.element(title).toBeVisible();
  for (const element of [tracker.element(), title.element()]) {
    expect.soft(bounds(element).left).toBeGreaterThanOrEqual(10);
    expect.soft(bounds(element).right).toBeLessThanOrEqual(380);
  }

  await page.getByRole("tab", { name: en.layout.quests }).click();
  await expect.element(panel()).toBeVisible();
  // The journal's box takes the sheet's 4 px of focus room like the other panels; its content keeps
  // the 10 px gutters (docs/ui.md section 9.4).
  expect.soft(bounds(panel().element()).left).toBeGreaterThanOrEqual(6);
  expect.soft(bounds(panel().element()).right).toBeLessThanOrEqual(384);
  const content = panel().element().querySelector("[data-part=quest-scroll] > div");
  if (!(content instanceof HTMLElement)) throw new Error("no journal content");
  const padding = getComputedStyle(content);
  expect.soft(bounds(content).left + parseFloat(padding.paddingLeft)).toBeCloseTo(10, 0);
  expect(bounds(content).right - parseFloat(padding.paddingRight)).toBeCloseTo(380, 0);
});

test("Q closes and opens the quest panel, like its toggle, which names the key", async () => {
  await open("/fixture-land");
  await expect.element(panel()).toBeVisible();
  await expect.element(toggle()).toHaveAttribute("aria-expanded", "true");
  await expect.element(toggle()).toHaveAttribute("aria-keyshortcuts", "Q");
  const contracts = panel().getByRole("button", { name: en.quests.journalType.contract });
  await contracts.click();
  await expect.element(contracts).toHaveAttribute("aria-expanded", "false");
  const quest = panel().getByRole("button", { name: "The Fixture Errand" });
  quest.element().focus();
  await expect.element(quest).toHaveFocus();
  await userEvent.keyboard("q");
  await expect.element(panel()).not.toBeInTheDocument();
  await expect.element(toggle()).toHaveFocus();
  await expect.element(toggle()).toHaveAttribute("aria-expanded", "false");
  await userEvent.keyboard("q");
  await expect.element(panel()).toBeVisible();
  await expect.element(contracts).toHaveAttribute("aria-expanded", "false");
  await toggle().click();
  await expect.element(panel()).not.toBeInTheDocument();
});

test("the journal is a tab of the left panel, and its tab opens and closes the panel by keyboard", async () => {
  await open("/fixture-land");
  await expect.element(panel()).toBeVisible();
  const trigger = toggle();
  const controlled = trigger.element().getAttribute("aria-controls");
  expect(controlled).toBeTruthy();
  expect(document.getElementById(controlled ?? "")?.contains(panel().element())).toBe(true);

  const agent = createAgent();
  expect(agent.snapshot().filter(({ label }) => label === en.layout.choose)).toMatchObject([
    { component: "tabs" },
  ]);

  trigger.element().focus();
  await userEvent.keyboard("{Space}");
  await expect.element(trigger).toHaveAttribute("aria-expanded", "false");
  await expect.element(panel()).not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();

  await userEvent.keyboard("{Enter}");
  await expect.element(trigger).toHaveAttribute("aria-expanded", "true");
  await expect.element(panel()).toBeVisible();
  const reopened = trigger.element().getAttribute("aria-controls");
  expect(document.getElementById(reopened ?? "")?.contains(panel().element())).toBe(true);
});

test("Q typed in the search field is text, and the panel stays open", async () => {
  await open("/fixture-land");
  await expect.element(panel()).toBeVisible();
  await field().click();
  await userEvent.keyboard("q");
  await expect.element(field()).toHaveValue("q");
  await expect.element(panel()).toBeVisible();
  await expect.element(toggle()).toHaveAttribute("aria-expanded", "true");
});

test("with the panel closed, the chosen quest's next three objectives are tracked over the map", async () => {
  await open(`/fixture-land?quest=${Q1}`);
  await expect.element(panel()).toBeVisible();
  await expect
    .element(page.getByRole("region", { name: en.quests.tracker }))
    .not.toBeInTheDocument();
  await userEvent.keyboard("q");
  const tracker = page.getByRole("region", { name: en.quests.tracker });
  await expect
    .element(tracker.getByRole("button", { name: "Read the notice at the crossing." }))
    .toBeVisible();
  await expect
    .element(tracker.getByRole("button", { name: "Find the strongbox in the vault." }))
    .toBeVisible();
  await expect.element(tracker.getByText("Wait until dusk.")).not.toBeInTheDocument();
  await userEvent.keyboard("q");
  await expect.element(tracker).not.toBeInTheDocument();
});

test("quest search and objective focus each push a URL that Back can restore", async () => {
  const { router } = await openApp("/fixture-land?x=0&y=0&res=4");
  await expect.element(panel()).toBeVisible();
  await toggle().click();
  await field().fill("Fixture Errand");
  await resultOption("The Fixture Errand").click();
  await expect.element(toggle()).toHaveAttribute("aria-expanded", "true");
  await expect.element(panel().getByRole("heading", { name: "The Fixture Errand" })).toBeVisible();
  expect(param("quest")).toBe(Q1);
  // Choosing the quest fits the map to it, replacing the new entry's camera; wait for that fit.
  await expect.poll(() => [param("x"), param("y")]).not.toEqual(["0", "0"]);
  await settled();
  const fitted = [param("x"), param("y")];
  const orchard = panel().getByRole("button", { name: "Search the old orchard." });
  await expectObjectivePush(() => orchard.click(), "120", "-80");
  router.history.back();
  await expect.poll(() => [param("quest"), param("x"), param("y")]).toEqual([Q1, ...fitted]);
  router.history.back();
  await expect.poll(() => param("quest")).toBeNull();
});

test("an objective's move lands in the open map when the URL takes its camera late", async () => {
  const { router } = await openApp(`/fixture-land?quest=${Q1}&x=0&y=0&res=4`);
  await expect.element(panel().getByRole("heading", { name: "The Fixture Errand" })).toBeVisible();
  await settled();
  // The URL commits after the two frames a move waits for its card: a camera the map applies
  // during the move would stop it short on the objective, under the journal.
  const commit = router.commitLocation;
  router.commitLocation = async (next) => {
    for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
    return commit(next);
  };
  const orchard = panel().getByRole("button", { name: "Search the old orchard." });
  await expectObjectivePush(() => orchard.click(), "120", "-80");
  router.commitLocation = commit;
  await expect.poll(() => [param("x"), param("y")]).not.toEqual(["120", "-80"]);
  await settled();
  expect(inOpenMap(120, -80)).toBe(true);
});

test("a tracker click focuses the map and shows the selection frame on only the current row", async () => {
  await open(`/fixture-land?quest=${Q1}&x=0&y=0&res=4`);
  await toggle().click();
  const tracker = page.getByRole("region", { name: en.quests.tracker });
  const notice = tracker.getByRole("button", { name: "Read the notice at the crossing." });
  const orchard = tracker.getByRole("button", { name: "Search the old orchard." });
  const frame = (element: Element) => getComputedStyle(element, "::after").visibility;
  await expectObjectivePush(() => orchard.click(), "120", "-80");
  await expect.element(orchard).toHaveAttribute("aria-current", "true");
  expect(frame(orchard.element())).toBe("visible");
  await expect.element(notice).not.toHaveAttribute("aria-current");
  expect(frame(notice.element())).toBe("hidden");
  await expectHover(notice);
  await expectObjectivePush(() => notice.click(), "60", "-60");
  await expect.element(notice).toHaveAttribute("aria-current", "true");
  await expect.element(orchard).not.toHaveAttribute("aria-current");
  history.back();
  await expect.element(orchard).toHaveAttribute("aria-current", "true");
  history.back();
  await expect.poll(() => [param("x"), param("y")]).toEqual(["0", "0"]);
  await expect.element(orchard).not.toHaveAttribute("aria-current");
  await expect.element(notice).not.toHaveAttribute("aria-current");
});

const feature = featureJson("fixture_card", "RoadSign", 60, -60, { nameStringId: "9000000" });

test("a notice board under a quest's start keeps its card, which links the quest to the journal", async () => {
  const board = featureJson("fixture_quest_board", "NoticeBoard", 60, -60);
  serve({ ...FILES, [FEATURE_FILE]: { region: "fixture-land", features: [board] } });
  await open(`/fixture-land?sel=${board.id}`);
  const link = card().getByRole("button", { name: /^The Fixture Errand \(/ });
  await expect.element(link).toBeVisible();
  await link.click();
  await expect.poll(() => param("quest")).toBe(Q1);
  await expect.element(panel().getByRole("heading", { name: "The Fixture Errand" })).toBeVisible();
});

test("a tall tracker scrolls inside its frame above Map layers on a short desktop", async () => {
  await page.viewport(1024, 520);
  localStorage.setItem("atlas.leftTab", '"filters"');
  serveLongQuest();
  await open(`/fixture-land?quest=${Q1}`);
  const tracker = page.getByRole("region", { name: en.quests.tracker });
  const layers = page.getByRole("button", { name: en.filters.layers });
  const showAll = tracker.getByRole("button", { name: en.quests.showAll });
  await expect.element(showAll).toBeInTheDocument();
  await settled();
  const frame = bounds(tracker.element());
  expect(bounds(layers.element()).top - frame.bottom).toBe(10);
  expect(bounds(showAll.element()).bottom).toBeGreaterThan(frame.bottom);
  showAll.element().focus();
  await expect.poll(() => bounds(showAll.element()).bottom).toBeLessThanOrEqual(frame.bottom);
  expect(tracker.element().scrollTop).toBe(0);
});

test("the desktop tracker keeps its right anchor and leaves the legend's focus room clear", async () => {
  await page.viewport(1024, 768);
  localStorage.setItem("atlas.leftTab", '"filters"');
  await open(`/fixture-land?quest=${Q1}`);
  const tracker = page.getByRole("region", { name: en.quests.tracker });
  const objective = tracker.getByRole("button", { name: "Read the notice at the crossing." });
  const legend = page.getByRole("tabpanel", { name: en.filters.heading });
  await expect.element(objective).toBeVisible();
  for (const width of [1024, 1100]) {
    await page.viewport(width, 768);
    const row = objective.element().getBoundingClientRect();
    expect(row.left).toBeGreaterThan(legend.element().getBoundingClientRect().right + 4);
    // The tracker keeps the right inset the journal had, --spacing-w3-journal-right.
    expect(
      Math.abs(width - tracker.element().getBoundingClientRect().right - 46),
    ).toBeLessThanOrEqual(2);
  }
});

test("a failed quest load shows the region message and leaves the map available", async () => {
  serve(FILES, { [QUEST_FILE]: 500 });
  await open("/fixture-land");
  await expect.element(page.getByText(en.region.loadFailed)).toBeVisible();
  await expect.element(map()).toBeVisible();
  await expect.element(panel()).not.toBeInTheDocument();
  await expect.element(toggle()).not.toHaveAttribute("aria-keyshortcuts");
});

test("the map draws the quest dot and the translucent search area", async () => {
  // With no artwork, the canvas's area pixel carries the objective fill without tile compositing.
  serve({ ...FILES, [MANIFEST_FILE]: { ...QUEST_MANIFEST, layers: NO_ARTWORK } });
  const regionMap = watchRegionMap();
  await open(`/fixture-land?quest=${Q1}&x=60&y=-60&res=4`);
  await expect.element(map()).toBeVisible();
  // The GL quest layer or OpenLayers' canvas: the map as the page composes it.
  const pixels = async () => {
    const element = map().element();
    const { width, height } = element.getBoundingClientRect();
    const scale = window.devicePixelRatio;
    const resolution = Number(param("res"));
    const context = await composedMap(regionMap());
    const sample = (x: number, y: number) => {
      // Compare premultiplied channels to account for canvas readback rounding at low alpha.
      const [red = 0, green = 0, blue = 0, alpha = 0] = context.getImageData(x, y, 1, 1).data;
      return [red, green, blue].map((channel) => Math.round((channel * alpha) / 255)).concat(alpha);
    };
    return [
      sample(Math.floor((width / 2) * scale), Math.floor((height / 2) * scale)),
      sample(
        Math.floor((width / 2 + 60 / resolution) * scale),
        Math.floor((height / 2 + 20 / resolution) * scale),
      ),
    ];
  };
  await expect.poll(pixels).toEqual([
    [255, 204, 0, 255],
    [76, 61, 0, 76],
  ]);
});

test.each([
  [1280, 800, 472, 618.28],
  [1024, 768, 472, 486],
  [1536, 900, 536, 618.28],
  [1920, 1080, 642, 618.28],
])(
  "the feature card clears the legend and corner column at %i × %i",
  async (width, height, left, cardWidth) => {
    await page.viewport(width, height);
    localStorage.setItem("atlas.leftTab", '"filters"');
    serve({ ...FILES, [FEATURE_FILE]: { region: "fixture-land", features: [feature] } });
    await open(`/fixture-land?sel=${feature.id}`);
    const layers = page.getByRole("button", { name: en.filters.layers });
    const opener = page.getByRole("button", { name: en.shortcuts.open });
    const legend = page.getByRole("tabpanel", { name: en.filters.heading });
    const zoomIn = page.getByRole("button", { name: en.overview.zoomIn });
    await expect.element(card()).toBeVisible();
    const cardBox = bounds(card().element());
    expect.soft(cardBox.left).toBeGreaterThanOrEqual(bounds(legend.element()).right + 10);
    for (const control of [layers, opener, zoomIn]) {
      expect(cardBox.right).toBeLessThanOrEqual(bounds(control.element()).left - 10 + 0.5);
    }
    expect.soft(Math.abs(cardBox.left - left)).toBeLessThanOrEqual(0.5);
    expect.soft(Math.abs(cardBox.width - cardWidth)).toBeLessThanOrEqual(2);
    expect.soft(Math.abs(height - cardBox.bottom - 82)).toBeLessThanOrEqual(2);
  },
);

test.each([
  [1024, 768],
  [1280, 800],
])(
  "a long place card keeps its title on screen and the overview yields at %i × %i",
  async (width, height) => {
    const place = { ...feature, descriptionStringId: "9000001" };
    localStorage.setItem("atlas.overview", "true");
    await page.viewport(width, height);
    serve({
      ...FILES,
      [FEATURE_FILE]: { region: "fixture-land", features: [place] },
      [STRINGS_FILE]: {
        locale: "en",
        strings: {
          "9000000": "Fixture Crossing",
          "9000001":
            "The old road runs east from the crossing, past the mill and the low stone bridge. "
              .repeat(14)
              .trim(),
        },
      },
    });
    await open(`/fixture-land?sel=${place.id}`);
    const heading = card().getByRole("heading", { name: "Fixture Crossing" });
    await expect.element(heading).toBeVisible();
    expect(bounds(heading.element()).top).toBeGreaterThanOrEqual(0);
    expect(bounds(card().element()).width).toBeGreaterThanOrEqual(width === 1024 ? 434 : 618);
    const overview = page.getByRole("button", { name: en.overview.centre });
    await expect.element(overview).not.toBeInTheDocument();
    await page.getByRole("button", { name: en.feature.close }).click();
    await expect.element(overview).toBeVisible();
    expect(localStorage.getItem("atlas.overview")).toBe("true");
  },
);

test("a long desktop journal scrolls inside the left panel, and the feature card clears it", async () => {
  const sample = Schema.encodeSync(QuestIndex)(index);
  const quests = Array.from({ length: 12 }, (_, i) => ({
    ...sample.quests[0]!,
    id: `A0000000-00000000-00000001-${String(i).padStart(8, "0")}`,
  }));
  serve({
    ...FILES,
    [FEATURE_FILE]: { region: "fixture-land", features: [feature] },
    [QUEST_FILE]: { ...sample, quests },
  });
  await page.viewport(1280, 720);
  await open(`/fixture-land?sel=${feature.id}`);
  await expect.element(card()).toBeVisible();
  await expect.element(panel()).toBeVisible();
  for (const [width, height] of [
    [1280, 720],
    [1024, 720],
    [1280, 320],
  ] as const) {
    await page.viewport(width, height);
    await expect
      .poll(() => questScrollArea().scrollHeight)
      .toBeGreaterThan(questScrollArea().clientHeight);
    expect.soft(questScrollArea().scrollWidth).toBeLessThanOrEqual(questScrollArea().clientWidth);
    expect(bounds(panel().element()).bottom).toBeLessThanOrEqual(height);
    expect(bounds(card().element()).left).toBeGreaterThanOrEqual(
      bounds(panel().element()).right + 10,
    );
  }
});

const doneEntry = { manual: { source: "manual", state: "found" } };

test("the tracker lists the next objectives not yet done, and Show all opens the quest in the journal", async () => {
  const [notice] = errand!.objectives;
  localStorage.setItem(
    "atlas.progress",
    JSON.stringify({ version: 1, entries: { [`objective:${notice!.id}`]: doneEntry } }),
  );
  await open(`/fixture-land?quest=${Q1}&x=0&y=0&res=4`);
  await toggle().click();
  const tracker = page.getByRole("region", { name: en.quests.tracker });
  await expect.element(tracker.getByText("The Fixture Errand")).toBeVisible();
  await expect
    .element(tracker.getByRole("button", { name: "Search the old orchard." }))
    .toBeVisible();
  await expect
    .element(tracker.getByRole("button", { name: "Read the notice at the crossing." }))
    .not.toBeInTheDocument();
  await tracker.getByRole("button", { name: "Search the old orchard." }).click();
  // The fixture map's closest zoom is 1, above the quest camera's 0.75.
  await expect.poll(() => param("res")).toBe("1");
  await tracker.getByRole("button", { name: en.quests.showAll }).click();
  await expect.element(panel().getByRole("heading", { name: "The Fixture Errand" })).toBeVisible();
  await expect.element(tracker).not.toBeInTheDocument();
});

test("a tracked quest with every shown objective done says so", async () => {
  const entries = Object.fromEntries(
    errand!.objectives.map(({ id }) => [`objective:${id}`, doneEntry]),
  );
  localStorage.setItem("atlas.progress", JSON.stringify({ version: 1, entries }));
  await open(`/fixture-land?quest=${Q1}&x=0&y=0&res=4`);
  await toggle().click();
  const tracker = page.getByRole("region", { name: en.quests.tracker });
  await expect.element(tracker.getByText(en.quests.allDone)).toBeVisible();
});

test("Escape closes the open quest and leaves the journal on its list", async () => {
  await open(`/fixture-land?quest=${Q1}&x=0&y=0&res=4`);
  await expect.element(panel().getByRole("heading", { name: "The Fixture Errand" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => param("quest")).toBeNull();
  await expect
    .element(panel().getByRole("button", { name: "The Fixture Errand", exact: true }))
    .toBeVisible();
});

const OTHER_QUESTS = "/data/regions/other-land/quests.0123456789abcdef.json";
const OTHER_QUEST = "A0000000-00000000-00000000-000000B1";
const TWO_REGIONS: Readonly<Record<string, unknown>> = {
  ...FILES,
  "/atlas.json": {
    ...(FILES["/atlas.json"] as object),
    regions: [
      {
        id: "fixture-land",
        manifest: "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json",
        nameStringIds: ["9000000"],
      },
      {
        id: "other-land",
        manifest: "data/regions/other-land/manifest.aaaaaaaaaaaaaaaa.json",
        nameStringIds: ["9000001"],
      },
    ],
  },
  "/data/regions/other-land/manifest.aaaaaaaaaaaaaaaa.json": {
    ...manifestOf("other-land", [layerOf("regional")]),
    files: { features: "features.0000000000000000.json", quests: "quests.0123456789abcdef.json" },
  },
  [OTHER_QUESTS]: {
    region: "other-land",
    quests: [
      {
        ...Schema.encodeSync(QuestIndex)(index).quests[1]!,
        id: OTHER_QUEST,
        titleStringId: "9000002",
      },
    ],
  },
  [STRINGS_FILE]: {
    locale: "en",
    strings: {
      "9000000": "Fixture Land",
      "9000001": "Other Land",
      "9000002": "The Faraway Contract",
      ...Schema.encodeSync(StringsFile)(strings).strings,
    },
  },
};

test("All regions loads the other regions' quests only when chosen, and a quest there opens its region", async () => {
  vi.restoreAllMocks();
  const requests = serve(TWO_REGIONS);
  recordImages();
  await open("/fixture-land?x=0&y=0&res=4");
  await expect
    .element(panel().getByRole("button", { name: "The Fixture Errand", exact: true }))
    .toBeVisible();
  expect(requestedUrls(requests)).not.toContain(OTHER_QUESTS);
  await panel().getByRole("radio", { name: en.quests.scopeAll }).click();
  const faraway = panel().getByRole("button", { name: "The Faraway Contract", exact: true });
  await expect
    .element(faraway)
    .toHaveAttribute("aria-description", expect.stringContaining("Other Land"));
  expect(requestedUrls(requests)).toContain(OTHER_QUESTS);
  await faraway.click();
  await expect
    .poll(() => [location.pathname, param("quest")])
    .toEqual(["/other-land", OTHER_QUEST]);
  // It arrives with no camera and is fitted to its one search area, round (130, -140); the open
  // journal covers the left, so the camera's centre lies left of the area.
  await expect.poll(() => Number(param("y"))).toBeCloseTo(-140, 0);
  expect(Number(param("x"))).toBeLessThanOrEqual(130);
});

test("a page opened on a quest with no camera fits it, though the quests load after the first camera", async () => {
  const spy = serve(FILES);
  const answer = spy.getMockImplementation()!;
  let release = () => {};
  const late = new Promise<void>((resolve) => {
    release = resolve;
  });
  spy.mockImplementation(async (input, init) => {
    if (String(input instanceof Request ? input.url : input).endsWith(QUEST_FILE)) await late;
    return answer(input, init);
  });
  await open(`/fixture-land?quest=${Q1}`);
  await expect.poll(() => param("x")).not.toBeNull();
  const before = [param("x"), param("y")];
  release();
  await expect.element(panel().getByRole("heading", { name: "The Fixture Errand" })).toBeVisible();
  // The shown objectives span (60, -60) to (145, -55): the camera moves onto them.
  await expect.poll(() => [param("x"), param("y")]).not.toEqual(before);
  await expect.poll(() => inOpenMap(60, -60) && inOpenMap(145, -55)).toBe(true);
});

test("in All regions, unrelated quests of one title read their region, and only parts say Part", async () => {
  vi.restoreAllMocks();
  const sameTitle = {
    ...TWO_REGIONS,
    [STRINGS_FILE]: {
      locale: "en",
      strings: {
        ...(TWO_REGIONS[STRINGS_FILE] as { strings: Record<string, string> }).strings,
        "9000002": "The Fixture Errand",
      },
    },
  };
  serve(sameTitle);
  recordImages();
  await open("/fixture-land?x=0&y=0&res=4");
  await panel().getByRole("radio", { name: en.quests.scopeAll }).click();
  for (const region of ["Fixture Land", "Other Land"]) {
    const row = panel().getByRole("button", {
      name: `The Fixture Errand (${region})`,
      exact: true,
    });
    await expect.element(row).toBeVisible();
    await expect
      .element(row)
      .not.toHaveAttribute("aria-description", expect.stringContaining("Part"));
    await expect
      .element(
        panel().getByRole("checkbox", {
          name: `Mark quest as done: The Fixture Errand (${region})`,
          exact: true,
        }),
      )
      .toBeVisible();
  }
});

// East of the region's art, so the camera can bring it to the right edge without stopping at the region's end.
const eastern = featureJson("fixture_east", "RoadSign", 320, -60, { nameStringId: "9000000" });
const EAST = [320, -60] as const;

// Where the URL's camera draws the world point (x, y) on the screen.
const screenOf = ([x, y]: readonly [number, number]): readonly [number, number] => {
  const [cx, cy, res] = ["x", "y", "res"].map((key) => Number(param(key)));
  const box = bounds(map().element());
  return [
    box.left + box.width / 2 + (x - (cx ?? 0)) / (res ?? 1),
    box.top + box.height / 2 - (y - (cy ?? 0)) / (res ?? 1),
  ];
};

// Moves the camera so the world point (x, y) shows at the screen point (left, top).
const showAt = async (
  router: Awaited<ReturnType<typeof openApp>>["router"],
  [x, y]: readonly [number, number],
  [left, top]: readonly [number, number],
): Promise<void> => {
  const res = Number(param("res"));
  const box = bounds(map().element());
  await router.navigate({
    to: "/$region",
    params: { region: "fixture-land" },
    search: (prev) => ({
      ...prev,
      x: x - (left - box.left - box.width / 2) * res,
      y: y + (top - box.top - box.height / 2) * res,
    }),
    replace: true,
  });
  await settled();
  const [shownX, shownY] = screenOf([x, y]);
  expect(shownX).toBeCloseTo(left, 0);
  expect(shownY).toBeCloseTo(top, 0);
};
const overviewCover = () => {
  const cover = page
    .getByRole("button", { name: en.overview.show })
    .element()
    .closest("[data-map-cover]");
  if (cover === null) throw new Error("Expected the overview's box");
  return bounds(cover);
};
const openEastern = async () => {
  localStorage.setItem("atlas.legendOpen", "false");
  serve({ ...FILES, [FEATURE_FILE]: { region: "fixture-land", features: [eastern] } });
  await page.viewport(1366, 768);
  const opened = await openApp(`/fixture-land?x=320&y=-60&res=1&sel=${eastern.id}`);
  await expect.element(card()).toBeVisible();
  await expect.element(page.getByRole("button", { name: en.overview.show })).toBeVisible();
  await settled();
  return opened.router;
};

test("a selected place under the overview inset stays there when Q opens the journal", async () => {
  const router = await openEastern();
  const inset = overviewCover();
  await showAt(router, EAST, [(inset.left + inset.right) / 2, inset.top + 40]);
  const before = location.search;
  await userEvent.keyboard("q");
  await expect.element(panel()).toBeVisible();
  await settled();
  expect(location.search).toBe(before);
});

test("N and Shift+N step through the quest starts the map draws with the pins, each opening its card", async () => {
  // The two starts and the signpost south of them lie in the open part of the map at 1 m per px.
  await page.viewport(1920, 1080);
  const { entry, ...art } = artIndexFiles(["QuestAvailable", "QuestAvailableHoS", "RoadSign"], []);
  serve({
    ...FILES,
    ...art,
    "/atlas.json": { ...ATLAS, ...entry },
    [FEATURE_FILE]: {
      region: "fixture-land",
      features: [featureJson("south", "RoadSign", 160, -120)],
    },
  });
  answerArtImages();
  const regionMap = watchRegionMap();
  await open("/fixture-land?x=100&y=-90&res=1");
  await expect.element(map()).toBeVisible();
  await expect
    .poll(() => drawnStops(regionMap()))
    .toEqual(expect.arrayContaining([Q1, Q2, "fixture-land/RoadSign/south"]));
  map().element().focus();
  const status = page.getByRole("status").filter({ hasText: /in view$/ });
  await userEvent.keyboard("n");
  await expect.poll(() => param("start")).toBe(Q1);
  await expect.element(status).toHaveTextContent("The Fixture Errand: quest start 1 of 3 in view");
  const startCard = page.getByRole("region", { name: en.quests.startCard });
  const close = startCard.getByRole("button", { name: en.feature.close, exact: true });
  await expect.element(close).toBeVisible();
  const { width, height } = close.element().getBoundingClientRect();
  expect([width, height]).toEqual([44, 44]);
  await userEvent.keyboard("n");
  await expect.poll(() => param("start")).toBe(Q2);
  await expect
    .element(status)
    .toHaveTextContent("The Fixture Contract: quest start 2 of 3 in view");
  await userEvent.keyboard("n");
  await expect.poll(() => param("sel")).toBe("fixture-land/RoadSign/south");
  expect(param("start")).toBeNull();
  await userEvent.keyboard("{Shift>}n{/Shift}{Shift>}n{/Shift}");
  await expect.poll(() => param("start")).toBe(Q1);
  await expect.element(map()).toHaveFocus();
});

test("N leaves out the open quest's own start, which the journal holds, and keeps the journal open", async () => {
  await page.viewport(1920, 1080);
  const { entry, ...art } = artIndexFiles(["QuestAvailable", "QuestAvailableHoS", "RoadSign"], []);
  serve({
    ...FILES,
    ...art,
    "/atlas.json": { ...ATLAS, ...entry },
    [FEATURE_FILE]: {
      region: "fixture-land",
      features: [featureJson("south", "RoadSign", 160, -120)],
    },
  });
  answerArtImages();
  const regionMap = watchRegionMap();
  await open(`/fixture-land?quest=${Q1}&x=100&y=-90&res=1`);
  await expect.element(map()).toBeVisible();
  await expect.poll(() => drawnStops(regionMap())).toContain("fixture-land/RoadSign/south");
  map().element().focus();
  await settled();
  await userEvent.keyboard("n");
  await expect.poll(() => param("sel")).toBe("fixture-land/RoadSign/south");
  await expect
    .element(page.getByRole("status").filter({ hasText: /in view$/ }))
    .toHaveTextContent("south: pin 1 of 1 in view");
  expect(param("quest")).toBe(Q1);
  await expect.element(panel()).toBeVisible();
});
