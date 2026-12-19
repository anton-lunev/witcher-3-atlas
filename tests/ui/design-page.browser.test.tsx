/// <reference types="@vitest/browser-playwright" />
import { createAgent } from "@ui-sdk/react/agent";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cdp, page } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { UI_SYMBOL_NAMES } from "../../src/ui/ui-element-names.ts";
import { allLoaded, answerArtImages, artImages, artIndexFiles, serve } from "../browser.ts";
import { openApp, restoreUrl, saveUrl } from "../open-app.ts";

// The names the fidelity check compares the boxes under (Plan 04, Task 1).
const NAMES = [
  "shell/tab/selected",
  "shell/notice/rest",
  "shell/region-name/rest",
  "button/text/rest",
  "button/text/hover",
  "button/text/pressed",
  "button/text/disabled",
  "button/text/focus",
  "field/filter/rest",
  "field/text/rest",
  "field/number/rest",
  "select/default/rest",
  "select/chip/rest",
  "menu/control/rest",
  "menu/touch/rest",
  "menu/region/rest",
  "legend/row/shown",
  "legend/row/hidden",
  "legend/row/focus",
  "legend/quest-type/main",
  "legend/quest-type/secondary",
  "legend/quest-type/contract",
  "legend/quest-type/treasure-hunt",
  "quests/header/rest",
  "quests/header/over",
  "quests/header/open",
  "quests/header/focus",
  "quests/row/rest",
  "quests/row/focus",
  "quests/detail/main",
  "quests/objective/rest",
  "quests/objective/focus",
  "quests/tracker/box",
  "quests/tracker/row",
  "quests/tracker/highlighted",
  "card/feature/rest",
  "view/header/rest",
  "disclosure/action/open",
  "list/rows/rest",
  "search/field/rest",
  "search/field/focus",
  "search/field/placeholder",
  "search/list/active",
  "keys/hint/rest",
  "dialog/shortcuts/rest",
  "dialog/checkRow/off",
  "dialog/checkRow/on",
  "dialog/checkRow/focus",
  ...[
    "frameMap",
    "frameInput",
    "frameInputArea",
    "frameDialog",
    "frameKey",
    "frameCheckRow",
    "frameSelectMap",
    "frameHeader",
    "frameHeaderDown",
    "frameHeaderFocus",
    "frameSelectJournal",
    "frameSelectObjective",
    "frameSelectTracker",
  ].map((frame) => `frames/${frame}/rest`),
  ...UI_SYMBOL_NAMES.map((name) => `symbols/${name}/rest`),
  "pins/badge/rest",
  "pins/cluster-one-type/rest",
  "pins/level-below/rest",
  "pins/level-above/rest",
  "pins/label/rest",
];
const box = (name: string) => document.querySelectorAll(`[data-fidelity="${name}"]`);
const heading = () => page.getByRole("heading", { level: 2, name: en.design.title });

const openDesign = async () => {
  await openApp("/design");
  await expect.element(heading()).toBeVisible();
};

beforeEach(() => {
  saveUrl();
  // Every file answers 404: the pages under test need no data.
  serve({});
});
afterEach(() => {
  vi.restoreAllMocks();
  restoreUrl();
});

test("the design page lists each sample once and keeps all four list rows inert", async () => {
  await openDesign();
  expect(NAMES.filter((name) => box(name).length !== 1)).toEqual([]);
  const sample = box("list/rows/rest")[0]!;
  expect(sample.hasAttribute("inert")).toBe(true);
  expect(sample.hasAttribute("data-agent-hidden")).toBe(true);
  expect(sample.querySelectorAll("button")).toHaveLength(4);
});

test("each check control has an off and on sample outside the agent's controls", async () => {
  await openDesign();
  for (const variant of [
    "tool",
    "legend",
    "layer",
    "dialog",
    "action",
    "action-compact",
    "dense",
  ]) {
    for (const state of ["off", "on"]) {
      const name = `check/${variant}/${state}`;
      const sample = box(name);
      expect(sample, name).toHaveLength(1);
      const check = sample[0]?.querySelector('[role="checkbox"]');
      expect(check?.getAttribute("aria-checked"), name).toBe(String(state === "on"));
    }
  }
  expect(
    createAgent()
      .snapshot()
      .filter((entry) => entry.component === "checkbox"),
  ).toEqual([]);
});

test("the sample fields and open select stay outside the agent's controls", async () => {
  await openDesign();
  const filter = page.getByRole("searchbox", { name: en.items.browse.filter });
  await filter.fill("root");
  await expect.element(filter).toHaveValue("root");
  const text = page.getByRole("textbox", { name: en.region.currentMap });
  await expect.element(text).toHaveValue(en.design.sampleLabel);
  await expect.element(text).toHaveAttribute("readonly");
  const number = page.getByRole("textbox", { name: en.items.browse.levelFrom });
  await expect.element(number).toHaveValue("12");
  const full = page.getByRole("combobox", { name: en.save.picker, exact: true });
  const chip = page.getByRole("combobox", { name: en.save.pickerCompact });
  await chip.click();
  const manual = page.getByRole("option", { name: en.save.manualOnly });
  await expect.element(manual).toBeVisible();
  const labels = createAgent()
    .snapshot()
    .map((entry) => entry.label);
  for (const label of [
    en.items.browse.filter,
    en.region.currentMap,
    en.items.browse.levelFrom,
    en.save.picker,
    en.save.pickerCompact,
  ]) {
    expect(labels).not.toContain(label);
  }
  await manual.click();
  await expect.element(full).toHaveTextContent(en.save.manualOnly);
  await expect.element(chip).toHaveTextContent(en.save.manualOnly);
});

test("the menu samples stay out of the agent's controls", async () => {
  await openDesign();
  for (const size of ["control", "touch", "region"]) {
    const sample = box(`menu/${size}/rest`)[0];
    expect(sample?.hasAttribute("data-agent-hidden"), size).toBe(true);
  }
});

test("the disclosure sample opens by default and stays out of the agent's controls", async () => {
  await openDesign();
  const trigger = page.getByRole("button", { name: en.mapKey.heading });
  await expect.element(trigger).toHaveAttribute("aria-expanded", "true");
  await expect.element(page.getByText(en.mapKey.group)).toBeVisible();
  expect(
    createAgent()
      .snapshot()
      .map((entry) => entry.label),
  ).not.toContain(en.mapKey.heading);
  await trigger.click();
  await expect.element(page.getByText(en.mapKey.group)).not.toBeInTheDocument();
});

const serveArt = () => {
  const { entry, ...indexes } = artIndexFiles(
    ["RoadSign"],
    ["legendArrowLeft", "legendArrowRight", "legendDisabled", "checkOn"],
  );
  serve({
    "/atlas.json": {
      schemaVersion: 1,
      gameBuild: "0.0.0.1",
      regions: [],
      locales: [],
      coverage: "data/coverage.dddddddddddddddd.json",
      legend: "data/legend.eeeeeeeeeeeeeeee.json",
      ...entry,
    },
    ...indexes,
  });
  answerArtImages();
};

test("the components page draws no canvas: the game's pictures are images, its parts CSS", async () => {
  serveArt();
  await openDesign();
  const files = () => artImages().map((image) => image.dataset["artFile"]);
  // The pins at both scales and selected, the glow, the legend rows' icons and the symbols.
  await expect
    .poll(files)
    .toEqual(
      expect.arrayContaining([
        "/data/pins/RoadSign.0000000000000000.svg",
        "/data/pins/pinGlow.0000000000000000.svg",
        "/data/ui/legendArrowLeft.0000000000000000.svg",
      ]),
    );
  await expect.poll(() => allLoaded(artImages())).toBe(true);
  expect(document.querySelectorAll("canvas")).toHaveLength(0);
});

test("the highlighted tracker sample identifies the current objective", async () => {
  await openDesign();
  expect(box("quests/tracker/highlighted")[0]!.querySelector("button")).toHaveAttribute(
    "aria-current",
    "true",
  );
});

test("the pin label sample shows its label once the pin index loads", async () => {
  serveArt();
  await openDesign();
  // The box is there before the pin index loads and the label only after, so wait on the label itself.
  const label = () => box("pins/label/rest")[0]?.querySelector("span") ?? null;
  await expect.poll(() => label()?.textContent).toBe(en.design.sampleLabel);
  expect(label()!.checkVisibility()).toBe(true);
});

// Chromium's own accessibility tree, every frame of it. Vitest's role queries do not leave out an
// `inert` subtree, so they cannot show what assistive technology reaches.
const frameTree = async () => (await cdp().send("Page.getFrameTree")).frameTree;
const treeOf = async (frameId: string) =>
  (await cdp().send("Accessibility.getFullAXTree", { frameId })).nodes;
type FrameTree = Awaited<ReturnType<typeof frameTree>>;
type AXNode = Awaited<ReturnType<typeof treeOf>>[number];
const frameIds = (tree: FrameTree): string[] => [
  tree.frame.id,
  ...(tree.childFrames ?? []).flatMap(frameIds),
];
const accessibilityTree = async (): Promise<AXNode[]> =>
  (await Promise.all(frameIds(await frameTree()).map(treeOf))).flat();

test("the selected-tab sample is outside the accessibility tree", async () => {
  await openDesign();
  const nodes = await accessibilityTree();
  expect(
    nodes.some(
      (node) =>
        !node.ignored && String(node.name?.value).toLowerCase() === en.nav.map.toLowerCase(),
    ),
  ).toBe(false);
});

test("the disabled button sample is unavailable", async () => {
  await openDesign();
  const disabled = box("button/text/disabled")[0]!.querySelector("button")!;
  expect(disabled.disabled).toBe(true);
});

test("the title stays in the page and the design page has a way home", async () => {
  await openDesign();
  await expect
    .element(page.getByRole("heading", { level: 1, name: en.app.title }))
    .toBeInTheDocument();
  await expect
    .element(page.getByRole("main").getByRole("link", { name: en.nav.home }))
    .toBeVisible();
  const result = await createAgent({ allow: () => true }).act({
    steps: [{ ref: en.nav.home, action: "press" }],
  });
  expect(result.ok, result.error?.message).toBe(true);
  await expect.element(page.getByText(en.home.intro)).toBeVisible();
});
