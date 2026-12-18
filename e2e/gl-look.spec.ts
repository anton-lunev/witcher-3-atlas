import { writeFile } from "node:fs/promises";
import {
  expect,
  test,
  type Browser,
  type Page,
  type Request,
  type TestInfo,
} from "@playwright/test";
import { en } from "./catalog.ts";

const VIEWPORT = { width: 1280, height: 800 };
const CLIP = { x: 520, y: 0, width: 540, height: 800 };
// docs/performance.md, GL look test.
const CHANNEL = 24;
const SAVE = ".fixture-game/saves/fixture-68.sav";
const CROSSING = "fixture-land/RoadSign/fixture_crossing";
const CAVE_FLOOR = "C0000000-00000000-00000000-00000001.F0000000-00000000-00000000-000000FF";
// Only the map's canvases are compared: cards, tooltips and panels open on their own timers.
const ONLY_MAP =
  "*:not(:has(.ol-layers)):not(.ol-layers):not(.ol-layers *) { visibility: hidden !important; }";

type Mode = "gl" | "canvas";

interface Spot {
  readonly x: number;
  readonly y: number;
}

interface View {
  readonly name: string;
  readonly query: string;
  readonly tolerance: readonly [number, number];
  readonly ungrouped?: boolean;
  readonly save?: boolean;
  readonly act?: (page: Page) => Promise<void>;
}

// Production builds omit the pin probe, so these are fixture positions in CSS pixels.
const hover = (spot: Spot, kind: "group" | "spread") => async (page: Page) => {
  const clip = { x: Math.floor(spot.x) - 40, y: Math.floor(spot.y) - 40, width: 80, height: 80 };
  const rest = await still(page, clip);
  await page.mouse.move(spot.x, spot.y);
  const over = page.locator(".atlas-map[data-over-pin]");
  await expect(over).toBeVisible();
  if (kind === "group") await expect(page.locator("[data-cluster-card] li")).toHaveCount(3);
  // The spread moves both pins out from under the stationary pointer.
  else await expect(over).toHaveCount(0);
  const hovered = await still(page, clip);
  expect(hovered.equals(rest), "the pins under the pointer changed").toBe(false);
};

const VIEWS: ReadonlyArray<View> = [
  { name: "pins, plans, names and quest marks", query: "x=100&y=50&res=0.5", tolerance: [40, 80] },
  {
    name: "a chosen cave's plan under its pins",
    query: `x=-108&y=-100&res=1&floor=${encodeURIComponent(CAVE_FLOOR)}`,
    tolerance: [40, 80],
  },
  { name: "groups", query: "x=0&y=0&res=2", tolerance: [40, 80] },
  { name: "player marker", query: "x=110&y=-30&res=0.5", tolerance: [40, 80], save: true },
  {
    name: "player marker among marks",
    query: "x=110&y=-30&res=2",
    tolerance: [40, 80],
    save: true,
  },
  {
    name: "selection glow",
    query: `x=100&y=50&res=0.5&sel=${encodeURIComponent(CROSSING)}`,
    tolerance: [40, 80],
  },
  {
    name: "hovered group",
    query: "x=0&y=0&res=2",
    tolerance: [40, 80],
    act: hover({ x: 667.5, y: 430.8 }, "group"),
  },
  {
    name: "hover spread",
    query: "x=100&y=50&res=0.5",
    // The leader lines' diagonal edges: the GL line shader and Canvas2D smooth them apart.
    tolerance: [260, 96],
    ungrouped: true,
    act: hover({ x: 600, y: 490 }, "spread"),
  },
];

async function open(browser: Browser, view: View, mode: Mode, ratio: number): Promise<Page> {
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: ratio });
  await context.addInitScript((ungrouped) => {
    localStorage.setItem("atlas.leftTab", '"filters"');
    localStorage.setItem("atlas.legendOpen", "true");
    // Grouping starts off; most views compare groups, so each view sets it.
    localStorage.setItem("atlas.groupPins.2", ungrouped ? "false" : "true");
  }, view.ungrouped === true);
  const page = await context.newPage();
  const pending = new Set<Request>();
  let started = 0;
  page.on("request", (request) => {
    started += 1;
    pending.add(request);
  });
  page.on("requestfinished", (request) => pending.delete(request));
  page.on("requestfailed", (request) => pending.delete(request));
  requests.set(page, () => (pending.size === 0 ? started : undefined));
  const url = `/fixture-land?${view.query}${mode === "canvas" ? "&pins=canvas" : ""}`;
  await page.goto(url);
  await page.waitForFunction(() => performance.getEntriesByName("atlas:pins-drawn").length > 0);
  if (view.save === true) {
    await page.getByRole("button", { name: en.progress.settings, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: en.progress.title });
    await dialog.locator('input[type="file"][accept=".sav"]').setInputFiles(SAVE);
    await expect(dialog.getByText(/^Synced now/u)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  }
  await page.waitForLoadState("networkidle");
  expect(await page.evaluate(() => window.devicePixelRatio)).toBe(ratio);
  const faces = await page.evaluate(async () => {
    const family = getComputedStyle(document.documentElement).getPropertyValue("--font-w3").trim();
    const loaded = await document.fonts.load(`1em ${family}`, "Fixture Crossing");
    await document.fonts.ready;
    return loaded.length;
  });
  expect(faces, "the atlas font loaded").toBeGreaterThan(0);
  await page.mouse.move(VIEWPORT.width - 4, VIEWPORT.height - 4);
  return page;
}

const glCanvases = (page: Page) =>
  page.evaluate(
    () =>
      [...document.querySelectorAll(".ol-layers canvas")].filter(
        (canvas) =>
          canvas instanceof HTMLCanvasElement &&
          canvas.getContext("webgl2") !== null &&
          canvas.width > 0,
      ).length,
  );

// A request can start and finish between two screenshots. Count starts even when none are pending.
const requests = new WeakMap<Page, () => number | undefined>();

// At rest: nothing is loading, and the map looks the same two frames later.
async function still(page: Page, clip = CLIP): Promise<Buffer> {
  const shoot = () => page.screenshot({ clip, style: ONLY_MAP });
  const idle = requests.get(page)!;
  let last = await shoot();
  await expect(async () => {
    const before = idle();
    expect(before).toBeDefined();
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    const next = await shoot();
    const same = next.equals(last);
    last = next;
    expect(idle()).toBe(before);
    expect(same, "the map came to rest").toBe(true);
  }).toPass({ intervals: [0], timeout: 5000 });
  return last;
}

async function keep(info: TestInfo, name: string, body: Buffer): Promise<void> {
  const path = info.outputPath(name);
  await writeFile(path, body);
  await info.attach(name, { path, contentType: "image/png" });
}

async function differing(page: Page, one: Buffer, other: Buffer, info: TestInfo, name: string) {
  const result = await page.evaluate(
    async ([a, b, channel]) => {
      const load = async (src: string) => {
        const image = new Image();
        image.src = src;
        await image.decode();
        const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height);
      };
      const [p, q] = await Promise.all([load(a), load(b)]);
      if (p.width !== q.width || p.height !== q.height) throw new Error("map crops differ in size");
      const diff = new ImageData(p.width, p.height);
      let count = 0;
      for (let i = 0; i < p.data.length; i += 4) {
        const d = Math.max(
          Math.abs(p.data[i]! - q.data[i]!),
          Math.abs(p.data[i + 1]! - q.data[i + 1]!),
          Math.abs(p.data[i + 2]! - q.data[i + 2]!),
        );
        const off = d > channel;
        if (off) count += 1;
        diff.data.set(
          off ? [255, 0, 255, 255] : [q.data[i]! / 3, q.data[i + 1]! / 3, q.data[i + 2]! / 3, 255],
          i,
        );
      }
      const canvas = new OffscreenCanvas(p.width, p.height);
      canvas.getContext("2d")!.putImageData(diff, 0, 0);
      const blob = await canvas.convertToBlob({ type: "image/png" });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return { count, diff: btoa(binary) };
    },
    [
      `data:image/png;base64,${one.toString("base64")}`,
      `data:image/png;base64,${other.toString("base64")}`,
      CHANNEL,
    ] as const,
  );
  await keep(info, `${name}-diff.png`, Buffer.from(result.diff, "base64"));
  return result.count;
}

for (const view of VIEWS)
  for (const ratio of [1, 2])
    test(`the GL layers draw ${view.name} as the canvas fallback does, at pixel ratio ${ratio}`, async ({
      browser,
    }, info) => {
      test.slow();
      const gl = await open(browser, view, "gl", ratio);
      expect(await glCanvases(gl), "the GL layers draw").toBe(2);
      await view.act?.(gl);
      const drawn = await still(gl);
      const canvas = await open(browser, view, "canvas", ratio);
      expect(await glCanvases(canvas), "the fallback draws on canvas").toBe(0);
      await view.act?.(canvas);
      const fallback = await still(canvas);
      const slug = view.name.replaceAll(/\W+/gu, "-");
      await keep(info, `${slug}-gl-${ratio}x.png`, drawn);
      await keep(info, `${slug}-canvas-${ratio}x.png`, fallback);
      const count = await differing(canvas, drawn, fallback, info, `${slug}-${ratio}x`);
      console.log(`[gl-look] ${view.name} ${ratio}x: ${count} px differ`);
      expect(count).toBeLessThanOrEqual(view.tolerance[ratio - 1]!);
      await gl.context().close();
      await canvas.context().close();
    });
