/// <reference types="@vitest/browser-playwright" />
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
  "layer/switch/regional",
  "layer/switch/outdoor",
  "layer/switch/one-available",
  "layer/switch/focus",
  "legend/row/shown",
  "legend/row/hidden",
  "legend/row/focus",
  "legend/arrows/rest",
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
  "search/field/rest",
  "search/field/focus",
  "search/field/placeholder",
  "search/list/active",
  "keys/hint/rest",
  "dialog/shortcuts/rest",
  "dialog/checkRow/off",
  "dialog/checkRow/on",
  "dialog/checkRow/focus",
  "preview/floor/rest",
  "preview/floor/pinned",
  "dialog/interior/rest",
  "dialog/interior/missing",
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
  "pins/label/rest",
];
const box = (name: string) => document.querySelectorAll(`[data-fidelity="${name}"]`);
const heading = () => page.getByRole("heading", { level: 2, name: en.design.title });
const mapTab = () => page.getByRole("banner").getByRole("link", { name: en.nav.map });

beforeEach(() => {
  saveUrl();
  // Every file answers 404: the pages under test need no data.
  serve({});
});
afterEach(() => {
  vi.restoreAllMocks();
  restoreUrl();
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

test("the selected-tab sample is out of reach: the only Map link reached by role is the banner's", async () => {
  await openApp("/design");
  await expect.element(heading()).toBeVisible();
  const nodes = await accessibilityTree();
  const byId = new Map(nodes.map((node) => [node.nodeId, node]));
  const roles = (node: AXNode | undefined): unknown[] =>
    node === undefined ? [] : [node.role?.value, ...roles(byId.get(node.parentId ?? ""))];
  // Chromium names the tab as drawn, in upper case; Vitest's role queries ignore case too.
  const named = (node: AXNode) =>
    String(node.name?.value).toLowerCase() === en.nav.map.toLowerCase();
  const links = nodes.filter((node) => !node.ignored && node.role?.value === "link" && named(node));
  expect(links.map((link) => roles(link).includes("banner"))).toEqual([true]);
});

test("the held focus draws the focus outline over the generated outline-none (section 10)", async () => {
  await openApp("/design");
  await expect.element(heading()).toBeVisible();
  const outline = (element: Element) => {
    const style = getComputedStyle(element);
    return [style.outlineStyle, style.outlineWidth, style.outlineOffset];
  };
  const button = box("button/text/focus")[0]!.querySelector("button")!;
  const arrow = box("layer/switch/focus")[0]!.querySelector("legend + button")!;
  const search = box("search/field/focus")[0]!.querySelector("input")!;
  expect([outline(button), outline(arrow), outline(search)]).toEqual([
    ["solid", "2px", "2px"],
    ["solid", "2px", "2px"],
    ["solid", "2px", "2px"],
  ]);
});

test("the disabled states are disabled", async () => {
  await openApp("/design");
  await expect.element(heading()).toBeVisible();
  const disabled = box("button/text/disabled")[0]!.querySelector("button")!;
  expect(disabled.disabled).toBe(true);
  const arrows = [...box("layer/switch/one-available")[0]!.querySelectorAll("button")];
  expect(arrows.map((arrow) => arrow.disabled)).toEqual([true, true]);
});

test("the title is in the page, and the Map tab is the current page only at home and on a region", async () => {
  const { router } = await openApp("/design");
  await expect.element(heading()).toBeVisible();
  await expect
    .element(page.getByRole("heading", { level: 1, name: en.app.title }))
    .toBeInTheDocument();
  await expect.element(mapTab()).not.toHaveAttribute("aria-current");
  await page.getByRole("link", { name: en.nav.about }).click();
  await expect
    .element(page.getByRole("heading", { level: 2, name: en.about.heading }))
    .toBeVisible();
  await expect.element(mapTab()).not.toHaveAttribute("aria-current");
  await mapTab().click();
  await expect.element(page.getByText(en.home.intro)).toBeVisible();
  await expect.element(mapTab()).toHaveAttribute("aria-current", "page");
  // The entry answers 404 here, so the region page shows its failed load: still a region page.
  await router.navigate({ to: "/$region", params: { region: "atlantis" } });
  await expect.element(page.getByText(en.region.loadFailed)).toBeVisible();
  await expect.element(mapTab()).toHaveAttribute("aria-current", "page");
});
