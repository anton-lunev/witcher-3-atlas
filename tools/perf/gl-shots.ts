import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { type Browser, chromium, type Page } from "playwright";
import type { PinReader } from "../../src/map/gl/scene.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
import { DESKTOP, showDenseFilters } from "./scenarios.ts";
import { startStatic } from "./server.ts";
import { readTargets } from "./targets.ts";

// Compare the same views at rest, with 4× crops for inspecting sprite edges (docs/performance.md).
const { values } = parseArgs({
  options: {
    base: { type: "string", default: "dist-main" },
    gl: { type: "string", default: "dist" },
    out: { type: "string", default: ".superpowers/gl/shots" },
    port: { type: "string", default: "4398" },
    // Only the views whose names match, as "spread|hover".
    only: { type: "string", default: "" },
    // The atlas's language, which the address names, as "ru".
    lang: { type: "string", default: "en" },
    // The crops' captions, base first.
    captions: { type: "string", default: "main,GL pin layer" },
    // The indoor plans' views of the real extract (docs/performance.md, Indoor plans) instead of the
    // pins' and names' views.
    plans: { type: "boolean", default: false },
  },
});
const out = resolve(values.out);
mkdirSync(out, { recursive: true });
const port = Number(values.port);
const servers = {
  base: await startStatic(resolve(values.base), port),
  gl: await startStatic(resolve(values.gl), port + 1),
};
const targets = readTargets(resolve(values.gl), DESKTOP);
const { bounds, finest, coarsest } = targets.largest;
const x = (bounds.minX + bounds.maxX) / 2;
const y = (bounds.minY + bounds.maxY) / 2;
const mid = Math.sqrt(coarsest * finest);
const browser: Browser = await chromium.launch({
  headless: true,
  args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11"],
});

interface Spot {
  readonly x: number;
  readonly y: number;
  readonly count: number;
  readonly mixed: boolean;
}

type Build = keyof typeof servers;

interface View {
  readonly name: string;
  readonly res: number;
  readonly dense: boolean;
  readonly ratio: number;
  readonly ungrouped?: boolean;
  readonly at?: {
    readonly region?: string;
    readonly x: number;
    readonly y: number;
    readonly floor?: string;
  };
  readonly act?: (page: Page) => Promise<void>;
}

async function open(build: Build, view: View): Promise<Page> {
  const context = await browser.newContext({
    viewport: DESKTOP,
    deviceScaleFactor: view.ratio,
    locale: values.lang,
  });
  await context.addInitScript((ungrouped) => {
    Reflect.set(window, "__atlasPinsProbe", undefined);
    Reflect.set(window, "__atlasGlStats", undefined);
    Reflect.set(window, "__atlasNamesProbe", undefined);
    localStorage.setItem("atlas.interiorsOnMap.2", "true");
    localStorage.setItem("atlas.groupPins.2", ungrouped ? "false" : "true");
    // A comparison build from before the default changed reads the old key.
    if (ungrouped) localStorage.setItem("atlas.groupPins", "false");
  }, view.ungrouped === true);
  const page = await context.newPage();
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await page.goto(
    `${servers[build].origin}${values.lang === "en" ? "" : `/${values.lang}`}/${view.at?.region ?? targets.largest.id}?x=${view.at?.x ?? x}&y=${view.at?.y ?? y}&res=${view.res}${view.at?.floor === undefined ? "" : `&floor=${encodeURIComponent(view.at.floor)}`}`,
  );
  await page.waitForFunction(() => performance.getEntriesByName("atlas:pins-drawn").length > 0, {
    timeout: 60_000,
  });
  await page.waitForLoadState("networkidle").catch(() => undefined);
  if (view.dense) await showDenseFilters(page, values.lang === "ru" ? ru : en);
  await page.mouse.move(DESKTOP.width - 2, DESKTOP.height - 2);
  await page.waitForTimeout(3000);
  return page;
}

const probe = (page: Page): Promise<Array<Spot>> =>
  page.evaluate(() => {
    const read: unknown = Reflect.get(window, "__atlasPinsProbe");
    const spots: PinReader = (map, clusters, pointOf, clusterFeatures) => {
      if (!map) return [];
      return clusters.flatMap((cluster) => {
        const at = pointOf(cluster);
        if (!at) return [];
        const [x, y] = map.getPixelFromCoordinate([...at]) ?? [];
        if (x === undefined || y === undefined) return [];
        const members = clusterFeatures(cluster);
        return [
          {
            x,
            y,
            count: members.length,
            mixed: new Set(members.map((pin) => pin.pinType)).size > 1,
          },
        ];
      });
    };
    return typeof read === "function" ? (read(spots) as Array<Spot>) : [];
  });

const centre = { x: DESKTOP.width / 2 + 200, y: DESKTOP.height / 2 };
const inMap = (spot: Spot) =>
  spot.x > 560 && spot.x < DESKTOP.width - 80 && spot.y > 80 && spot.y < DESKTOP.height - 80;
const nearest = (spots: ReadonlyArray<Spot>) =>
  spots
    .filter(inMap)
    .toSorted(
      (a, b) =>
        Math.hypot(a.x - centre.x, a.y - centre.y) - Math.hypot(b.x - centre.x, b.y - centre.y),
    );
const alone = (spot: Spot, spots: ReadonlyArray<Spot>, room: number) =>
  spots.every((other) => other === spot || Math.hypot(other.x - spot.x, other.y - spot.y) > room);

const views: Array<View> = [];
const crops: Array<{ name: string; view: string; x: number; y: number; w: number; h: number }> = [];

// The pins' and names' views at the middle, farthest and a close zoom, and the spots the crops look at.
async function pinViews() {
  for (const ratio of [1, 2]) {
    views.push({ name: `dense-mid-${ratio}x`, res: mid, dense: true, ratio });
    views.push({ name: `dense-low-${ratio}x`, res: coarsest, dense: true, ratio });
    views.push({ name: `default-mid-${ratio}x`, res: mid, dense: false, ratio });
    views.push({ name: `default-low-${ratio}x`, res: coarsest, dense: false, ratio });
    views.push({ name: `default-close-${ratio}x`, res: finest * 2, dense: false, ratio });
  }

  // What the GL layer keeps on the card once the steps and glides ahead are done: polled until it
  // stops growing.
  async function kept(view: View): Promise<unknown> {
    const page = await open("gl", view);
    const read = () =>
      page.evaluate(() => {
        const stats: unknown = Reflect.get(window, "__atlasGlStats");
        return typeof stats === "function" ? (stats() as { bytes: number }) : undefined;
      });
    let last = await read();
    for (let still = 0, tries = 0; still < 3 && tries < 90; tries += 1) {
      await page.waitForTimeout(1000);
      const next = await read();
      still = next?.bytes === last?.bytes ? still + 1 : 0;
      last = next;
    }
    await page.context().close();
    return last;
  }
  const memory = {
    "dense-mid-1x": await kept({ name: "memory", res: mid, dense: true, ratio: 1 }),
    "dense-low-2x": await kept({ name: "memory", res: coarsest, dense: true, ratio: 2 }),
  };
  console.log(`[shots] kept ${JSON.stringify(memory)}`);

  // Spots from the GL build, which lists them; both builds draw the pins at the same places.
  const listing = await open("gl", { name: "probe", res: mid, dense: true, ratio: 1 });
  const spots = await probe(listing);
  await listing.context().close();
  // A group of mixed kinds, which draws the round number badge.
  const group = nearest(spots.filter((spot) => spot.mixed && alone(spot, spots, 30)))[0];
  const single = nearest(spots.filter((spot) => spot.count === 1 && alone(spot, spots, 48)))[0];
  const pileView: View = {
    name: "probe-ungrouped",
    res: finest * 4,
    dense: false,
    ratio: 1,
    ungrouped: true,
  };
  const pileListing = await open("gl", pileView);
  const loose = (await probe(pileListing)).filter((spot) => spot.count === 1);
  await pileListing.context().close();
  const pile = nearest(
    loose.filter(
      (spot) =>
        loose.filter((other) => Math.hypot(other.x - spot.x, other.y - spot.y) < 8).length >= 2,
    ),
  )[0];
  console.log(
    `[shots] ${spots.length} spots, ${spots.filter((spot) => spot.mixed).length} badges, ${loose.length} loose pins`,
  );
  console.log(
    `[shots] group ${JSON.stringify(group)} single ${JSON.stringify(single)} pile ${JSON.stringify(pile)}`,
  );

  if (single !== undefined) {
    crops.push({
      name: "pin",
      view: "dense-mid-1x",
      x: single.x - 24,
      y: single.y - 40,
      w: 48,
      h: 56,
    });
    views.push({
      name: "selected-1x",
      res: mid,
      dense: true,
      ratio: 1,
      act: async (page) => {
        await page.mouse.click(single.x, single.y);
        await page.waitForTimeout(1200);
        await page.mouse.move(DESKTOP.width - 2, DESKTOP.height - 2);
        await page.waitForTimeout(600);
      },
    });
    crops.push({
      name: "selected",
      view: "selected-1x",
      x: single.x - 32,
      y: single.y - 48,
      w: 64,
      h: 72,
    });
  }
  if (group !== undefined) {
    crops.push({
      name: "badge",
      view: "dense-mid-1x",
      x: group.x - 32,
      y: group.y - 32,
      w: 64,
      h: 56,
    });
    views.push({
      name: "hover-group-1x",
      res: mid,
      dense: true,
      ratio: 1,
      act: async (page) => {
        await page.mouse.move(group.x, group.y);
        await page.waitForTimeout(900);
      },
    });
    crops.push({
      name: "hover",
      view: "hover-group-1x",
      x: group.x - 32,
      y: group.y - 32,
      w: 64,
      h: 56,
    });
  }
  if (pile !== undefined) {
    views.push({
      ...pileView,
      name: "spread-1x",
      act: async (page) => {
        await page.mouse.move(pile.x, pile.y);
        await page.waitForTimeout(1500);
      },
    });
    crops.push({
      name: "spread",
      view: "spread-1x",
      x: pile.x - 64,
      y: pile.y - 72,
      w: 128,
      h: 112,
    });
  }

  // Ordinary names are sparse, so centre the crop on the nearest placed name.
  interface NameBox {
    readonly kind: string;
    readonly box: readonly [number, number, number, number];
    readonly pin: readonly [number, number];
  }
  async function listNames(view: View): Promise<Array<NameBox>> {
    const page = await open("gl", view);
    const boxes = await page.evaluate(() => {
      const read: unknown = Reflect.get(window, "__atlasNamesProbe");
      return typeof read === "function" ? (read() as Array<NameBox>) : [];
    });
    await page.context().close();
    return boxes;
  }
  const byCentre = (a: NameBox, b: NameBox) =>
    Math.hypot(a.pin[0] - centre.x, a.pin[1] - centre.y) -
    Math.hypot(b.pin[0] - centre.x, b.pin[1] - centre.y);
  const seed = (await listNames({ name: "names", res: mid, dense: false, ratio: 1 }))
    .filter(({ kind }) => kind === "under")
    .toSorted(byCentre)[0];
  const namesAt =
    seed === undefined
      ? undefined
      : { x: x + (seed.pin[0] - centre.x) * mid, y: y + (centre.y - seed.pin[1]) * mid };
  const named =
    namesAt === undefined
      ? []
      : await listNames({ name: "names", res: mid, dense: false, ratio: 1, at: namesAt });
  const shown = (name: NameBox) =>
    inMap({ x: name.box[0], y: name.box[1], count: 1, mixed: false }) &&
    inMap({ x: name.box[2], y: name.box[3], count: 1, mixed: false });
  const place = named.filter((name) => name.kind === "under" && shown(name)).toSorted(byCentre)[0];
  const travel = named.filter((name) => name.kind === "over" && shown(name)).toSorted(byCentre)[0];
  const around = (name: NameBox, view: string, crop: string) => ({
    name: crop,
    view,
    x: Math.floor(Math.min(name.box[0], name.pin[0]) - 12),
    y: Math.floor(Math.min(name.box[1], name.pin[1]) - 12),
    w: Math.ceil(Math.max(name.box[2], name.pin[0]) - Math.min(name.box[0], name.pin[0]) + 24),
    h: Math.ceil(Math.max(name.box[3], name.pin[1]) - Math.min(name.box[1], name.pin[1]) + 24),
  });
  console.log(
    `[shots] names at ${JSON.stringify(namesAt)}: ${named.length}, place ${JSON.stringify(place)} travel ${JSON.stringify(travel)}`,
  );
  if (namesAt !== undefined)
    for (const ratio of [1, 2])
      views.push({ name: `names-${ratio}x`, res: mid, dense: false, ratio, at: namesAt });
  if (place !== undefined && namesAt !== undefined) {
    crops.push(around(place, "names-1x", "place-name"));
    views.push({
      name: "lit-1x",
      res: mid,
      dense: false,
      ratio: 1,
      at: namesAt,
      act: async (page) => {
        await page.mouse.move(place.pin[0], place.pin[1]);
        await page.waitForTimeout(900);
      },
    });
    crops.push(around(place, "lit-1x", "lit-name"));
  }
  if (travel !== undefined) crops.push(around(travel, "names-1x", "travel-name"));

  return { memory, group, single, pile, place, travel };
}

// docs/performance.md, GL renderer, Indoor plans: Novigrad's houses, a sewer under the town chosen
// and not, and Kaer Trolde, with crops of a plan's edge, a level badge and an entrance pin.
function planViews() {
  const novigrad = { region: "velen-novigrad", x: 736, y: 2020 };
  const sewer = {
    ...novigrad,
    floor: "30B49030-495213B3-4AD4FAA4-153AD084.61A9E9EF-452F6EE7-5855D2A4-7F117EF2",
  };
  const trolde = { region: "skellige", x: -163, y: 700 };
  const keep = {
    ...trolde,
    floor: "ACF7F308-4CD50EDD-81911FA2-703CAE5C.61A9E9EF-452F6EE7-5855D2A4-7F117EF2",
  };
  for (const ratio of [1, 2]) {
    views.push({ name: `novigrad-houses-${ratio}x`, res: 0.35, dense: false, ratio, at: novigrad });
    views.push({ name: `novigrad-badges-${ratio}x`, res: 0.7, dense: true, ratio, at: novigrad });
    views.push({ name: `sewer-chosen-${ratio}x`, res: 0.35, dense: false, ratio, at: sewer });
    views.push({ name: `sewer-unchosen-${ratio}x`, res: 1, dense: false, ratio, at: novigrad });
    views.push({ name: `trolde-${ratio}x`, res: 0.35, dense: false, ratio, at: trolde });
    views.push({ name: `trolde-keep-${ratio}x`, res: 0.7, dense: false, ratio, at: keep });
    crops.push({
      name: `house-edge-${ratio}x`,
      view: `novigrad-houses-${ratio}x`,
      x: 760,
      y: 380,
      w: 96,
      h: 72,
    });
    crops.push({
      name: `cave-edge-${ratio}x`,
      view: `trolde-keep-${ratio}x`,
      x: 1140,
      y: 380,
      w: 96,
      h: 72,
    });
    crops.push({
      name: `level-badge-${ratio}x`,
      view: `trolde-keep-${ratio}x`,
      x: 668,
      y: 300,
      w: 64,
      h: 56,
    });
    crops.push({
      name: `entrance-${ratio}x`,
      view: `trolde-keep-${ratio}x`,
      x: 1258,
      y: 498,
      w: 64,
      h: 64,
    });
  }
}

const pinned = values.plans ? undefined : await pinViews();
if (values.plans) planViews();

const ratioOf = (name: string) => (name.endsWith("2x") ? 2 : 1);

const only = values.only === "" ? undefined : new RegExp(values.only);
const chosen = views.filter((view) => only === undefined || only.test(view.name));
for (const build of ["gl", "base"] as const) {
  for (const view of chosen) {
    const page = await open(build, view);
    if (view.act !== undefined) await view.act(page);
    await page.screenshot({ path: `${out}/${view.name}-${build}.png` });
    await page.context().close();
    console.log(`[shots] ${view.name}-${build}`);
  }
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
  JSON.stringify(
    {
      views: chosen.map((view) => view.name),
      crops,
      diffs,
      ...pinned,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify(diffs, null, 1));
await browser.close();
await servers.base.stop();
await servers.gl.stop();
