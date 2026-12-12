// The fidelity check: compares the built app's pins and elements with reference renders of the game's
// originals by the method of docs/ui.md section 11, and writes the numbers and the pictures for the
// owner. Needs the game and the reference folder, which never enter the repository; without them it
// says it was skipped and exits 0.
//
// Run: pnpm run fidelity -- --base-url <origin> [--out <folder>] [--group <regular expression>]
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { type Browser, type BrowserContext, chromium, type Page } from "@playwright/test";
import { Schema } from "effect";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { overlaps, realPath, within } from "../paths.ts";
import {
  blankOut,
  borderMedian,
  type Box,
  crop,
  decodePng,
  type Rgba,
  toDevicePixels,
} from "./image.ts";
import {
  type FidelityEntry,
  type FidelityExemption,
  type FidelityManifest,
  type FidelityRatio,
  FidelityRatio as FidelityRatioSchema,
  loadManifest,
  referenceFile,
} from "./manifest.ts";
import {
  compare,
  type Comparison,
  type CompareOptions,
  judge,
  type Judgement,
  type Metrics,
  percent,
} from "./metrics.ts";
import { contactSheet, triptych } from "./sheets.ts";

const SKIPPED = "fidelity skipped: set ATLAS_GAME_ROOT and ATLAS_FIDELITY_REFERENCE";
const USAGE =
  "usage: node tools/fidelity/run.ts --base-url <origin> [--out <folder>] [--group <regular expression>]";
const DEFAULT_OUT = "reference/fidelity";
/** The repository this file is in. */
const REPOSITORY = resolve(import.meta.dirname, "../..");
const RATIOS = FidelityRatioSchema.literals;
const VIEWPORT = { width: 1920, height: 1080 } as const;
/** The region page photographed for the owner at its start camera, when the atlas lists it. */
const PREFERRED_REGION = "velen-novigrad";
/** The part of `atlas.json` the run reads. */
const AtlasRegions = Schema.Struct({ regions: Schema.Array(Schema.Struct({ id: Schema.String })) });
/** The boxes that must each have an entry for every ratio, or an exemption. */
const COVERED = /^(pins|frames|symbols|world)\//;
/**
 * The colour a transparent reference and the app's element are put over for SSIM: the map's base
 * colour of the fidelity prototype, whose numbers are section 11's.
 */
const PARCHMENT = [138, 115, 80] as const;
/** How long the components page may take to draw its canvases, ms. */
const DRAW_TIMEOUT = 15_000;
/** A box whose canvas still has its default size and no style: its picture was never drawn. */
const UNDRAWN = "[data-fidelity]:has(canvas:not([style*=width]))";

type Status = "within" | "outside" | "open" | "failed";

export interface Result {
  readonly id: string;
  readonly group: string;
  readonly ratio: FidelityRatio;
  readonly status: Status;
  /** Absent when the capture failed. */
  readonly metrics?: Omit<Metrics, "window">;
  /** Why the entry is outside its thresholds, or why its capture failed. */
  readonly failures: ReadonlyArray<string>;
  readonly open?: string;
}

export interface Uncovered {
  readonly name: string;
  readonly ratio: FidelityRatio;
}

/** The command line's options; a leading `--`, which `pnpm run fidelity -- …` passes on, is dropped. */
export function optionsOf(argv: ReadonlyArray<string>) {
  const args = argv[0] === "--" ? argv.slice(1) : [...argv];
  return parseArgs({
    args,
    options: {
      "base-url": { type: "string" },
      out: { type: "string" },
      group: { type: "string" },
    },
  }).values;
}

/**
 * Why the run must not empty `out`, or undefined when it may. `out` must not be the repository or
 * one of its ancestors, must not hold the working folder, must not be, hold or lie inside a kept
 * folder (the reference folder, the game root) or `reference/ui-reference`, and must lie outside
 * the repository or strictly inside its git-ignored `reference/` folder. Each rule is checked on
 * the paths as written and where links and junctions lead, so the answer does not depend on the
 * working folder beyond the rule about it. All paths are absolute.
 */
export function unsafeOut(
  out: string,
  folders: {
    readonly repository: string;
    readonly cwd: string;
    readonly kept: ReadonlyArray<string>;
  },
): string | undefined {
  const forms = (path: string): ReadonlyArray<string> => [path, realPath(path)];
  const outs = forms(out);
  const holds = (folder: string): boolean =>
    outs.some((form) => forms(folder).some((other) => within(form, other)));
  if (holds(folders.repository)) return `--out ${out} holds the repository`;
  if (holds(folders.cwd)) return `--out ${out} holds the working folder`;
  for (const repository of forms(folders.repository)) {
    const ignored = join(repository, "reference");
    const misplaced = outs.some(
      (form) =>
        within(repository, form) && (!within(ignored, form) || relative(ignored, form) === ""),
    );
    if (misplaced) {
      return `--out ${out} is in the repository but not inside its git-ignored reference/ folder`;
    }
  }
  const kept = [...folders.kept, join(folders.repository, "reference", "ui-reference")];
  const overlapping = kept.find((folder) => overlaps(folder, out));
  return overlapping === undefined ? undefined : `--out ${out} overlaps ${overlapping}`;
}

/** A name safe as one path segment. */
const slug = (text: string): string =>
  text.replaceAll(/[^A-Za-z0-9_.-]+/g, "-").replaceAll(/^-|-$/g, "");

const judgementAt = (entry: FidelityEntry, ratio: FidelityRatio): Judgement | undefined => {
  const { judgement } = entry;
  if (judgement._tag === "Fixed") return judgement;
  const calibration = judgement.calibration[`${ratio}`];
  return calibration === undefined
    ? undefined
    : { _tag: "Calibrated", pixel: judgement.pixel, calibration };
};

/**
 * The two images and the options one entry is compared with at one ratio: the app's capture cut to
 * `targetCrop`, the `exclude` rectangles blanked (in the app's image only against an opaque
 * reference), and the background. A screenshot reference (a `Fixed` judgement) is opaque: the
 * app's image is put over the colour round the element, and only its footprint is compared.
 */
export function comparisonInputs(
  entry: FidelityEntry,
  ratio: FidelityRatio,
  judgement: Judgement,
  reference: Rgba,
  capture: Rgba,
): { readonly reference: Rgba; readonly app: Rgba; readonly options: CompareOptions } {
  const opaque = judgement._tag === "Fixed";
  const excluded = (entry.exclude ?? []).map((box) => toDevicePixels(box, ratio));
  const app =
    entry.targetCrop === undefined
      ? capture
      : crop(capture, toDevicePixels(entry.targetCrop, ratio));
  return {
    reference: opaque ? reference : blankOut(reference, excluded),
    app: blankOut(app, excluded),
    options: {
      pixel: judgement.pixel,
      align: entry.align,
      radius: entry.radius,
      background: entry.background ?? (opaque ? borderMedian(reference) : PARCHMENT),
      opaque,
    },
  };
}

/**
 * Where a box lies in its element screenshot, in device pixels, from its rectangle in CSS px of the
 * document. Playwright clips an element screenshot to the whole CSS pixels round that rectangle,
 * while Chromium paints a canvas at its position rounded to whole CSS px, times the ratio (measured
 * with Playwright 1.65.2's Chromium at ratios 1 to 3); so a box at a fractional CSS position lies up to one CSS px
 * inside its capture, and is cut out here.
 */
export function boxInCapture(rect: Box, ratio: number): Box {
  const clipX = Math.floor(rect.x + 1e-3);
  const clipY = Math.floor(rect.y + 1e-3);
  const x = Math.round(rect.x);
  const y = Math.round(rect.y);
  return {
    x: (x - clipX) * ratio,
    y: (y - clipY) * ratio,
    width: (Math.round(rect.x + rect.width) - x) * ratio,
    height: (Math.round(rect.y + rect.height) - y) * ratio,
  };
}

function atlasUrl(baseUrl: string, path: string): URL {
  const base = new URL(baseUrl);
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  return new URL(path.replace(/^\//, ""), base);
}

/** The region page to photograph: Velen and Novigrad, or the atlas's first region without it. */
async function regionToShow(baseUrl: string): Promise<string> {
  const response = await fetch(atlasUrl(baseUrl, "atlas.json"));
  if (!response.ok) throw new Error(`/atlas.json answered ${response.status}`);
  const { regions } = Schema.decodeUnknownSync(AtlasRegions)(await response.json());
  const ids = regions.map((region) => region.id);
  const id = ids.includes(PREFERRED_REGION) ? PREFERRED_REGION : ids[0];
  if (id === undefined) throw new Error("/atlas.json lists no region");
  return id;
}

/** Waits until the page's fonts are ready and every image is decoded. */
async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle");
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((image) => image.decode()));
  });
}

const boxNames = (page: Page, selector: string): Promise<ReadonlyArray<string>> =>
  page
    .locator(selector)
    .evaluateAll((boxes) => boxes.map((box) => box.getAttribute("data-fidelity") ?? ""));

interface DesignPage {
  readonly page: Page;
  /** Every box name on the page. */
  readonly names: ReadonlyArray<string>;
  /** The boxes whose canvas was not drawn within `DRAW_TIMEOUT`; their capture fails. */
  readonly undrawn: ReadonlySet<string>;
}

/**
 * Opens `/design` and waits until it is drawn: the network idle, the fonts ready, every image
 * decoded and every canvas in a box sized by its picture, for at most `DRAW_TIMEOUT`.
 */
async function openDesign(context: BrowserContext, baseUrl: string): Promise<DesignPage> {
  const page = await context.newPage();
  await page.goto(atlasUrl(baseUrl, "design").href);
  await settle(page);
  const drawn = await page
    .waitForFunction((selector) => document.querySelector(selector) === null, UNDRAWN, {
      timeout: DRAW_TIMEOUT,
    })
    .then(
      () => true,
      () => false,
    );
  const undrawn = new Set(drawn ? [] : await boxNames(page, UNDRAWN));
  return { page, names: await boxNames(page, "[data-fidelity]"), undrawn };
}

/** Opens an app page and waits until its map is visible, the network idle and the fonts ready. */
async function openMapPage(context: BrowserContext, baseUrl: string, path: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(atlasUrl(baseUrl, path).href);
  await page.getByRole("application", { name: en.map.label, exact: true }).waitFor();
  await settle(page);
  return page;
}

interface RatioPages {
  readonly design: DesignPage;
  /** The pages of `Screen` targets, by path, opened when first needed. */
  readonly screens: Map<string, Page>;
}

/** The app's image of an entry's target at `ratio`, the ratio of the pages. */
async function capture(
  pages: RatioPages,
  context: BrowserContext,
  baseUrl: string,
  entry: FidelityEntry,
  ratio: FidelityRatio,
): Promise<Rgba> {
  const { target } = entry;
  if (target._tag === "Box") {
    if (pages.design.undrawn.has(target.name)) {
      throw new Error(`the box ${target.name} was not drawn within ${DRAW_TIMEOUT / 1000} s`);
    }
    const box = pages.design.page.locator(`[data-fidelity=${JSON.stringify(target.name)}]`);
    const found = await box.count();
    if (found !== 1) throw new Error(`the box ${target.name} is on /design ${found} times`);
    const shot = await decodePng(
      await box.screenshot({ omitBackground: true, animations: "disabled" }),
    );
    const rect = await box.evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x: x + window.scrollX, y: y + window.scrollY, width, height };
    });
    const inside = boxInCapture(rect, ratio);
    const whole =
      inside.x === 0 &&
      inside.y === 0 &&
      inside.width === shot.width &&
      inside.height === shot.height;
    return whole ? shot : crop(shot, inside);
  }
  let page = pages.screens.get(target.path);
  if (page === undefined) {
    page = await openMapPage(context, baseUrl, target.path);
    pages.screens.set(target.path, page);
  }
  return decodePng(await page.screenshot({ clip: target.crop, animations: "disabled" }));
}

/** Compares one entry at one ratio and writes its triptych. */
async function measure(
  pages: RatioPages,
  context: BrowserContext,
  options: { readonly baseUrl: string; readonly reference: string; readonly out: string },
  entry: FidelityEntry,
  ratio: FidelityRatio,
): Promise<{ readonly result: Result; readonly picture?: Uint8Array }> {
  const base = {
    id: entry.id,
    group: entry.group,
    ratio,
    ...(entry.open === undefined ? {} : { open: entry.open }),
  };
  const judgement = judgementAt(entry, ratio);
  let comparison: Comparison;
  try {
    if (judgement === undefined) throw new Error(`no calibration for ratio ${ratio}`);
    const inputs = comparisonInputs(
      entry,
      ratio,
      judgement,
      await decodePng(join(options.reference, referenceFile(entry, ratio))),
      await capture(pages, context, options.baseUrl, entry, ratio),
    );
    comparison = compare(inputs.reference, inputs.app, inputs.options);
  } catch (error) {
    const reason = error instanceof Error ? (error.message.split("\n")[0] ?? "") : String(error);
    return { result: { ...base, status: "failed", failures: [reason] } };
  }
  const failures = judge(comparison.metrics, judgement);
  const status: Status =
    entry.open !== undefined ? "open" : failures.length === 0 ? "within" : "outside";
  const { window: _window, ...metrics } = comparison.metrics;
  const caption = [
    `${entry.id} @${ratio}  share ${percent(metrics.share)}  SSIM ${metrics.ssim.toFixed(4)}  ${status}`,
    ...failures,
  ].join("\n");
  const picture = await triptych(comparison, caption);
  const folder = join(options.out, slug(entry.group));
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${slug(entry.id)}@${ratio}.png`), picture);
  return { result: { ...base, status, metrics, failures }, picture };
}

/** The boxes on `/design` that need an entry at this ratio and have neither one nor an exemption. */
export function uncovered(
  manifest: FidelityManifest,
  names: ReadonlyArray<string>,
  ratio: FidelityRatio,
): ReadonlyArray<Uncovered> {
  const covered = new Set([
    ...manifest.entries
      .filter((entry) => entry.ratios.includes(ratio))
      .flatMap((entry) => (entry.target._tag === "Box" ? [entry.target.name] : [])),
    ...(manifest.exemptions ?? []).map((exemption) => exemption.box),
  ]);
  return names
    .filter((name) => COVERED.test(name) && !covered.has(name))
    .map((name) => ({ name, ratio }));
}

/** The groups of the results, in the order they first appear. */
const groupsOf = (results: ReadonlyArray<Result>): ReadonlyArray<string> => [
  ...new Set(results.map((result) => result.group)),
];

/** The counts of one group at one ratio, or undefined when it has no result there. */
function cellOf(
  results: ReadonlyArray<Result>,
  group: string,
  ratio: FidelityRatio,
): { readonly within: number; readonly open: number; readonly compared: number } | undefined {
  const these = results.filter((result) => result.group === group && result.ratio === ratio);
  if (these.length === 0) return undefined;
  return {
    within: these.filter((result) => result.status === "within").length,
    open: these.filter((result) => result.status === "open").length,
    compared: these.length,
  };
}

/** `<group> @<ratio>: within <n> of <m>, open <k>`, one per group and ratio with an entry. */
export function summaryLines(results: ReadonlyArray<Result>): ReadonlyArray<string> {
  return groupsOf(results).flatMap((group) =>
    RATIOS.flatMap((ratio) => {
      const cell = cellOf(results, group, ratio);
      return cell === undefined
        ? []
        : [`${group} @${ratio}: within ${cell.within} of ${cell.compared}, open ${cell.open}`];
    }),
  );
}

const escapeCell = (text: string): string => text.replaceAll("|", "\\|").replaceAll("\n", " ");

/** The tables of docs/ui.md section 11.6, the exemptions and the boxes not compared. */
export function resultsMarkdown(report: {
  readonly date: string;
  readonly results: ReadonlyArray<Result>;
  readonly exemptions: ReadonlyArray<FidelityExemption>;
  readonly notCompared: ReadonlyArray<Uncovered>;
  readonly unknownExemptions: ReadonlyArray<string>;
}): string {
  const { results } = report;
  const lines = [
    `# Fidelity check, ${report.date}`,
    "",
    "Within of compared at each ratio, and open.",
    "",
  ];
  lines.push("| Group | @1 | @2 | @3 |", "|---|---|---|---|");
  for (const group of groupsOf(results)) {
    const cells = RATIOS.map((ratio) => {
      const cell = cellOf(results, group, ratio);
      if (cell === undefined) return "—";
      return `${cell.within}/${cell.compared}${cell.open > 0 ? `, open ${cell.open}` : ""}`;
    });
    lines.push(`| ${escapeCell(group)} | ${cells.join(" | ")} |`);
  }
  const notWithin = results.filter((result) => result.status !== "within");
  if (notWithin.length > 0) {
    lines.push(
      "",
      "## Outside, open or not measured",
      "",
      "| Entry | Ratio | Result | Share | SSIM | Offset | Cause |",
      "|---|---|---|---|---|---|---|",
    );
    for (const result of notWithin) {
      const { metrics } = result;
      const numbers =
        metrics === undefined
          ? ["—", "—", "—"]
          : [percent(metrics.share), metrics.ssim.toFixed(4), metrics.offset.join(", ")];
      const cause = [...(result.open === undefined ? [] : [result.open]), ...result.failures];
      lines.push(
        `| ${escapeCell(result.id)} | ${result.ratio} | ${result.status} | ${numbers.join(" | ")} | ${escapeCell(cause.join("; "))} |`,
      );
    }
  }
  if (report.exemptions.length > 0) {
    lines.push("", "## Exempt, not compared", "", "| Box | Section | Reason |", "|---|---|---|");
    for (const { box, section, reason } of report.exemptions) {
      lines.push(`| ${escapeCell(box)} | ${escapeCell(section)} | ${escapeCell(reason)} |`);
    }
  }
  if (report.unknownExemptions.length > 0) {
    lines.push("", "## Exemptions for boxes not on `/design`", "");
    for (const box of report.unknownExemptions) lines.push(`- ${box}`);
  }
  if (report.notCompared.length > 0) {
    lines.push("", "## Not compared: boxes on `/design` without an entry", "");
    for (const { name, ratio } of report.notCompared) lines.push(`- ${name} @${ratio}`);
  }
  return `${lines.join("\n")}\n`;
}

interface RunOptions {
  readonly baseUrl: string;
  readonly out: string;
  readonly reference: string;
  readonly group: RegExp;
}

/**
 * Runs the check; resolves to true when every entry is within or open, every box compared or
 * exempt, and every exemption names a box on `/design`.
 */
async function runFidelity(options: RunOptions): Promise<boolean> {
  const manifest = await loadManifest(options.reference);
  const exemptions = manifest.exemptions ?? [];
  const entries = manifest.entries.filter((entry) => options.group.test(entry.group));
  rmSync(options.out, { recursive: true, force: true });
  const screens = join(options.out, "screens");
  mkdirSync(screens, { recursive: true });
  const results: Array<Result> = [];
  const notCompared: Array<Uncovered> = [];
  const unknownExemptions = new Set<string>();
  const regionId = await regionToShow(options.baseUrl);
  const browser: Browser = await chromium.launch();
  try {
    for (const ratio of RATIOS) {
      const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: ratio });
      try {
        const design = await openDesign(context, options.baseUrl);
        await design.page.screenshot({
          path: join(screens, `design@${ratio}.png`),
          fullPage: true,
          animations: "disabled",
        });
        const region = await openMapPage(context, options.baseUrl, `/${regionId}`);
        await region.screenshot({
          path: join(screens, `${regionId}@${ratio}.png`),
          fullPage: true,
        });
        await region.close();
        // Each box is captured with its own alpha, and without the fixed notice over the boxes it reaches.
        await design.page.addStyleTag({
          content:
            "html, body, main { background: transparent !important; } footer { visibility: hidden !important; }",
        });
        notCompared.push(...uncovered(manifest, design.names, ratio));
        for (const { box } of exemptions) {
          if (!design.names.includes(box)) unknownExemptions.add(box);
        }
        const pages: RatioPages = { design, screens: new Map() };
        const pictures = new Map<string, Array<Uint8Array>>();
        for (const entry of entries) {
          if (!entry.ratios.includes(ratio)) continue;
          const { result, picture } = await measure(pages, context, options, entry, ratio);
          results.push(result);
          if (picture !== undefined) {
            const group = pictures.get(entry.group);
            if (group === undefined) pictures.set(entry.group, [picture]);
            else group.push(picture);
          }
        }
        const sheets = join(options.out, "sheets");
        mkdirSync(sheets, { recursive: true });
        for (const [group, triptychs] of pictures) {
          writeFileSync(join(sheets, `${slug(group)}@${ratio}.png`), await contactSheet(triptychs));
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }

  const date = new Date().toISOString().slice(0, 10);
  const report = {
    date,
    baseUrl: options.baseUrl,
    results,
    exemptions,
    notCompared,
    unknownExemptions: [...unknownExemptions],
  };
  writeFileSync(join(options.out, "results.json"), `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(join(options.out, "results.md"), resultsMarkdown(report));
  for (const line of summaryLines(results)) console.log(line);
  console.log(
    `exempt: ${exemptions.length} boxes, not compared (listed with their reasons in results.md)`,
  );
  for (const box of unknownExemptions) console.log(`exemption for a box not on /design: ${box}`);
  for (const { name, ratio } of notCompared) console.log(`not compared: ${name} @${ratio}`);
  const failing = results.filter(
    (result) => result.status === "outside" || result.status === "failed",
  );
  for (const result of failing) {
    console.log(`${result.status}: ${result.id} @${result.ratio}: ${result.failures.join("; ")}`);
  }
  return failing.length === 0 && notCompared.length === 0 && unknownExemptions.size === 0;
}

async function main(): Promise<number> {
  const gameRoot = process.env["ATLAS_GAME_ROOT"];
  const reference = process.env["ATLAS_FIDELITY_REFERENCE"];
  if (gameRoot === undefined || gameRoot === "" || reference === undefined || reference === "") {
    console.log(SKIPPED);
    return 0;
  }
  let values: ReturnType<typeof optionsOf>;
  try {
    values = optionsOf(process.argv.slice(2));
  } catch (error) {
    console.error(`${error instanceof Error ? error.message : String(error)}\n${USAGE}`);
    return 1;
  }
  const baseUrl = values["base-url"];
  if (baseUrl === undefined) {
    console.error(USAGE);
    return 1;
  }
  const out = resolve(values.out ?? DEFAULT_OUT);
  const unsafe = unsafeOut(out, {
    repository: REPOSITORY,
    cwd: process.cwd(),
    kept: [resolve(reference), resolve(gameRoot)],
  });
  if (unsafe !== undefined) {
    console.error(`fidelity: ${unsafe}; choose another --out`);
    return 1;
  }
  try {
    const passed = await runFidelity({
      baseUrl,
      out,
      reference: resolve(reference),
      group: new RegExp(values.group ?? ""),
    });
    return passed ? 0 : 1;
  } catch (error) {
    console.error(`fidelity failed: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = await main();
}
