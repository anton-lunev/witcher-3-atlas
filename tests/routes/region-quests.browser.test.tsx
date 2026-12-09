import { Schema } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { QuestIndex, StringsFile } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { layerOf, manifestOf, recordImages, serve } from "../browser.ts";
import { resetHotkeys } from "../hotkeys.tsx";
import { floor, interior, rect } from "../builders.ts";
import { dialog, field, floorButton, openApp, restoreUrl, saveUrl } from "../open-app.ts";
import { Q1, index, strings, vaultFloor } from "../quests/data.ts";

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
const param = (key: string) => new URLSearchParams(location.search).get(key);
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
  "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": {
    ...MANIFEST,
    files: {
      ...MANIFEST.files,
      quests: "quests.0123456789abcdef.json",
      interiors: "interiors.0123456789abcdef.json",
    },
  },
  "/data/regions/fixture-land/features.0000000000000000.json": {
    region: "fixture-land",
    features: [],
  },
  "/data/regions/fixture-land/quests.0123456789abcdef.json": Schema.encodeSync(QuestIndex)(index),
  "/data/regions/fixture-land/interiors.0123456789abcdef.json": {
    region: "fixture-land",
    interiors: [VAULT],
  },
  "/data/strings/en.cccccccccccccccc.json": {
    locale: "en",
    strings: { "9000000": "Fixture Land", ...Schema.encodeSync(StringsFile)(strings).strings },
  },
};

beforeEach(async () => {
  saveUrl();
  localStorage.clear();
  await page.viewport(1280, 800);
  serve(FILES);
  recordImages();
});
afterEach(async () => {
  await resetHotkeys();
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(414, 896);
});
const open = async (url: string) => (await openApp(url)).screen;
const panel = () => page.getByRole("region", { name: en.quests.heading });
const toggle = () => page.getByRole("button", { name: en.quests.heading });

test("Q closes and opens the quest panel, like its toggle, which names the key", async () => {
  await open("/fixture-land");
  await expect.element(panel()).toBeVisible();
  await expect.element(toggle()).toHaveAttribute("aria-expanded", "true");
  await expect.element(toggle()).toHaveAttribute("aria-keyshortcuts", "Q");
  await userEvent.keyboard("q");
  await expect.element(panel()).not.toBeInTheDocument();
  await expect.element(toggle()).toHaveAttribute("aria-expanded", "false");
  await userEvent.keyboard("q");
  await expect.element(panel()).toBeVisible();
  await toggle().click();
  await expect.element(panel()).not.toBeInTheDocument();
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

test("with the panel closed, the chosen quest is tracked over the map without its hidden stages", async () => {
  await open("/fixture-land?quest=A0000000-00000000-00000000-00000001");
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
    .element(tracker.getByText("Find the strongbox in the vault."))
    .not.toBeInTheDocument();
  await userEvent.keyboard("q");
  await expect.element(tracker).not.toBeInTheDocument();
});

test("the shortcut list shows the quest shortcut", async () => {
  await open("/fixture-land");
  await expect.element(panel()).toBeVisible();
  await userEvent.keyboard("?");
  const help = page.getByRole("dialog", { name: en.shortcuts.heading });
  await expect.element(help.getByText(en.shortcuts.quests)).toBeVisible();
  await expect.element(help.getByText("Q")).toBeVisible();
});

test("quest search and objective focus each push a URL that Back can restore", async () => {
  const { router } = await openApp("/fixture-land?x=0&y=0&res=4");
  await expect.element(panel()).toBeVisible();
  await toggle().click();
  await field().fill("Fixture Errand");
  await page.getByRole("option", { name: "The Fixture Errand" }).click();
  await expect.element(panel().getByRole("heading", { name: "The Fixture Errand" })).toBeVisible();
  expect(param("quest")).toBe(Q1);
  await panel().getByRole("button", { name: "Search the old orchard." }).click();
  await expect.poll(() => [param("x"), param("y")]).toEqual(["120", "-80"]);
  router.history.back();
  await expect.poll(() => [param("quest"), param("x"), param("y")]).toEqual([Q1, "0", "0"]);
  router.history.back();
  await expect.poll(() => param("quest")).toBeNull();
});

test("the interior shows revealed markers inside the current floor's picture", async () => {
  const { router } = await openApp(`/fixture-land?quest=${Q1}`);
  await panel().getByRole("button", { name: en.quests.reveal }).click();
  router.history.push(`/fixture-land?quest=${Q1}&floor=${vaultFloor}`);
  const strongbox = dialog().getByRole("img", { name: "Find the strongbox in the vault." });
  await expect.element(strongbox).toHaveStyle({ left: "50%", top: "50%" });
  await expect
    .element(dialog().getByRole("img", { name: "Open the sealed door." }))
    .not.toBeInTheDocument();
  await floorButton(2).click();
  await expect.element(strongbox).not.toBeInTheDocument();
});
