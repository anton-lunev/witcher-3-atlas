/// <reference types="@vitest/browser-playwright" />
import { createAgent } from "@ui-sdk/react/agent";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cdp, page } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { UI_SYMBOL_NAMES } from "../../src/ui/ui-element-names.ts";
import {
  allLoaded,
  answerArtImages,
  artImages,
  artIndexFiles,
  expectHover,
  serve,
} from "../browser.ts";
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
  "menu/row/rest",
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

beforeEach(() => {
  saveUrl();
  // Every file answers 404: the pages under test need no data.
  serve({});
});
afterEach(() => {
  vi.restoreAllMocks();
  restoreUrl();
});

test("Home, dense checks and the compact picker have 44 px touch targets", async () => {
  await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true });
  try {
    await openApp("/design");
    await expect.element(heading()).toBeVisible();
    const home = page.getByRole("link", { name: en.nav.home }).element();
    const check = box("check/dense/off")[0]!.querySelector('[role="checkbox"]')!;
    const label = check.closest("label")!;
    const picker = page.getByRole("combobox", { name: en.save.pickerCompact }).element();
    for (const control of [home, label, picker]) {
      const { width, height } = control.getBoundingClientRect();
      expect.soft(width, control.tagName).toBeGreaterThanOrEqual(43.5);
      expect.soft(Math.abs(height - 44), control.tagName).toBeLessThanOrEqual(0.5);
    }
    const centre = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return rect.left + rect.width / 2;
    };
    expect(Math.abs(centre(check) - centre(label))).toBeLessThanOrEqual(0.5);
    expect(getComputedStyle(home).textDecorationLine).toBe("underline");
  } finally {
    await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false });
  }
});

test("the components page shows its heading", async () => {
  await openApp("/design");
  await expect.element(heading()).toBeVisible();
});

test("every element and state is on the page once, under its fidelity name", async () => {
  await openApp("/design");
  await expect.element(heading()).toBeVisible();
  expect(NAMES.filter((name) => box(name).length !== 1)).toEqual([]);
});

test("the four list row samples are inert UI SDK buttons outside the agent's controls", async () => {
  await openApp("/design");
  await expect.element(heading()).toBeVisible();
  const sample = box("list/rows/rest")[0]!;
  expect(sample.hasAttribute("inert")).toBe(true);
  expect(sample.hasAttribute("data-agent-hidden")).toBe(true);
  expect(sample.querySelectorAll('button[data-slot="button"]')).toHaveLength(4);
});

test("each check control has an off and on sample outside the agent's controls", async () => {
  await openApp("/design");
  await expect.element(heading()).toBeVisible();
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
  await openApp("/design");
  await expect.element(heading()).toBeVisible();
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
  expect(full.element().getBoundingClientRect().height).toBe(40);
  expect(chip.element().getBoundingClientRect().height).toBe(35);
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

test("the menu samples show all four row heights", async () => {
  await openApp("/design");
  await expect.element(heading()).toBeVisible();
  for (const [size, height] of Object.entries({ row: 32, control: 40, touch: 44, region: 48 })) {
    const sample = box(`menu/${size}/rest`)[0];
    expect(sample?.hasAttribute("data-agent-hidden"), size).toBe(true);
    expect(sample?.firstElementChild?.getBoundingClientRect().height, size).toBe(height);
  }
});

test("the disclosure sample opens by default and stays out of the agent's controls", async () => {
  await openApp("/design");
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

test("Task 8's frames are sampled at their size rounded to whole px, as the references are drawn (section 11.6)", async () => {
  await openApp("/design");
  await expect.element(heading()).toBeVisible();
  const sizes = Object.fromEntries(
    [
      "frameMap",
      "frameInput",
      "frameInputArea",
      "frameDialog",
      "frameKey",
      "frameCheckRow",
      "frameSelectMap",
    ].map((name) => {
      const sample = box(`frames/${name}/rest`)[0]?.firstElementChild?.getBoundingClientRect();
      return [name, [sample?.width, sample?.height]];
    }),
  );
  expect(sizes).toEqual({
    frameMap: [283, 58],
    frameInput: [300, 50],
    frameInputArea: [341, 49],
    frameDialog: [514, 253],
    frameKey: [38, 32],
    frameCheckRow: [760, 42],
    frameSelectMap: [348, 36],
  });
});

test("the highlighted tracker sample draws its selection frame from aria-current", async () => {
  await openApp("/design");
  await expect.element(heading()).toBeVisible();
  const button = box("quests/tracker/highlighted")[0]!.querySelector("button")!;
  const frame = () => getComputedStyle(button, "::after").visibility;
  expect(button.getAttribute("aria-current")).toBe("true");
  expect(frame()).toBe("visible");
  button.removeAttribute("aria-current");
  try {
    expect(frame()).toBe("hidden");
  } finally {
    button.setAttribute("aria-current", "true");
  }
});

test("without an extraction the cluster badge is drawn in CSS: a disc in the row band", async () => {
  await openApp("/design");
  await expect.element(heading()).toBeVisible();
  const badge = box("pins/badge/rest")[0]?.firstElementChild;
  if (!(badge instanceof HTMLElement)) throw new Error("no badge");
  const style = getComputedStyle(badge);
  const { width, height } = badge.getBoundingClientRect();
  expect([
    width,
    height,
    style.backgroundColor,
    Number.parseFloat(style.borderTopLeftRadius) > 15,
  ]).toEqual([30, 30, "rgba(0, 0, 0, 0.75)", true]);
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
  await openApp("/design");
  await expect.element(heading()).toBeVisible();
  const files = () => artImages().map((image) => image.dataset["artFile"]);
  // The pins at both scales and selected, the glow, the legend rows' icons and the symbols.
  await expect
    .poll(files)
    .toEqual(expect.arrayContaining(["/data/pins/RoadSign.0000000000000000.svg"]));
  await expect
    .poll(files)
    .toEqual(expect.arrayContaining(["/data/pins/pinGlow.0000000000000000.svg"]));
  await expect
    .poll(files)
    .toEqual(expect.arrayContaining(["/data/ui/legendArrowLeft.0000000000000000.svg"]));
  await expect.poll(() => allLoaded(artImages())).toBe(true);
  expect(document.querySelectorAll("canvas")).toHaveLength(0);
});

test("the pin label sample has the map label's size and shadow (docs/ui.md section 11.4)", async () => {
  serveArt();
  await openApp("/design");
  // The box is there before the pin index loads and the label only after, so wait on the label itself.
  const label = () => box("pins/label/rest")[0]?.querySelector("span") ?? null;
  await expect.poll(() => label()?.textContent).toBe(en.design.sampleLabel);
  expect(label()!.checkVisibility()).toBe(true);
  const style = getComputedStyle(label()!);
  // src/map/symbols.ts: 23 px under the cap height scale, a shadow of blur 2σ = 1.73 px at 1 px and 45°, twice.
  expect([style.fontSize, style.fontSizeAdjust]).toEqual(["23px", "cap-height 0.707"]);
  const shadows = style.textShadow.split(/,(?![^(]*\))/).map((shadow) => shadow.trim());
  expect(shadows).toHaveLength(2);
  for (const shadow of shadows) {
    expect(shadow.startsWith("rgb(0, 0, 0)")).toBe(true);
    const [x, y, blur] = [...shadow.matchAll(/(-?[\d.]+)px/g)].map((match) => Number(match[1]));
    expect(x).toBeCloseTo(Math.SQRT1_2, 4);
    expect(y).toBeCloseTo(Math.SQRT1_2, 4);
    expect(blur).toBeCloseTo(2 * Math.sqrt(0.75), 4);
  }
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
  await openApp("/design");
  await expect.element(heading()).toBeVisible();
  const nodes = await accessibilityTree();
  expect(
    nodes.some(
      (node) =>
        !node.ignored && String(node.name?.value).toLowerCase() === en.nav.map.toLowerCase(),
    ),
  ).toBe(false);
});

test("the held focus draws the focus outline over the generated outline-none (section 10)", async () => {
  await openApp("/design");
  await expect.element(heading()).toBeVisible();
  const outline = (element: Element) => {
    const style = getComputedStyle(element);
    return [style.outlineStyle, style.outlineWidth, style.outlineOffset];
  };
  const button = box("button/text/focus")[0]!.querySelector("button")!;
  const search = box("search/field/focus")[0]!.querySelector("input")!;
  expect([outline(button), outline(search)]).toEqual([
    ["solid", "2px", "2px"],
    ["solid", "2px", "2px"],
  ]);
});

test("the disabled states are disabled", async () => {
  await openApp("/design");
  await expect.element(heading()).toBeVisible();
  const disabled = box("button/text/disabled")[0]!.querySelector("button")!;
  expect(disabled.disabled).toBe(true);
});

test("the title stays in the page and the design page has a way home", async () => {
  await openApp("/design");
  await expect.element(heading()).toBeVisible();
  await expect
    .element(page.getByRole("heading", { level: 1, name: en.app.title }))
    .toBeInTheDocument();
  const home = page.getByRole("main").getByRole("link", { name: en.nav.home });
  await expect.element(home).toHaveAttribute("data-slot", "button");
  await expectHover(home);
  const result = await createAgent({ allow: () => true }).act({
    steps: [{ ref: en.nav.home, action: "press" }],
  });
  expect(result.ok, result.error?.message).toBe(true);
  await expect.element(page.getByText(en.home.intro)).toBeVisible();
});
