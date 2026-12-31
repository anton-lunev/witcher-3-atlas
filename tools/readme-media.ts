import { mkdirSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  type Browser,
  type BrowserContext,
  chromium,
  type Locator,
  type Page,
  type Request,
} from "playwright";
import sharp from "sharp";
import en from "../src/i18n/locales/en/ui.json" with { type: "json" };

// The README's screenshots and demo, taken from a deployed atlas. They show game art, so they are
// served by the site from public/readme/ and never committed (docs/distribution.md).
const USAGE =
  "usage: node tools/readme-media.ts --base <origin> [--out public/readme] [--only <name,…>]";

const { values } = parseArgs({
  options: {
    base: { type: "string" },
    out: { type: "string", default: "public/readme" },
    only: { type: "string" },
  },
});
if (values.base === undefined) {
  console.error(USAGE);
  process.exit(1);
}
// Shot names and "demo", comma-separated; all of them by default.
const only = values.only?.split(",");
const wanted = (name: string): boolean => only === undefined || only.includes(name);
const base = values.base.replace(/\/$/u, "");
const out = resolve(values.out);
mkdirSync(out, { recursive: true });

const DESKTOP = { width: 1440, height: 900 } as const;
const PHONE = { width: 390, height: 844 } as const;
// GitHub's image proxy refuses images over 5 MiB; stay well under it.
const PREVIEW_BYTES = 4_000_000;
const PREVIEW_WIDTH = 960;
const PREVIEW_FPS = 12;
const VELEN = "velen-novigrad";
// Fools' Gold and its indoor objective, as in e2e/quest-journey.real.spec.ts.
const FOOLS_GOLD = { title: "Fools' Gold", search: "fools gold", indoor: "Go inside the hog hut." };
// Crow's Perch, floor 2 of 3.
const CASTLE_FLOOR = "CCD296C5-4E03F5A8-1D881289-D4CB6E63.0744F597-4EE6B037-4E8014A8-D3FB98C9";

const isPicture = (request: Request): boolean =>
  ["fetch", "image"].includes(request.resourceType()) &&
  /^\/(?:data|scenes)\/.+\.(?:webp|png|svg|bin)$/u.test(new URL(request.url()).pathname);

function watchPictures(page: Page): () => number {
  const inFlight = new Set<Request>();
  page.on("request", (request) => {
    if (isPicture(request)) inFlight.add(request);
  });
  page.on("requestfinished", (request) => inFlight.delete(request));
  page.on("requestfailed", (request) => inFlight.delete(request));
  return () => inFlight.size;
}

const pictures = new WeakMap<Page, () => number>();

// Pictures stay quiet for a while, then two frames let the canvas draw what arrived.
async function settle(page: Page): Promise<void> {
  const quietMs = 600;
  const inFlight = pictures.get(page) ?? (() => 0);
  const map = page.getByRole("application", { name: en.map.label });
  if ((await map.count()) > 0)
    await page.waitForFunction(
      () => performance.getEntriesByName("atlas:map-complete").length > 0,
      undefined,
      { timeout: 30_000 },
    );
  const deadline = Date.now() + 30_000;
  let quietSince = Date.now();
  while (Date.now() < deadline) {
    if (inFlight() > 0) quietSince = Date.now();
    else if (Date.now() - quietSince >= quietMs) break;
    await page.waitForTimeout(100);
  }
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done()));
      }),
  );
}

async function newPage(
  browser: Browser,
  viewport: { width: number; height: number },
  phone = false,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    viewport,
    locale: "en-US",
    colorScheme: "dark",
    reducedMotion: "no-preference",
    ...(phone ? { deviceScaleFactor: 2, isMobile: true, hasTouch: true } : {}),
  });
  const page = await context.newPage();
  pictures.set(page, watchPictures(page));
  return { context, page };
}

async function open(page: Page, path: string): Promise<void> {
  await page.goto(base + path);
  await settle(page);
}

async function save(page: Page, name: string): Promise<void> {
  const png = await page.screenshot();
  await sharp(png)
    .webp({ quality: 88, effort: 6 })
    .toFile(join(out, `${name}.webp`));
  console.log(`${name}.webp`);
}

const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });

async function searchFor(page: Page, text: string, delay = 0): Promise<void> {
  await page.getByRole("combobox", { name: en.search.label }).click();
  await page.keyboard.type(text, { delay });
}

async function chooseResult(page: Page, title: string): Promise<void> {
  await page.getByRole("option").filter({ hasText: title }).first().click();
}

// Item and card details load after the card opens.
async function hoverCard(page: Page, target: Locator): Promise<void> {
  await target.hover();
  await page.waitForTimeout(500);
  await page.getByText(en.catalog.loading).first().waitFor({ state: "detached", timeout: 15_000 });
  await settle(page);
}

interface Shot {
  readonly name: string;
  readonly phone?: true;
  readonly take: (page: Page) => Promise<void>;
}

async function landscape(page: Page, path: string): Promise<void> {
  await open(page, path);
  await page.locator(".atlas-map-scene canvas").first().waitFor();
  await page.getByRole("button", { name: en.filters.viewOptions }).click();
  await page.getByText(en.filters.hideAll, { exact: true }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Signpost pin filter (RoadSign)" }).click();
  await page.mouse.move(0, 0);
  await page.waitForLoadState("networkidle");
  await settle(page);
}

const SHOTS: ReadonlyArray<Shot> = [
  {
    name: "novigrad-3d",
    take: (page) => landscape(page, `/${VELEN}?x=520&y=1815&res=0.4&tilt=60&turn=18`),
  },
  {
    name: "kaer-morhen-3d",
    take: (page) => landscape(page, "/kaer-morhen?x=-57&y=32&res=0.31&tilt=60&turn=12"),
  },
  {
    name: "world-view",
    take: async (page) => {
      await open(page, "/");
      const hub = page.getByRole("link", { name: "Velen - No Man's Land", exact: true });
      await hub.hover();
      await page.waitForTimeout(800);
      await settle(page);
    },
  },
  {
    name: "region-map",
    take: async (page) => {
      await open(page, `/${VELEN}?sel=${VELEN}/NoticeBoard/inn_crossroads_notice_board`);
      await page.getByRole("region", { name: en.feature.card }).waitFor();
      await settle(page);
    },
  },
  {
    name: "search",
    take: async (page) => {
      await open(page, `/${VELEN}`);
      await searchFor(page, "griffin");
      await page.getByRole("option").first().waitFor();
      await settle(page);
    },
  },
  {
    name: "quest-journal",
    take: async (page) => {
      await open(page, `/${VELEN}`);
      await searchFor(page, FOOLS_GOLD.search);
      await chooseResult(page, FOOLS_GOLD.title);
      await page.getByRole("heading", { level: 2, name: FOOLS_GOLD.title }).waitFor();
      await page.getByRole("button", { name: en.quests.reveal }).click();
      await page
        .getByRole("button", { name: FOOLS_GOLD.indoor, exact: true })
        .scrollIntoViewIfNeeded();
      await settle(page);
    },
  },
  {
    name: "indoor-floor",
    take: async (page) => {
      await open(page, `/${VELEN}?floor=${CASTLE_FLOOR}`);
      await page.getByRole("group", { name: en.interior.levels }).waitFor();
      await settle(page);
    },
  },
  {
    name: "gear-for-my-level",
    take: async (page) => {
      await open(page, `/${VELEN}`);
      await tab(page, "Items").click();
      await page.getByRole("button", { name: "Gear for my level" }).click();
      await page.getByRole("textbox", { name: "Your level" }).fill("24");
      await page.getByRole("button", { name: "Show locations for Teigr" }).click();
      await settle(page);
      await hoverCard(page, page.getByRole("button", { name: "Item details: Teigr" }));
    },
  },
  {
    name: "bestiary",
    take: async (page) => {
      await open(page, `/${VELEN}`);
      await tab(page, "Bestiary").click();
      await page.getByRole("button", { name: "View bestiary entry for Griffins" }).click();
      await settle(page);
      await page.waitForTimeout(800);
      await settle(page);
    },
  },
  {
    name: "gwent-cards",
    take: async (page) => {
      await open(page, `/${VELEN}`);
      await tab(page, "Gwent cards").click();
      // Hand marks only: a fresh profile has no save.
      for (const card of ["Esterad Thyssen", "John Natalis", "Vernon Roche", "Prince Stennis"]) {
        const box = page.getByRole("checkbox", { name: `Owned: ${card}` });
        await box.click();
        await page.waitForFunction(
          (name) =>
            document.querySelector(`[aria-label="${name}"]`)?.getAttribute("aria-checked") ===
            "true",
          `Owned: ${card}`,
        );
      }
      await page.getByRole("button", { name: "Show Vernon Roche on the map" }).click();
      await settle(page);
      await hoverCard(page, page.getByRole("button", { name: "Card details: Vernon Roche" }));
    },
  },
  {
    name: "phone",
    phone: true,
    take: async (page) => {
      await open(page, `/${VELEN}?x=631.7&y=1895.1&res=0.49`);
    },
  },
];

async function takeShots(browser: Browser): Promise<void> {
  for (const shot of SHOTS.filter(({ name }) => wanted(name))) {
    const { context, page } = await newPage(browser, shot.phone ? PHONE : DESKTOP, shot.phone);
    await shot.take(page);
    await save(page, shot.name);
    await context.close();
  }
}

// Page time in epoch milliseconds, as the screencast's frame timestamps.
interface Cut {
  readonly from: number;
  readonly to: number;
}

interface Frame {
  readonly data: Buffer;
  readonly timestamp: number;
}

// The walk the demo records: world view, Velen, a quest from search, its indoor objective, gear.
// At pace 0 it only fills the browser's cache, so the recorded walk never waits on a tile.
async function demoWalk(page: Page, pace: number, cuts: Array<Cut> = []): Promise<void> {
  const pause = (ms: number) => page.waitForTimeout(ms * pace);
  const velen = page.getByRole("link", { name: "Velen - No Man's Land", exact: true });
  await pause(1500);
  await velen.hover();
  await pause(1500);
  // The region's first frames are blank until its map draws: the preview leaves them out.
  const from = Date.now();
  await velen.click();
  await page.getByRole("application", { name: en.map.label }).waitFor();
  await settle(page);
  cuts.push({ from, to: Date.now() });
  await pause(1500);

  await searchFor(page, FOOLS_GOLD.search, 90 * pace);
  await pause(900);
  await chooseResult(page, FOOLS_GOLD.title);
  await page.getByRole("heading", { level: 2, name: FOOLS_GOLD.title }).waitFor();
  await settle(page);
  await pause(1500);
  await page.getByRole("button", { name: en.quests.reveal }).click();
  await pause(1000);
  await page.getByRole("button", { name: FOOLS_GOLD.indoor, exact: true }).click();
  await settle(page);
  await pause(1800);
  await page
    .getByRole("region", { name: en.feature.card })
    .getByRole("button", { name: en.feature.goInside, exact: true })
    .click();
  await settle(page);
  await pause(2500);
  await page.keyboard.press("Escape");
  await settle(page);
  await pause(800);

  await tab(page, "Items").click();
  await pause(700);
  await page.getByRole("button", { name: "Gear for my level" }).click();
  await pause(500);
  await page
    .getByRole("textbox", { name: "Your level" })
    .pressSequentially("24", { delay: 150 * pace });
  await pause(900);
  const row = page.getByRole("button", { name: "Show locations for Teigr" });
  await row.click();
  await settle(page);
  await pause(800);
  await hoverCard(page, page.getByRole("button", { name: "Item details: Teigr" }));
  await pause(3500);
}

async function recordDemo(browser: Browser, directory: string): Promise<void> {
  const { context, page } = await newPage(browser, DESKTOP);
  await open(page, "/");
  await demoWalk(page, 0);
  await page.evaluate(() => localStorage.clear());
  await open(page, "/");
  const frames: Array<Frame> = [];
  await page.screencast.start({
    path: join(directory, "demo.webm"),
    size: DESKTOP,
    quality: 90,
    fps: 25,
    onFrame: ({ data, timestamp }) => {
      frames.push({ data, timestamp });
    },
  });
  await page.screencast.showActions({ cursor: "pointer", style: { title: "display: none" } });
  const cuts: Array<Cut> = [];
  await demoWalk(page, 1, cuts);
  await page.screencast.stop();
  await context.close();
  console.log(`demo.webm: ${frames.length} frames`);
  await writePreview(frames, cuts, join(directory, "demo.webp"));
}

// Frames, timed in milliseconds, sampled at PREVIEW_FPS; a frame equal to the one before only lengthens that one's delay.
async function writePreview(
  frames: ReadonlyArray<Frame>,
  cuts: ReadonlyArray<Cut>,
  file: string,
): Promise<void> {
  const first = frames[0];
  const last = frames.at(-1);
  if (first === undefined || last === undefined) throw new Error("the demo recorded no frames");
  const picked: Array<Frame> = [];
  for (let t = first.timestamp; t <= last.timestamp; t += 1000 / PREVIEW_FPS) {
    if (cuts.some(({ from, to }) => t >= from && t <= to)) continue;
    const frame = frames.findLast((each) => each.timestamp <= t);
    if (frame !== undefined) picked.push(frame);
  }
  const stills: Array<Buffer> = [];
  const delay: Array<number> = [];
  let previous: Buffer | undefined;
  for (const frame of picked) {
    const pixels = await sharp(frame.data).resize({ width: PREVIEW_WIDTH }).raw().toBuffer();
    if (previous?.equals(pixels) === true) {
      delay[delay.length - 1] = (delay.at(-1) ?? 0) + 1000 / PREVIEW_FPS;
      continue;
    }
    previous = pixels;
    stills.push(
      await sharp(frame.data)
        .resize({ width: PREVIEW_WIDTH })
        .png({ compressionLevel: 0 })
        .toBuffer(),
    );
    delay.push(1000 / PREVIEW_FPS);
  }
  delay[delay.length - 1] = (delay.at(-1) ?? 0) + 2500;
  for (const quality of [60, 45, 30]) {
    const webp = await sharp(stills, { join: { animated: true } })
      .webp({ quality, effort: 4, loop: 0, delay: delay.map(Math.round) })
      .toBuffer();
    console.log(`demo.webp: ${stills.length} frames, quality ${quality}, ${webp.length} bytes`);
    if (webp.length <= PREVIEW_BYTES) {
      writeFileSync(file, webp);
      return;
    }
  }
  throw new Error(`demo.webp is over ${PREVIEW_BYTES} bytes at every quality`);
}

// The map draws pins with WebGL; a GPU keeps the recording smooth, as in tools/perf/gl-shots.ts.
const browser = await chromium.launch({
  args: [
    "--enable-gpu",
    "--ignore-gpu-blocklist",
    ...(process.platform === "win32" ? ["--use-angle=d3d11"] : []),
  ],
});
try {
  await takeShots(browser);
  if (wanted("demo")) {
    // Keep the previous demo if recording fails or the preview exceeds the proxy limit.
    const staging = mkdtempSync(join(out, ".demo-"));
    try {
      await recordDemo(browser, staging);
      for (const name of ["demo.webm", "demo.webp"])
        renameSync(join(staging, name), join(out, name));
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
  }
} finally {
  await browser.close();
}
for (const name of ["demo.webm", "demo.webp"]) {
  const size = statSync(join(out, name), { throwIfNoEntry: false })?.size;
  if (size !== undefined) console.log(`${name}: ${size} bytes`);
}
