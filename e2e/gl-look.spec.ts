import { writeFile } from "node:fs/promises";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import type { PinReader } from "../src/map/gl/scene.ts";
import { en } from "./catalog.ts";

// The GL layers against the canvas fallback (`?pins=canvas`) at rest, on the fixture region, at
// pixel ratios 1 and 2 (docs/performance.md, GL look test).
const VIEWPORT = { width: 1280, height: 800 };
// The map right of the side panel and left of the overview map and buttons, in CSS px.
const CLIP = { x: 520, y: 0, width: 540, height: 800 };
// A pixel differs when a channel is more than this apart, out of 255.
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
  readonly count: number;
}

interface View {
  readonly name: string;
  readonly query: string;
  // Differing device px allowed at ratios 1 and 2 (docs/performance.md, GL look test).
  readonly tolerance: readonly [number, number];
  readonly ungrouped?: boolean;
  readonly save?: boolean;
  // Done on the GL page first; its result is handed to the canvas page's turn.
  readonly act?: (page: Page, spots: ReadonlyArray<Spot>) => Promise<void>;
}

const hover =
  (pick: (spots: ReadonlyArray<Spot>) => Spot | undefined) =>
  async (page: Page, spots: ReadonlyArray<Spot>) => {
    const spot = pick(spots);
    expect(spot, "no spot to hover").toBeDefined();
    // Two moves, so the map takes the pointer as resting over the spot.
    await page.mouse.move(spot!.x - 6, spot!.y + 6);
    await page.waitForTimeout(150);
    await page.mouse.move(spot!.x, spot!.y);
    // A spread opens after the hover's delay and then glides open.
    await page.waitForTimeout(1500);
  };

const inClip = (spot: Spot) =>
  spot.x > CLIP.x + 60 &&
  spot.x < CLIP.x + CLIP.width - 60 &&
  spot.y > CLIP.y + 60 &&
  spot.y < CLIP.y + CLIP.height - 60;

const VIEWS: ReadonlyArray<View> = [
  // Pins, a place name, indoor plans with a level badge, and quest starts.
  { name: "pins, plans, names and quest marks", query: "x=100&y=50&res=0.5", tolerance: [40, 160] },
  // A cave chosen: its plan and shade under its entrance pin.
  {
    name: "a chosen cave's plan under its pins",
    query: `x=-108&y=-100&res=1&floor=${encodeURIComponent(CAVE_FLOOR)}`,
    tolerance: [40, 160],
  },
  // A group's count, the farther zoom's plans, and level badges.
  { name: "groups", query: "x=0&y=0&res=2", tolerance: [40, 160] },
  // The save's player marker and its label, under the quest marks.
  { name: "player marker", query: "x=110&y=-30&res=0.5", tolerance: [40, 160], save: true },
  // Farther out, where the player's arrow meets quest starts and a place name gives way to it.
  {
    name: "player marker among marks",
    query: "x=110&y=-30&res=2",
    tolerance: [40, 160],
    save: true,
  },
  // A chosen pin's glow and its lit name.
  {
    name: "selection glow",
    query: `x=100&y=50&res=0.5&sel=${encodeURIComponent(CROSSING)}`,
    tolerance: [40, 160],
  },
  // A group under the pointer.
  {
    name: "hovered group",
    query: "x=0&y=0&res=2",
    tolerance: [40, 160],
    act: hover((spots) => spots.find((spot) => spot.count > 1 && inClip(spot))),
  },
  // Pins at one spot spread apart under the pointer, with their leader lines.
  {
    name: "hover spread",
    query: "x=100&y=50&res=0.5",
    // The leader lines' diagonal edges: the GL line shader and Canvas2D smooth them apart.
    tolerance: [320, 160],
    ungrouped: true,
    act: hover((spots) =>
      spots.find(
        (spot) =>
          inClip(spot) &&
          spots.some(
            (other) => other !== spot && Math.hypot(other.x - spot.x, other.y - spot.y) < 8,
          ),
      ),
    ),
  },
];

// The fixture has GL on every CI runner that runs Chromium's software WebGL2.
async function open(browser: Browser, view: View, mode: Mode, ratio: number): Promise<Page> {
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: ratio });
  await context.addInitScript((ungrouped) => {
    Reflect.set(window, "__atlasPinsProbe", undefined);
    Reflect.set(window, "__atlasGlStats", undefined);
    // The Filters tab of an open left panel holds Progress settings.
    localStorage.setItem("atlas.leftTab", '"filters"');
    localStorage.setItem("atlas.legendOpen", "true");
    if (ungrouped) localStorage.setItem("atlas.groupPins", "false");
  }, view.ungrouped === true);
  const page = await context.newPage();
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
  await page.mouse.move(VIEWPORT.width - 4, VIEWPORT.height - 4);
  return page;
}

// GL canvases on the page: the pins' and the quest marks' layers, or none on the fallback.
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

const spotsOf = (page: Page): Promise<Array<Spot>> =>
  page.evaluate(() => {
    const read: unknown = Reflect.get(window, "__atlasPinsProbe");
    const spots: PinReader = (map, clusters, pointOf, members) =>
      map === null
        ? []
        : clusters.flatMap((cluster) => {
            const at = pointOf(cluster);
            const [x, y] = at === undefined ? [] : (map.getPixelFromCoordinate([...at]) ?? []);
            return x === undefined || y === undefined
              ? []
              : [{ x, y, count: members(cluster).length }];
          });
    return typeof read === "function" ? (read(spots) as Array<Spot>) : [];
  });

// The map at rest: two screenshots of the clip alike, after fades and tile transitions.
async function still(page: Page): Promise<Buffer> {
  let last = await page.screenshot({ clip: CLIP, style: ONLY_MAP });
  for (let tries = 0; tries < 20; tries++) {
    await page.waitForTimeout(250);
    const next = await page.screenshot({ clip: CLIP, style: ONLY_MAP });
    if (next.equals(last)) return next;
    last = next;
  }
  throw new Error("the map did not come to rest");
}

// Written to the test's output folder, which CI uploads when a test fails.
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
      const spots = await spotsOf(gl);
      expect(spots.length).toBeGreaterThan(0);
      await view.act?.(gl, spots);
      const drawn = await still(gl);
      const canvas = await open(browser, view, "canvas", ratio);
      expect(await glCanvases(canvas), "the fallback draws on canvas").toBe(0);
      await view.act?.(canvas, spots);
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
