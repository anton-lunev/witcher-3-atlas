import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { type Browser, chromium, type Page } from "playwright";
import { readJson } from "../read-json.ts";
import { DESKTOP } from "./scenarios.ts";
import { startStatic } from "./server.ts";
import { readTargets } from "./targets.ts";

// The quest marks of two builds at rest, at the same views, with 4× crops (docs/performance.md,
// GL quest marks): starts over the whole region, starts at the middle zoom, a tracked quest's
// objectives and a selected start.
const { values } = parseArgs({
  options: {
    base: { type: "string", default: "dist-main" },
    gl: { type: "string", default: "dist" },
    out: { type: "string", default: ".superpowers/gl/quest-shots" },
    port: { type: "string", default: "4993" },
    only: { type: "string", default: "" },
    captions: { type: "string", default: "main,GL quest layer" },
  },
});
const out = resolve(values.out);
mkdirSync(out, { recursive: true });
const port = Number(values.port);
const servers = {
  base: await startStatic(resolve(values.base), port),
  gl: await startStatic(resolve(values.gl), port + 1),
};
type Build = keyof typeof servers;
const targets = readTargets(resolve(values.gl), DESKTOP);
const { id: region, bounds, finest, coarsest, quest } = targets.largest;
const mid = Math.sqrt(coarsest * finest);

const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
const list = (value: unknown): ReadonlyArray<unknown> => (Array.isArray(value) ? value : []);
const atlas = readJson(join(resolve(values.gl), "atlas.json"));
const manifestPath = String(
  field(
    list(field(atlas, "regions")).find((each) => field(each, "id") === region),
    "manifest",
  ),
);
const quests = list(
  field(
    readJson(
      join(
        resolve(values.gl),
        manifestPath.replace(/[^/]*$/, ""),
        String(field(field(readJson(join(resolve(values.gl), manifestPath)), "files"), "quests")),
      ),
    ),
    "quests",
  ),
);
interface Spot {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}
const spotOf = (id: string, location: unknown): Array<Spot> => {
  const position = field(location, "position");
  const x = field(position, "x");
  const y = field(position, "y");
  return typeof x === "number" && typeof y === "number" ? [{ id, x, y }] : [];
};
const starts = quests.flatMap((each) =>
  list(field(each, "starts")).flatMap((start) =>
    spotOf(String(field(each, "id")), field(start, "location")),
  ),
);
const median = (numbers: ReadonlyArray<number>) =>
  numbers.toSorted((a, b) => a - b)[Math.floor(numbers.length / 2)] ?? 0;
const middle = { x: median(starts.map(({ x }) => x)), y: median(starts.map(({ y }) => y)) };
// The start nearest the starts' middle, where the middle zoom has the most of them.
const central = starts.toSorted(
  (a, b) => Math.hypot(a.x - middle.x, a.y - middle.y) - Math.hypot(b.x - middle.x, b.y - middle.y),
)[0];
console.log(`[quest-shots] ${starts.length} starts, middle start ${JSON.stringify(central)}`);
console.log(`[quest-shots] tracked ${JSON.stringify(quest)}`);

interface View {
  readonly name: string;
  readonly res: number;
  readonly ratio: number;
  readonly at: { readonly x: number; readonly y: number };
  readonly query?: string;
}
const views: Array<View> = [];
const whole = { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 };
for (const ratio of [1, 2]) {
  views.push({ name: `starts-low-${ratio}x`, res: coarsest, ratio, at: whole });
  views.push({ name: `starts-mid-${ratio}x`, res: mid, ratio, at: middle });
  if (quest !== undefined)
    views.push({
      name: `tracked-${ratio}x`,
      res: mid,
      ratio,
      at: quest,
      query: `&quest=${quest.id}`,
    });
  if (central !== undefined)
    views.push({
      name: `selected-${ratio}x`,
      res: mid,
      ratio,
      at: central,
      query: `&start=${central.id}`,
    });
}

const browser: Browser = await chromium.launch({
  headless: true,
  args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"],
});

async function open(build: Build, view: View): Promise<Page> {
  const context = await browser.newContext({ viewport: DESKTOP, deviceScaleFactor: view.ratio });
  const page = await context.newPage();
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await page.goto(
    `${servers[build].origin}/${region}?x=${view.at.x}&y=${view.at.y}&res=${view.res}${view.query ?? ""}`,
  );
  await page.waitForFunction(() => performance.getEntriesByName("atlas:pins-drawn").length > 0, {
    timeout: 60_000,
  });
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.mouse.move(DESKTOP.width - 2, DESKTOP.height - 2);
  await page.waitForTimeout(3000);
  return page;
}

// Where a map spot is drawn: the map fills the viewport, the view's centre at its middle.
const screen = (view: View, spot: { x: number; y: number }) => ({
  x: DESKTOP.width / 2 + (spot.x - view.at.x) / view.res,
  y: DESKTOP.height / 2 - (spot.y - view.at.y) / view.res,
});
const crops: Array<{ name: string; view: string; x: number; y: number; w: number; h: number }> = [];
const around = (
  name: string,
  view: View | undefined,
  spot: { x: number; y: number },
  w = 64,
  h = 72,
) => {
  if (view === undefined) return;
  const at = screen(view, spot);
  crops.push({
    name,
    view: view.name,
    x: Math.round(at.x - w / 2),
    y: Math.round(at.y - h / 2),
    w,
    h,
  });
};
const named = (name: string) => views.find((view) => view.name === name);
if (central !== undefined) {
  around("start", named("starts-mid-1x"), central);
  around("selected", named("selected-1x"), central, 96, 104);
}
// The tracked quest's objective nearest the middle of its objectives.
const objective = quests
  .filter((each) => field(each, "id") === quest?.id)
  .flatMap((each) => list(field(each, "objectives")))
  .flatMap((each) => list(field(each, "locations")).flatMap((location) => spotOf("", location)))
  .toSorted(
    (a, b) =>
      Math.hypot(a.x - (quest?.x ?? 0), a.y - (quest?.y ?? 0)) -
      Math.hypot(b.x - (quest?.x ?? 0), b.y - (quest?.y ?? 0)),
  )[0];
if (objective !== undefined) around("tracked", named("tracked-1x"), objective, 128, 128);

const only = values.only === "" ? undefined : new RegExp(values.only);
const chosen = views.filter((view) => only === undefined || only.test(view.name));
for (const build of ["gl", "base"] as const)
  for (const view of chosen) {
    const page = await open(build, view);
    await page.screenshot({ path: `${out}/${view.name}-${build}.png` });
    await page.context().close();
    console.log(`[quest-shots] ${view.name}-${build}`);
  }

// Pixels more than 24/255 apart in any channel, in the map right of the side panel.
async function compare(page: Page, one: string, other: string, ratio: number) {
  const data = (file: string) => `data:image/png;base64,${readFileSync(file).toString("base64")}`;
  return page.evaluate(
    async ([a, b, ratio]) => {
      const load = async (src: string) => {
        const image = new Image();
        image.src = src;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext("2d");
        if (context === null) throw new Error("no 2d");
        context.drawImage(image, 0, 0);
        return {
          data: context.getImageData(0, 0, image.width, image.height).data,
          width: image.width,
        };
      };
      const [p, q] = await Promise.all([load(a), load(b)]);
      let differ = 0;
      let counted = 0;
      for (let i = 0; i < p.data.length; i += 4) {
        if ((i / 4) % p.width < 560 * ratio) continue;
        counted += 1;
        const d = Math.max(
          Math.abs(p.data[i]! - q.data[i]!),
          Math.abs(p.data[i + 1]! - q.data[i + 1]!),
          Math.abs(p.data[i + 2]! - q.data[i + 2]!),
        );
        if (d > 24) differ += 1;
      }
      return { differ, share: differ / counted };
    },
    [data(one), data(other), ratio] as const,
  );
}

const ratioOf = (name: string) => (name.endsWith("2x") ? 2 : 1);
const tool = await browser.newPage();
const diffs: Record<string, { differ: number; share: number }> = {};
for (const view of chosen)
  diffs[view.name] = await compare(
    tool,
    `${out}/${view.name}-base.png`,
    `${out}/${view.name}-gl.png`,
    ratioOf(view.name),
  );
for (const crop of crops.filter((each) => chosen.some((view) => view.name === each.view))) {
  const ratio = ratioOf(crop.view);
  const src = (build: Build) =>
    `data:image/png;base64,${readFileSync(`${out}/${crop.view}-${build}.png`).toString("base64")}`;
  const zoom = 4 / ratio;
  const cell = (build: Build, caption: string) =>
    `<figure style="margin:0"><div style="width:${crop.w * 4}px;height:${crop.h * 4}px;overflow:hidden;position:relative">` +
    `<img src="${src(build)}" style="position:absolute;left:${-crop.x * 4}px;top:${-crop.y * 4}px;` +
    `width:${DESKTOP.width * ratio * zoom}px;image-rendering:pixelated"></div><figcaption>${caption}</figcaption></figure>`;
  const [baseCaption = "base", glCaption = "GL"] = values.captions.split(",");
  await tool.setViewportSize({ width: crop.w * 8 + 48, height: crop.h * 4 + 48 });
  await tool.setContent(
    `<body style="margin:0;display:flex;gap:16px;padding:8px;background:#222;color:#ddd;font:14px sans-serif">` +
      `${cell("base", baseCaption)}${cell("gl", glCaption)}</body>`,
  );
  await tool.waitForTimeout(300);
  await tool.screenshot({ path: `${out}/crop-${crop.name}-4x.png` });
}
writeFileSync(
  `${out}/shots.json`,
  JSON.stringify({ views: chosen.map((view) => view.name), crops, diffs, central, quest }, null, 2),
);
console.log(JSON.stringify(diffs, null, 1));
await browser.close();
await servers.base.stop();
await servers.gl.stop();
