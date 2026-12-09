// The fidelity check: compares the built app's pins and elements with reference renders of the game's
// originals by the method of docs/ui.md section 11, and writes the numbers and the pictures for the
// owner. Needs the game and the reference folder, which never enter the repository; without them it
// says it was skipped and exits 0.
//
// Run: pnpm run fidelity -- --base-url <origin> [--out <folder>] [--group <regular expression>]
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { type Browser, type BrowserContext, chromium, type Page } from "@playwright/test";
import { Schema } from "effect";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { borderMedian, decodePng, readPng, type Rgba } from "./image.ts";
import {
  type FidelityEntry,
  type FidelityManifest,
  type FidelityRatio,
  FidelityRatio as FidelityRatioSchema,
  loadManifest,
  referenceFile,
} from "./manifest.ts";
import { compare, type Comparison, judge, type Judgement, type Metrics } from "./metrics.ts";
import { contactSheet, triptych } from "./sheets.ts";

const SKIPPED = "fidelity skipped: set ATLAS_GAME_ROOT and ATLAS_FIDELITY_REFERENCE";
const USAGE =
  "usage: node tools/fidelity/run.ts --base-url <origin> [--out <folder>] [--group <regular expression>]";
const DEFAULT_OUT = "reference/fidelity";
const RATIOS = FidelityRatioSchema.literals;
const VIEWPORT = { width: 1920, height: 1080 } as const;
/** The region page photographed for the owner at its start camera, when the atlas lists it. */
const PREFERRED_REGION = "velen-novigrad";
/** The part of `atlas.json` the run reads. */
const AtlasRegions = Schema.Struct({ regions: Schema.Array(Schema.Struct({ id: Schema.String })) });
/** The boxes that must each have an entry for every ratio. */
const COVERED = /^(pins|frames|symbols)\//;
/**
 * The colour a transparent reference and the app's element are put over for SSIM: the map's base
 * colour of the fidelity prototype, whose numbers are section 11's.
 */
const PARCHMENT = [138, 115, 80] as const;
/** How long the components page may take to draw its canvases, ms. */
const DRAW_TIMEOUT = 15_000;

type Status = "within" | "outside" | "open" | "failed";

interface Result {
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

interface Uncovered {
  readonly name: string;
  readonly ratio: FidelityRatio;
}

/** True when `path` is `parent` or inside it; a path on another drive is not. */
function within(parent: string, path: string): boolean {
  const rest = relative(parent, path);
  return rest === "" || (rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest));
}

/**
 * Why the run must not empty `out`, or undefined when it may: `out` holds the working folder, or
 * overlaps the game root or the reference folder.
 */
function unsafeOut(out: string, protectedFolders: ReadonlyArray<string>): string | undefined {
  if (within(out, process.cwd())) return `--out ${out} holds the working folder`;
  const overlapping = protectedFolders.find((folder) => within(out, folder) || within(folder, out));
  return overlapping === undefined ? undefined : `--out ${out} overlaps ${overlapping}`;
}

/** A name safe as one path segment. */
const slug = (text: string): string =>
  text.replaceAll(/[^A-Za-z0-9_.-]+/g, "-").replaceAll(/^-|-$/g, "");

const percent = (value: number): string => `${(value * 100).toFixed(2)} %`;

const judgementAt = (entry: FidelityEntry, ratio: FidelityRatio): Judgement | undefined => {
  const { judgement } = entry;
  if (judgement._tag === "Fixed") return judgement;
  const calibration = judgement.calibration[`${ratio}`];
  return calibration === undefined
    ? undefined
    : { _tag: "Calibrated", pixel: judgement.pixel, calibration };
};

/** The region page to photograph: Velen and Novigrad, or the atlas's first region without it. */
async function regionToShow(baseUrl: string): Promise<string> {
  const response = await fetch(new URL("/atlas.json", baseUrl));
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

/**
 * Opens `/design` and waits until it is drawn: the network idle, the fonts ready, every image
 * decoded and every canvas in a box sized by its picture. Returns the page and the box names.
 */
async function openDesign(
  context: BrowserContext,
  baseUrl: string,
): Promise<{ readonly page: Page; readonly names: ReadonlyArray<string> }> {
  const page = await context.newPage();
  await page.goto(new URL("/design", baseUrl).href);
  await settle(page);
  // A canvas keeps its default size and no style until its picture is drawn into it.
  await page
    .waitForFunction(
      () => document.querySelectorAll("[data-fidelity] canvas:not([style*=width])").length === 0,
      undefined,
      { timeout: DRAW_TIMEOUT },
    )
    .catch(async () => {
      const waiting = await page
        .locator("[data-fidelity]:has(canvas:not([style*=width]))")
        .evaluateAll((boxes) => boxes.map((box) => box.getAttribute("data-fidelity")));
      console.warn(`not drawn after ${DRAW_TIMEOUT} ms: ${waiting.join(", ")}`);
    });
  const names = await page
    .locator("[data-fidelity]")
    .evaluateAll((boxes) => boxes.map((box) => box.getAttribute("data-fidelity") ?? ""));
  return { page, names };
}

/** Opens an app page and waits until its map is visible, the network idle and the fonts ready. */
async function openMapPage(context: BrowserContext, baseUrl: string, path: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(new URL(path, baseUrl).href);
  await page.getByRole("application", { name: en.map.label, exact: true }).waitFor();
  await settle(page);
  return page;
}

interface RatioPages {
  readonly design: Page;
  /** The pages of `Screen` targets, by path, opened when first needed. */
  readonly screens: Map<string, Page>;
}

/** The app's image of an entry's target at the ratio of the pages. */
async function capture(
  pages: RatioPages,
  context: BrowserContext,
  baseUrl: string,
  entry: FidelityEntry,
): Promise<Rgba> {
  const { target } = entry;
  if (target._tag === "Box") {
    const box = pages.design.locator(`[data-fidelity=${JSON.stringify(target.name)}]`);
    const found = await box.count();
    if (found !== 1) throw new Error(`the box ${target.name} is on /design ${found} times`);
    return decodePng(await box.screenshot({ omitBackground: true, animations: "disabled" }));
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
    const reference = await readPng(join(options.reference, referenceFile(entry, ratio)));
    // A screenshot reference (a fixed judgement) is opaque: the app's image is put over the colour
    // round the element, and only its footprint is compared.
    const opaque = judgement._tag === "Fixed";
    comparison = compare(reference, await capture(pages, context, options.baseUrl, entry), {
      pixel: judgement.pixel,
      align: entry.align,
      radius: entry.radius,
      background: opaque ? borderMedian(reference) : PARCHMENT,
      opaque,
    });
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

/** The boxes on `/design` that need an entry at this ratio and have none. */
function uncovered(
  manifest: FidelityManifest,
  names: ReadonlyArray<string>,
  ratio: FidelityRatio,
): ReadonlyArray<Uncovered> {
  const compared = new Set(
    manifest.entries
      .filter((entry) => entry.ratios.includes(ratio))
      .flatMap((entry) => (entry.target._tag === "Box" ? [entry.target.name] : [])),
  );
  return names
    .filter((name) => COVERED.test(name) && !compared.has(name))
    .map((name) => ({ name, ratio }));
}

const counts = (results: ReadonlyArray<Result>) => ({
  within: results.filter((result) => result.status === "within").length,
  open: results.filter((result) => result.status === "open").length,
  compared: results.length,
});

/** `<group> @<ratio>: within <n> of <m>, open <k>`, one per group and ratio with an entry. */
function summaryLines(results: ReadonlyArray<Result>): ReadonlyArray<string> {
  const groups = [...new Set(results.map((result) => result.group))];
  return groups.flatMap((group) =>
    RATIOS.flatMap((ratio) => {
      const these = results.filter((result) => result.group === group && result.ratio === ratio);
      if (these.length === 0) return [];
      const { within, open, compared } = counts(these);
      return [`${group} @${ratio}: within ${within} of ${compared}, open ${open}`];
    }),
  );
}

const escapeCell = (text: string): string => text.replaceAll("|", "\\|").replaceAll("\n", " ");

/** The tables of docs/ui.md section 11.6. */
function resultsMarkdown(
  results: ReadonlyArray<Result>,
  notCompared: ReadonlyArray<Uncovered>,
  date: string,
): string {
  const lines = [
    `# Fidelity check, ${date}`,
    "",
    "Within of compared at each ratio, and open.",
    "",
  ];
  lines.push("| Group | @1 | @2 | @3 |", "|---|---|---|---|");
  for (const group of new Set(results.map((result) => result.group))) {
    const cells = RATIOS.map((ratio) => {
      const these = results.filter((result) => result.group === group && result.ratio === ratio);
      if (these.length === 0) return "—";
      const { within, open, compared } = counts(these);
      return `${within}/${compared}${open > 0 ? `, open ${open}` : ""}`;
    });
    lines.push(`| ${escapeCell(group)} | ${cells.join(" | ")} |`);
  }
  const notWithin = results.filter((result) => result.status !== "within");
  if (notWithin.length > 0) {
    lines.push(
      "",
      "Entries outside their thresholds, open or not measured.",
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
  if (notCompared.length > 0) {
    lines.push("", "Boxes on `/design` without an entry (not compared).", "");
    for (const { name, ratio } of notCompared) lines.push(`- ${name} @${ratio}`);
  }
  return `${lines.join("\n")}\n`;
}

interface RunOptions {
  readonly baseUrl: string;
  readonly out: string;
  readonly reference: string;
  readonly group: RegExp;
}

/** Runs the check; resolves to true when every entry is within or open and every box compared. */
async function runFidelity(options: RunOptions): Promise<boolean> {
  const manifest = await loadManifest(options.reference);
  const entries = manifest.entries.filter((entry) => options.group.test(entry.group));
  rmSync(options.out, { recursive: true, force: true });
  const screens = join(options.out, "screens");
  mkdirSync(screens, { recursive: true });
  const results: Array<Result> = [];
  const notCompared: Array<Uncovered> = [];
  const regionId = await regionToShow(options.baseUrl);
  const browser: Browser = await chromium.launch();
  try {
    for (const ratio of RATIOS) {
      const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: ratio });
      try {
        const { page: design, names } = await openDesign(context, options.baseUrl);
        await design.screenshot({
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
        // Each box is captured with its own alpha.
        await design.addStyleTag({
          content: "html, body, main { background: transparent !important; }",
        });
        notCompared.push(...uncovered(manifest, names, ratio));
        const pages: RatioPages = { design, screens: new Map() };
        const pictures = new Map<string, Array<Uint8Array>>();
        for (const entry of entries.filter((candidate) => candidate.ratios.includes(ratio))) {
          const { result, picture } = await measure(pages, context, options, entry, ratio);
          results.push(result);
          if (picture !== undefined) {
            pictures.set(entry.group, [...(pictures.get(entry.group) ?? []), picture]);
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
  writeFileSync(
    join(options.out, "results.json"),
    `${JSON.stringify({ date, baseUrl: options.baseUrl, results, notCompared }, null, 2)}\n`,
  );
  writeFileSync(join(options.out, "results.md"), resultsMarkdown(results, notCompared, date));
  for (const line of summaryLines(results)) console.log(line);
  for (const { name, ratio } of notCompared) console.log(`not compared: ${name} @${ratio}`);
  const failing = results.filter(
    (result) => result.status === "outside" || result.status === "failed",
  );
  for (const result of failing) {
    console.log(`${result.status}: ${result.id} @${result.ratio}: ${result.failures.join("; ")}`);
  }
  return failing.length === 0 && notCompared.length === 0;
}

/** The command line's options; a leading `--`, which `pnpm run fidelity -- …` passes on, is dropped. */
function optionsOf(argv: ReadonlyArray<string>) {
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
  const unsafe = unsafeOut(out, [resolve(reference), resolve(gameRoot)]);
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
