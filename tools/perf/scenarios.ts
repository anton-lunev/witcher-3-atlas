import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser, BrowserContext, CDPSession, Locator, Page } from "playwright";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import {
  type Hotspot,
  SourceMaps,
  criticalPath,
  fileTotals,
  hotspots,
  mainThreadBreakdown,
  type PathStep,
} from "./analysis.ts";
import {
  NetworkLog,
  collectGarbage,
  metrics,
  startProfile,
  startTrace,
  stopProfile,
  stopTrace,
  throttle,
} from "./cdp.ts";
import {
  afterPaint,
  installCollector,
  pageNow,
  readRecord,
  startFrames,
  stopFrames,
} from "./page.ts";
import { CONTENDED_PCT, machineLoad } from "./load.ts";
import { installPopIn, popInEnabled, startPopIn, stopPopIn } from "./popin.ts";
import { type FrameStats, frameStats, layoutShiftScore, median, round, sum } from "./stats.ts";
import type { Targets } from "./targets.ts";

export interface Settings {
  readonly browser: Browser;
  readonly origin: string;
  readonly dist: string;
  readonly targets: Targets;
  readonly out: string;
  readonly runs: number;
  readonly network: boolean;
  readonly profile: ReadonlySet<string>;
  readonly saves: ReadonlyArray<string>;
  readonly query: string;
  readonly useSeconds: number;
  readonly only: RegExp | undefined;
  readonly log: (line: string) => void;
}

export interface Profiled {
  readonly hotspots: ReadonlyArray<Hotspot>;
  readonly files: ReadonlyArray<{ readonly file: string; readonly selfMs: number }>;
  readonly mainThread: Record<string, number>;
}

export interface Result {
  readonly name: string;
  readonly group: string;
  readonly status: "ok" | "skipped" | "failed";
  readonly note?: string;
  readonly values: Record<string, number>;
  readonly frames?: FrameStats;
  readonly bytes?: Record<string, { readonly count: number; readonly kB: number }>;
  readonly criticalPath?: ReadonlyArray<PathStep>;
  readonly profile?: Profiled;
}

type Measurement = Pick<Result, "values" | "frames">;

interface Session {
  readonly context: BrowserContext;
  readonly page: Page;
  readonly cdp: CDPSession;
  readonly network: NetworkLog;
}

export const DESKTOP = { width: 1440, height: 900 } as const;
export const PHONE = { width: 390, height: 844 } as const;

const escape = (text: string) => text.replaceAll(/[$()*+.?[\\\]^{|}]/gu, "\\$&");
// An accessible name made from a catalogue text with one `{{…}}` placeholder.
const named = (template: string) =>
  new RegExp(
    `^${template
      .split(/\{\{\w+\}\}/)
      .map(escape)
      .join(".+")}$`,
    "u",
  );

async function open(
  settings: Settings,
  viewport: typeof DESKTOP | typeof PHONE,
  throttled = true,
): Promise<Session> {
  const phone = viewport.width < 600;
  const context = await settings.browser.newContext({
    viewport,
    deviceScaleFactor: phone ? 3 : 1,
    isMobile: phone,
    hasTouch: phone,
    locale: "en-US",
  });
  await context.addInitScript(installCollector);
  // The GL layer publishes its counters only where the page asks for them (src/map/gl/scene.ts).
  await context.addInitScript(() => Reflect.set(window, "__atlasGlStats", undefined));
  if (popInEnabled) await context.addInitScript(installPopIn);
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  page.setDefaultNavigationTimeout(120_000);
  const cdp = await context.newCDPSession(page);
  const log = new NetworkLog(cdp);
  await throttle(cdp, throttled, throttled && settings.network);
  return { context, page, cdp, network: log };
}

const regionUrl = (
  settings: Settings,
  camera?: { x: number; y: number; res: number; floor?: string; quest?: string },
) =>
  `${settings.origin}/${settings.targets.largest.id}${
    camera === undefined
      ? ""
      : `?x=${camera.x}&y=${camera.y}&res=${camera.res}${camera.floor === undefined ? "" : "&floor=" + encodeURIComponent(camera.floor)}${camera.quest === undefined ? "" : "&quest=" + camera.quest}`
  }`;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function settle(session: Session, region: boolean): Promise<void> {
  if (region)
    await session.page.waitForFunction(
      () =>
        ["atlas:pins-drawn", "atlas:map-complete"].every(
          (name) => performance.getEntriesByName(name).length > 0,
        ),
      undefined,
      { timeout: 120_000 },
    );
  const deadline = Date.now() + 120_000;
  let last = session.network.lastActivity();
  let quietSince = Date.now();
  while (Date.now() < deadline) {
    await sleep(200);
    const activity = session.network.lastActivity();
    if (session.network.inflight() > 0 || activity !== last) {
      last = activity;
      quietSince = Date.now();
    } else if (Date.now() - quietSince >= 1500) return;
  }
  throw new Error("network did not settle");
}

async function counted<T extends { values: Record<string, number> }>(
  session: Session,
  body: () => Promise<T>,
): Promise<T> {
  const load = machineLoad();
  const before = await metrics(session.cdp);
  const value = await body();
  const after = await metrics(session.cdp);
  const machineCpuPct = load();
  const work = workCounters(before, after);
  Object.assign(value.values, {
    ...work,
    machineCpuPct,
    contendedRuns: machineCpuPct > CONTENDED_PCT ? 1 : 0,
  });
  return value;
}

export function workCounters(before: Record<string, number>, after: Record<string, number>) {
  // Chromium resets the whole set on navigation, even if a warm load does more work.
  const navigated = after["NavigationStart"] !== before["NavigationStart"];
  const delta = (key: string, scale = 1) =>
    round(((after[key] ?? 0) - (navigated ? 0 : (before[key] ?? 0))) * scale);
  return {
    workTaskMs: delta("TaskDuration", 1000),
    workScriptMs: delta("ScriptDuration", 1000),
    workLayoutMs: delta("LayoutDuration", 1000),
    workStyleMs: delta("RecalcStyleDuration", 1000),
    layouts: delta("LayoutCount"),
    styleRecalcs: delta("RecalcStyleCount"),
  };
}

async function profiled<T extends { values: Record<string, number> }>(
  settings: Settings,
  session: Session,
  name: string,
  body: () => Promise<T>,
): Promise<{ readonly value: T; readonly profile?: Profiled }> {
  if (!settings.profile.has(name)) return { value: await counted(session, body) };
  await startTrace(session.cdp);
  await startProfile(session.cdp);
  let value: T;
  let cpu;
  let trace;
  try {
    value = await counted(session, body);
  } finally {
    cpu = await stopProfile(session.cdp);
    trace = await stopTrace(session.cdp);
  }
  const folder = join(settings.out, "profiles");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${name}.cpuprofile`), JSON.stringify(cpu));
  if (process.env["PERF_KEEP_TRACE"] === "1")
    writeFileSync(join(folder, `${name}.trace.json`), JSON.stringify(trace));
  const maps = new SourceMaps(settings.dist);
  return {
    value,
    profile: {
      hotspots: hotspots(cpu, maps, 20),
      files: fileTotals(cpu, maps, 15),
      mainThread: mainThreadBreakdown(trace),
    },
  };
}

function bytesByType(session: Session) {
  const groups: Record<string, { count: number; kB: number }> = {};
  for (const request of session.network.list()) {
    const type = request.url.includes("/data/") && request.type === "Fetch" ? "Data" : request.type;
    const group = (groups[type] ??= { count: 0, kB: 0 });
    group.count += 1;
    group.kB += request.bytes / 1024;
  }
  for (const group of Object.values(groups)) group.kB = round(group.kB);
  return groups;
}

// --- Start ---------------------------------------------------------------------------------

async function startMetrics(session: Session): Promise<Omit<Result, "name" | "group" | "status">> {
  const record = await readRecord(session.page);
  const counters = await metrics(session.cdp);
  const fcp = record.fcp ?? Number.NaN;
  const lcp = record.lcp.at(-1)?.t ?? Number.NaN;
  const after = record.longtasks.filter((task) => task.t >= fcp);
  const scripts = session.network.list().filter((request) => request.type === "Script");
  const values: Record<string, number> = {
    ttfb: round(record.ttfb ?? Number.NaN),
    fcp: round(fcp),
    lcp: round(lcp),
    cls: layoutShiftScore(record.shifts),
    tbt: round(sum(after.map((task) => Math.max(0, task.d - 50)))),
    longTasks: record.longtasks.length,
    longestTask: round(Math.max(0, ...record.longtasks.map((task) => task.d))),
    cachedRequests: session.network.list().filter((request) => request.cached).length,
    jsRequests: scripts.length,
    jsKB: round(sum(scripts.map((request) => request.bytes)) / 1024),
    jsExecMs: round((counters["ScriptDuration"] ?? 0) * 1000),
    taskMs: round((counters["TaskDuration"] ?? 0) * 1000),
    layoutMs: round(
      ((counters["LayoutDuration"] ?? 0) + (counters["RecalcStyleDuration"] ?? 0)) * 1000,
    ),
    requests: session.network.list().length,
    totalKB: round(sum(session.network.list().map((request) => request.bytes)) / 1024),
    heapMB: round((counters["JSHeapUsedSize"] ?? 0) / 2 ** 20),
    domNodes: counters["Nodes"] ?? 0,
  };
  for (const [key, mark] of [
    ["firstTile", "atlas:first-tile"],
    ["pinsDrawn", "atlas:pins-drawn"],
    ["mapComplete", "atlas:map-complete"],
    ["panelReady", "atlas:panel-interactive"],
  ] as const) {
    const at = record.marks.find((entry) => entry.name === mark)?.t;
    if (at !== undefined) values[key] = round(at);
  }
  return { values, bytes: bytesByType(session) };
}

const selected = (settings: Settings, name: string) => settings.only?.test(name) ?? true;

async function startScenario(
  settings: Settings,
  page: string,
  path: string,
  viewport: typeof DESKTOP | typeof PHONE,
): Promise<ReadonlyArray<Result>> {
  const size = viewport.width < 600 ? "390" : "1440";
  const region = page === "region";
  const coldName = `start-${page}-${size}-cold`;
  const warmName = `start-${page}-${size}-warm`;
  const cold: Array<Result> = [];
  const warm: Array<Result> = [];
  const wantCold = selected(settings, coldName);
  const wantWarm = selected(settings, warmName);
  for (let run = 0; run < settings.runs; run += 1) {
    const session = await open(settings, viewport);
    const navigate = async () => {
      const response = await session.page.goto(`${settings.origin}${path}`, { waitUntil: "load" });
      if (!response?.ok()) throw new Error(`navigation failed: ${response?.status()}`);
      if (page === "item" || page === "bestiary") {
        const dialog = session.page.getByRole("dialog").first();
        await dialog.getByRole("heading").first().waitFor();
        const loading = page === "item" ? en.items.loading : en.monster.browse.loading;
        await dialog.getByText(loading, { exact: true }).waitFor({ state: "hidden" });
      }
      await settle(session, region);
    };
    const measure = async (name: string, first: boolean): Promise<Result> => {
      session.network.clear();
      const { value, profile } = await profiled(settings, session, first ? name : "", async () => {
        await navigate();
        return startMetrics(session);
      });
      const document = session.network.list().find((request) => request.type === "Document");
      const target = value.values["pinsDrawn"] ?? value.values["panelReady"] ?? value.values["lcp"];
      const until =
        document === undefined || target === undefined ? Infinity : document.start + target / 1000;
      return {
        name,
        group: "start",
        status: "ok",
        ...value,
        ...(first && name === coldName
          ? {
              criticalPath: criticalPath(
                session.network
                  .list()
                  .filter((r) =>
                    ["Document", "Script", "Stylesheet", "Fetch", "XHR", "Font"].includes(r.type),
                  ),
                until,
                settings.targets.aliases,
              ),
            }
          : {}),
        ...(profile === undefined ? {} : { profile }),
      };
    };
    try {
      if (wantCold)
        cold.push(
          await measure(
            coldName,
            cold.every((r) => r.status !== "ok"),
          ),
        );
      else await navigate();
      if (wantWarm)
        warm.push(
          await measure(
            warmName,
            warm.every((r) => r.status !== "ok"),
          ),
        );
    } catch (error) {
      if (wantCold && cold.length === run) cold.push(failure(coldName, "start", error));
      if (wantWarm) warm.push(failure(warmName, "start", error));
    } finally {
      await session.context.close();
    }
  }
  return [summarise(cold), summarise(warm)].filter((result) => result !== undefined);
}

function success(
  name: string,
  group: string,
  { value, profile }: { readonly value: Measurement; readonly profile?: Profiled },
): Result {
  return { name, group, status: "ok", ...value, ...(profile === undefined ? {} : { profile }) };
}

const failure = (name: string, group: string, error: unknown, limit = 240): Result => ({
  name,
  group,
  status: "failed",
  note: String(error).slice(0, limit),
  values: {},
});

function medianFrames(runs: ReadonlyArray<FrameStats>): FrameStats {
  const mid = (key: keyof FrameStats) => median(runs.map((run) => run[key]));
  return {
    frames: mid("frames"),
    p50: mid("p50"),
    p95: mid("p95"),
    p99: mid("p99"),
    longest: mid("longest"),
    longFrames: mid("longFrames"),
    dropped: mid("dropped"),
  };
}

// One result per scenario: the median of each value over the runs that succeeded.
export function summarise(runs: ReadonlyArray<Result>): Result | undefined {
  const ok = runs.filter((run) => run.status === "ok");
  const first = ok[0] ?? runs.find((run) => run.status === "failed") ?? runs[0];
  if (first === undefined) return undefined;
  const values: Record<string, number> = {};
  for (const key of new Set(ok.flatMap((run) => Object.keys(run.values)))) {
    values[key] = median(ok.map((run) => run.values[key] ?? Number.NaN));
  }
  values["failedRuns"] = runs.filter((run) => run.status === "failed").length;
  values["contendedRuns"] = ok.filter(
    (run) => (run.values["machineCpuPct"] ?? 0) > CONTENDED_PCT,
  ).length;
  const bytes: Record<string, { count: number; kB: number }> = {};
  for (const key of new Set(ok.flatMap((run) => Object.keys(run.bytes ?? {})))) {
    bytes[key] = {
      count: median(ok.map((run) => run.bytes?.[key]?.count ?? 0)),
      kB: median(ok.map((run) => run.bytes?.[key]?.kB ?? 0)),
    };
  }
  const frameRuns = ok.flatMap((run) => (run.frames === undefined ? [] : [run.frames]));
  const frames = frameRuns.length === 0 ? undefined : medianFrames(frameRuns);
  const profile = runs.find((run) => run.profile !== undefined)?.profile;
  const path = runs.find((run) => run.criticalPath !== undefined)?.criticalPath;
  return {
    name: first.name,
    group: first.group,
    status: ok.length > 0 ? "ok" : first.status,
    ...(first.note === undefined ? {} : { note: first.note }),
    values: { ...values, runs: ok.length },
    bytes,
    ...(frames === undefined ? {} : { frames }),
    ...(path === undefined ? {} : { criticalPath: path }),
    ...(profile === undefined ? {} : { profile }),
  };
}

// --- Map runtime ---------------------------------------------------------------------------

const mapLocator = (page: Page) => page.getByRole("application", { name: en.map.label });

async function mapBox(page: Page) {
  const box = await mapLocator(page).boundingBox();
  if (box === null) throw new Error("the map is not on the page");
  // Right of the left panel, where a drag reaches the map.
  return {
    x: box.x + box.width * 0.62,
    y: box.y + box.height * 0.5,
  };
}

type Action = (page: Page, cdp: CDPSession) => Promise<void>;

// The map writes its camera to the URL on OpenLayers moveend.
async function waitForMove(page: Page, before: URLSearchParams, key: "x" | "y" | "res") {
  await page.waitForFunction(
    ({ key, previous }) => {
      const current = new URL(location.href).searchParams.get(key);
      return current !== null && current !== previous;
    },
    { key, previous: before.get(key) },
  );
}

const pan: Action = async (page) => {
  const box = await mapBox(page);
  for (const [dx, dy] of [
    [-300, 0],
    [0, -200],
    [300, 200],
  ] as const) {
    const before = new URL(page.url()).searchParams;
    await page.mouse.move(box.x, box.y);
    await page.mouse.down();
    for (let step = 1; step <= 30; step += 1) {
      await page.mouse.move(box.x + (dx * step) / 30, box.y + (dy * step) / 30);
    }
    await page.mouse.up();
    await waitForMove(page, before, dx === 0 ? "y" : "x");
  }
};

// Swift throws that trigger OpenLayers' kinetic inertia and coast until moveend.
const fling: Action = async (page) => {
  const box = await mapBox(page);
  for (const [dx, dy] of [
    [-280, -80],
    [280, 100],
    [-240, 140],
  ] as const) {
    const before = new URL(page.url()).searchParams;
    await page.mouse.move(box.x, box.y);
    await page.mouse.down();
    for (let step = 1; step <= 6; step += 1) {
      await page.mouse.move(box.x + (dx * step) / 6, box.y + (dy * step) / 6);
      await sleep(10);
    }
    await page.mouse.up();
    await waitForMove(page, before, "x");
    await sleep(100);
  }
};

const buttons: Action = async (page) => {
  const zoomIn = page.locator(`button[aria-label="${en.overview.zoomIn}"]`);
  const zoomOut = page.locator(`button[aria-label="${en.overview.zoomOut}"]`);
  const press = async (button: Locator, clicks: number) => {
    if (await button.isDisabled()) return;
    const before = new URL(page.url()).searchParams;
    for (let i = 0; i < clicks; i += 1) {
      if (await button.isDisabled()) break;
      await button.click();
      await sleep(40);
    }
    await waitForMove(page, before, "res");
    await sleep(150);
  };
  const atMin = await zoomOut.isDisabled();
  const first = atMin ? zoomIn : zoomOut;
  const second = atMin ? zoomOut : zoomIn;
  await press(first, 1);
  await press(first, 1);
  await press(second, 1);
  await press(second, 1);
  await press(first, 3);
  await press(second, 3);
};

const zoomGesture =
  (pinch: boolean): Action =>
  async (page, cdp) => {
    const box = await mapBox(page);
    for (const direction of [-1, 1, -1, 1]) {
      // A floating panel (an indoor plan's name) can land under the pointer once zoomed and take
      // every later wheel event, so each direction starts on a point where the map itself is.
      const point = await onMap(page, box);
      Object.assign(box, point);
      await page.mouse.move(box.x, box.y);
      const before = new URL(page.url()).searchParams;
      for (let tick = 0; tick < 8; tick += 1) {
        if (pinch) {
          // Chromium delivers a trackpad pinch to the map as a Ctrl+wheel event.
          await cdp.send("Input.dispatchMouseEvent", {
            type: "mouseWheel",
            x: box.x,
            y: box.y,
            deltaX: 0,
            deltaY: direction * 12,
            modifiers: 2,
          });
        } else await page.mouse.wheel(0, direction * 100);
        await sleep(16);
      }
      // Zooming in may already be at the limit. The following zoom out must move.
      if (direction === 1) await waitForMove(page, before, "res");
      // A slow frame can hold the last gesture's moveend past a fixed pause; a symmetric pinch then
      // returns to the URL's stale `res` and never "moves". Wait until the URL has settled.
      await waitForSettledUrl(page);
    }
  };

async function onMap(page: Page, from: { x: number; y: number }) {
  return page.evaluate(({ x, y }) => {
    const map = document.querySelector(".atlas-map");
    for (const [dx, dy] of [
      [0, 0],
      [0, 120],
      [0, -120],
      [160, 0],
      [-160, 0],
      [160, 160],
      [-160, -160],
    ] as const) {
      const hit = document.elementFromPoint(x + dx, y + dy);
      if (map !== null && hit !== null && map.contains(hit)) return { x: x + dx, y: y + dy };
    }
    return { x, y };
  }, from);
}

// Read in the page after two frames, so a main thread busy with a long frame is waited for.
async function waitForSettledUrl(page: Page, quietMs = 400, timeoutMs = 30_000): Promise<void> {
  const framed = () =>
    page.evaluate(
      () =>
        new Promise<string>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(location.href))),
        ),
    );
  const deadline = Date.now() + timeoutMs;
  let last = await framed();
  while (Date.now() < deadline) {
    await sleep(quietMs);
    const now = await framed();
    if (now === last) return;
    last = now;
  }
}
const wheel = zoomGesture(false);

const searchBox = (page: Page) => page.getByRole("combobox", { name: en.search.label });

async function focusSearch(page: Page): Promise<Locator> {
  const box = searchBox(page);
  if (!(await box.isVisible().catch(() => false))) {
    await mapLocator(page).focus();
    await page.keyboard.press("/");
  }
  await box.focus();
  return box;
}

async function prepareFlight(page: Page, targets: Targets): Promise<Action> {
  const destination = targets.largest.destination;
  if (destination === undefined) throw new Error("no named signpost for this region");
  const box = await focusSearch(page);
  await box.fill(destination.query);
  const option = page.locator(`[data-result-id="spot:${destination.spot}"]`);
  await option.waitFor();
  const start = new URL(page.url()).searchParams;
  const camera = [start.get("x"), start.get("y")];
  return async () => {
    await option.click();
    await page.waitForFunction(
      ({ camera, sel }) => {
        const params = new URL(location.href).searchParams;
        return (
          params.get("sel") === sel &&
          (params.get("x") !== camera[0] || params.get("y") !== camera[1])
        );
      },
      { camera, sel: destination.sel },
    );
  };
}

// The GL layer's list counters, where the build has them.
const glCounters = (page: Page) =>
  page.evaluate(() => {
    const stats: unknown = Reflect.get(window, "__atlasGlStats");
    if (typeof stats !== "function") return undefined;
    const read: unknown = stats();
    if (typeof read !== "object" || read === null || !("listsMade" in read)) return undefined;
    const count = (name: string): number => {
      const value: unknown = Reflect.get(read, name);
      return typeof value === "number" ? value : 0;
    };
    return {
      listsMade: count("listsMade"),
      listMs: count("listMs"),
      badgesMade: count("badgesMade"),
      aheadMs: count("aheadMs"),
    };
  });

async function framesOf(page: Page, cdp: CDPSession, action: Action) {
  const t0 = await pageNow(page);
  const before = await glCounters(page);
  if (popInEnabled) await startPopIn(page, cdp);
  await startFrames(page);
  await action(page, cdp);
  await afterPaint(page);
  const frames = await stopFrames(page);
  const popIns = popInEnabled ? await stopPopIn(page) : undefined;
  const after = await glCounters(page);
  if (popIns !== undefined && popIns.popIns > 0) {
    console.log(`[perf] pop-ins by size ${JSON.stringify(popIns.bySize)}`);
    console.log(`[perf] pop-ins by kind ${JSON.stringify(popIns.byKind)}`);
    for (const sample of popIns.samples.filter((each) => each.kind !== "glide"))
      console.log(`[perf] pop-in ${JSON.stringify(sample)}`);
  }
  const record = await readRecord(page);
  const tasks = record.longtasks.filter((task) => task.t >= t0);
  const loafs = record.loafs.filter((frame) => frame.t >= t0);
  return {
    frames: frameStats(frames),
    values: {
      longTasks: tasks.length,
      longestTask: round(Math.max(0, ...tasks.map((task) => task.d))),
      loafBlockingMs: round(sum(loafs.map((frame) => frame.blocking))),
      ...(before === undefined || after === undefined
        ? {}
        : {
            glListsMade: after.listsMade - before.listsMade,
            glListMs: round(after.listMs - before.listMs),
            glBadgesMade: after.badgesMade - before.badgesMade,
            glAheadMs: round(after.aheadMs - before.aheadMs),
          }),
      ...(popIns === undefined
        ? {}
        : {
            popIns: popIns.popIns,
            popInFrames: popIns.compared,
            popInGlide: popIns.byKind.glide,
            popInFade: popIns.byKind.fade,
            popInEdge: popIns.byKind.edge,
            popInBlink: popIns.byKind.blink,
            popInCovered: popIns.byKind.covered,
            popInUntracked: popIns.byKind.untracked,
            popInBare: popIns.byKind.bare,
          }),
    },
  };
}

export async function showAllFilters(page: Page, text: typeof en = en): Promise<void> {
  const tab = page.getByRole("tab", { name: text.filters.heading });
  if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
  await page.getByRole("button", { name: text.filters.viewOptions, exact: true }).first().click();
  await page.getByRole("button", { name: text.filters.showAll, exact: true }).click();
  await page.keyboard.press("Escape");
}

export async function showDenseFilters(page: Page, text: typeof en = en): Promise<void> {
  await showAllFilters(page, text);
  const allContainers = page.getByRole("button", { name: text.catalog.allContainers, exact: true });
  if (
    (await allContainers.isVisible().catch(() => false)) &&
    (await allContainers.getAttribute("aria-pressed")) !== "true"
  ) {
    await allContainers.click();
  }
  const monsters = page.getByRole("button", { name: en.monster.layer, exact: true });
  if (
    (await monsters.isVisible().catch(() => false)) &&
    (await monsters.getAttribute("aria-pressed")) !== "true"
  ) {
    await monsters.click();
  }
}

async function mapScenarios(settings: Settings): Promise<ReadonlyArray<Result>> {
  const { bounds, finest, coarsest, quest } = settings.targets.largest;
  const middle = { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 };
  const zooms = { low: coarsest, mid: Math.sqrt(coarsest * finest), high: finest };
  const results: Array<Result> = [];
  // `tracked`: default filters over the objectives of the quest with the most, tracked.
  for (const mode of ["default", "all", "dense", "tracked"] as const) {
    if (mode === "tracked" && quest === undefined) continue;
    const { x, y } = mode === "tracked" && quest !== undefined ? quest : middle;
    for (const [zoom, res] of Object.entries(zooms)) {
      for (const [action, run] of [
        ["pan", pan],
        ["fling", fling],
        ["pinch", zoomGesture(true)],
        ["wheel", wheel],
        ["buttons", buttons],
        ["flyto", undefined],
      ] as const) {
        const name = `map-${action}-${zoom}-${mode}`;
        if (!selected(settings, name)) continue;
        settings.log(name);
        const attempts: Array<Result> = [];
        for (let attempt = 0; attempt < settings.runs; attempt += 1) {
          const session = await open(settings, DESKTOP);
          try {
            await session.page.goto(
              regionUrl(settings, {
                x,
                y,
                res,
                ...(mode === "tracked" && quest !== undefined ? { quest: quest.id } : {}),
              }),
            );
            await settle(session, true);
            if (mode === "all") {
              await showAllFilters(session.page);
              await settle(session, false);
            } else if (mode === "dense") {
              await showDenseFilters(session.page);
              await settle(session, false);
            }
            const gesture = run ?? (await prepareFlight(session.page, settings.targets));
            const result = await profiled(
              settings,
              session,
              attempts.some((r) => r.status === "ok") ? "" : name,
              () => framesOf(session.page, session.cdp, gesture),
            );
            attempts.push(success(name, "map", result));
          } catch (error) {
            attempts.push(failure(name, "map", error));
          } finally {
            await session.context.close();
          }
        }
        const summary = summarise(attempts);
        if (summary !== undefined) results.push(summary);
      }
    }
  }
  return results;
}

// --- Interactions --------------------------------------------------------------------------

// INP-style latency: the longest event-timing duration among the action's interactions, and the
// time until `ready` resolves (data loading included).
async function interact(
  session: Session,
  action: () => Promise<void>,
  ready: () => Promise<unknown>,
): Promise<{ values: Record<string, number>; frames: FrameStats }> {
  const { page } = session;
  await startFrames(page);
  const t0 = await pageNow(page);
  await action();
  await ready();
  const readyAt = await afterPaint(page);
  const frames = await stopFrames(page);
  const record = await readRecord(page);
  const events = record.events.filter((event) => event.t >= t0 && event.id > 0);
  const tasks = record.longtasks.filter((task) => task.t >= t0);
  return {
    values: {
      inp: round(Math.max(0, ...events.map((event) => event.d))),
      inputDelay: round(Math.max(0, ...events.map((event) => event.input))),
      readyMs: round(
        readyAt - (record.inputAt !== undefined && record.inputAt >= t0 ? record.inputAt : t0),
      ),
      longTasks: tasks.length,
      longestTask: round(Math.max(0, ...tasks.map((task) => task.d))),
    },
    frames: frameStats(frames),
  };
}

const tabFor = (page: Page, label: string) => page.getByRole("tab", { name: label, exact: true });
const panelFor = (page: Page, label: string) =>
  page.getByRole("tabpanel", { name: label, exact: true });

async function tabReady(page: Page, label: string) {
  const panel = panelFor(page, label);
  if (label === en.filters.heading)
    await panel.getByRole("button", { name: en.filters.viewOptions, exact: true }).waitFor();
  else if (label === en.seo.guide.tab) await panel.getByRole("article").waitFor();
  else await panel.getByRole("searchbox").first().waitFor();
}

async function openTab(page: Page, label: string) {
  const tab = tabFor(page, label);
  if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
  await tabReady(page, label);
  return panelFor(page, label);
}

async function typeQuery(page: Page, query: string) {
  const values: Record<string, number> = {};
  const box = await focusSearch(page);
  await box.fill("");
  const results = page
    .locator("[data-result-id]")
    .first()
    .or(page.getByText(en.search.noResults, { exact: true }))
    .first();
  let typed = "";
  const letters = Array.from(new Intl.Segmenter().segment(query), (part) => part.segment);
  for (const [index, letter] of letters.entries()) {
    const t0 = await pageNow(page);
    await box.pressSequentially(letter);
    typed += letter;
    if ((await box.inputValue()) !== typed) throw new Error("search input lost a character");
    if (typed.trim() !== "") await results.waitFor();
    const at = await afterPaint(page);
    const record = await readRecord(page);
    const events = record.events.filter((event) => event.t >= t0 && event.id > 0);
    const paint = round(
      at - (record.inputAt !== undefined && record.inputAt >= t0 ? record.inputAt : t0),
    );
    const inp = Math.max(0, ...events.map((event) => event.d));
    values[`paint${index + 1}`] = paint;
    values[`inp${index + 1}`] = inp;
    values["maxPaint"] = Math.max(values["maxPaint"] ?? 0, paint);
    values["maxInp"] = Math.max(values["maxInp"] ?? 0, inp);
  }
  return { values };
}

type Measure = () => Promise<Measurement>;
type Prepare = (session: Session) => Promise<Measure | string>;

async function interactionScenarios(settings: Settings): Promise<ReadonlyArray<Result>> {
  const results: Array<Result> = [];
  const { largest } = settings.targets;
  const scenario = async (
    name: string,
    prepare: Prepare,
    camera?: { x: number; y: number; res: number; floor?: string },
  ) => {
    if (!selected(settings, name)) return;
    settings.log(name);
    const session = await open(settings, DESKTOP);
    try {
      await session.page.goto(regionUrl(settings, camera));
      await settle(session, true);
      const measure = await prepare(session);
      if (typeof measure === "string") {
        results.push({ name, group: "interaction", status: "skipped", note: measure, values: {} });
        return;
      }
      const result = await profiled(settings, session, name, measure);
      results.push(success(name, "interaction", result));
    } catch (error) {
      results.push(failure(name, "interaction", error));
    } finally {
      await session.context.close();
    }
  };
  const click =
    (session: Session, target: Locator, ready: () => Promise<unknown>): Measure =>
    () =>
      interact(session, () => target.click(), ready);

  for (const [id, label] of [
    ["quests", en.quests.heading],
    ["gwent", en.gwent.checklist.heading],
    ["items", en.items.browse.heading],
    ["bestiary", en.monster.browse.tab],
    ["guide", en.seo.guide.tab],
    ["filters", en.filters.heading],
  ] as const) {
    await scenario(`tab-${id}`, async (session) => {
      const { page } = session;
      const tab = tabFor(page, label);
      if (!(await tab.isVisible())) return "no such tab";
      if ((await tab.getAttribute("aria-selected")) === "true") {
        await tab.click();
        await panelFor(page, label).waitFor({ state: "hidden" });
      }
      return click(session, tab, () => tabReady(page, label));
    });
  }

  const pin = largest.pins.find((p) => p.id === largest.destination?.sel) ?? largest.pins[0];
  await scenario(
    "pin-card",
    async (session) => {
      if (pin === undefined) return "no pins";
      const { page } = session;
      const map = await mapLocator(page).boundingBox();
      if (map === null) throw new Error("no map");
      return () =>
        interact(
          session,
          () => page.mouse.click(map.x + map.width / 2, map.y + map.height / 2),
          () => page.getByRole("region", { name: en.feature.card }).waitFor(),
        );
    },
    pin === undefined ? undefined : { ...pin, res: largest.finest },
  );

  await scenario(
    "search-typing",
    async ({ page }) =>
      () =>
        typeQuery(page, settings.query),
  );
  await scenario("select-quest", async (session) => {
    const { page } = session;
    const panel = await openTab(page, en.quests.heading);
    const quest = panel.locator("li button").first();
    await quest.waitFor();
    return click(session, quest, () =>
      panel.getByRole("button", { name: en.quests.back, exact: true }).waitFor(),
    );
  });

  for (const name of ["monster-view", "monster-dialog"]) {
    await scenario(name, async (session) => {
      const { page } = session;
      const panel = await openTab(page, en.monster.browse.tab);
      const monster = panel.getByRole("button", { name: named(en.monster.browse.choose) }).first();
      await monster.waitFor();
      const full = page.getByRole("button", { name: en.monster.full.open }).first();
      if (name === "monster-view") return click(session, monster, () => full.waitFor());
      await monster.click();
      await full.waitFor();
      return click(session, full, () =>
        page.getByRole("dialog").getByRole("heading").first().waitFor(),
      );
    });
  }

  await scenario("item-view", async (session) => {
    const { page } = session;
    const panel = await openTab(page, en.items.browse.heading);
    const item = panel.getByRole("button", { name: named(en.items.browse.choose) }).first();
    await item.waitFor();
    const sources = page.getByRole("region", { name: named(en.items.heading) });
    return click(session, item, async () => {
      await sources.waitFor();
      await sources.getByText(en.items.loading, { exact: true }).waitFor({ state: "hidden" });
    });
  });

  const floors = largest.floors;
  for (let index = 0; index < (floors?.levels ?? 1); index += 1) {
    await scenario(
      `floor-${index + 1}`,
      async (session) => {
        if (!floors?.drawable) return "no multi-level plan at an available zoom";
        const { page } = session;
        const levels = page.getByRole("group", { name: en.interior.levels }).getByRole("button");
        await levels.first().waitFor();
        const target = levels.nth((await levels.count()) - 1 - index);
        if ((await target.getAttribute("aria-pressed")) === "true") {
          await levels.and(page.locator('[aria-pressed="false"]')).first().click();
          await target.and(page.locator('[aria-pressed="false"]')).waitFor();
        }
        return click(session, target, () =>
          target.and(page.locator('[aria-pressed="true"]')).waitFor(),
        );
      },
      !floors?.drawable ? undefined : { ...floors, res: largest.finest },
    );
  }

  await scenario("switch-region", async (session) => {
    const second = settings.targets.regions[1];
    if (second === undefined) return "only one region";
    const { page } = session;
    await page
      .getByRole("button", { name: named(en.region.switch) })
      .first()
      .click();
    const link = page
      .locator(`[role="menuitem"][href="/${second}"], [role="menuitem"][href^="/${second}?"]`)
      .first();
    await link.waitFor();
    const after = await pageNow(page);
    return click(session, link, () =>
      page.waitForFunction(
        ({ after, second }) =>
          location.pathname === `/${second}` &&
          performance.getEntriesByName("atlas:pins-drawn").some((mark) => mark.startTime > after),
        { after, second },
        { timeout: 120_000 },
      ),
    );
  });

  await scenario("switch-language", async (session) => {
    const { page } = session;
    const language = page.getByRole("button", { name: named(en.language.choose) }).first();
    if (!(await language.isVisible())) return "no language menu";
    await language.click();
    const choice = page.locator('[role="menuitemradio"][lang]:not([lang="en"])').first();
    const lang = await choice.getAttribute("lang");
    return click(session, choice, () =>
      page.waitForFunction((lang) => document.documentElement.lang === lang, lang),
    );
  });
  return results;
}

// --- Lists ---------------------------------------------------------------------------------

async function scrollToEnd(page: Page): Promise<number> {
  const scroller = await page.evaluateHandle(() => {
    const panel = [...document.querySelectorAll('[role="tabpanel"]')].find(
      (element) => element instanceof HTMLElement && element.offsetParent !== null,
    );
    const candidates = [panel, ...(panel?.querySelectorAll("*") ?? [])].filter(
      (element): element is HTMLElement =>
        element instanceof HTMLElement &&
        element.scrollHeight > element.clientHeight + 4 &&
        /(auto|scroll)/.test(getComputedStyle(element).overflowY),
    );
    return candidates.toSorted((a, b) => b.scrollHeight - a.scrollHeight)[0] ?? null;
  });
  const element = scroller.asElement();
  if (element === null) return 0;
  const box = await element.boundingBox();
  if (box === null) return 0;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  let steps = 0;
  let top = 0;
  let changed = Date.now();
  while (Date.now() - changed < 10_000) {
    await page.mouse.wheel(0, 240);
    steps += 1;
    await afterPaint(page);
    const position = await element.evaluate((node) => ({
      top: node.scrollTop,
      end: node.scrollHeight - node.clientHeight,
    }));
    if (position.top >= position.end - 2) return steps;
    if (position.top > top) {
      top = position.top;
      changed = Date.now();
    }
  }
  throw new Error("scroll stalled before reaching the end");
}

async function listScenarios(settings: Settings): Promise<ReadonlyArray<Result>> {
  const results: Array<Result> = [];
  for (const [id, label] of [
    ["items", en.items.browse.heading],
    ["bestiary", en.monster.browse.tab],
    ["quests", en.quests.heading],
    ["gwent", en.gwent.checklist.heading],
  ] as const) {
    const name = `scroll-${id}`;
    if (!selected(settings, name)) continue;
    const attempts: Array<Result> = [];
    for (let attempt = 0; attempt < settings.runs; attempt += 1) {
      attempts.push(
        await scrollOnce(
          settings,
          name,
          label,
          attempts.every((run) => run.status !== "ok"),
        ),
      );
    }
    const summary = summarise(attempts);
    if (summary !== undefined) results.push(summary);
  }
  return results;
}

async function scrollOnce(
  settings: Settings,
  name: string,
  label: string,
  first: boolean,
): Promise<Result> {
  const session = await open(settings, DESKTOP);
  try {
    await session.page.goto(regionUrl(settings), { waitUntil: "load", timeout: 120_000 });
    await settle(session, true);
    await openTab(session.page, label);
    await settle(session, false);
    let steps = 0;
    const { value, profile } = await profiled(settings, session, first ? name : "", () =>
      framesOf(session.page, session.cdp, async (page) => {
        steps = await scrollToEnd(page);
      }),
    );
    return {
      name,
      group: "list",
      status: steps === 0 ? "skipped" : "ok",
      ...(steps === 0 ? { note: "no scrolling list" } : {}),
      values: { ...value.values, wheelSteps: steps },
      frames: value.frames,
      ...(profile === undefined ? {} : { profile }),
    };
  } catch (error) {
    return failure(name, "list", error, 200);
  } finally {
    await session.context.close();
  }
}

// --- Saves ---------------------------------------------------------------------------------

async function saveScenarios(settings: Settings): Promise<ReadonlyArray<Result>> {
  const results: Array<Result> = [];
  for (const [index, file] of settings.saves.entries()) {
    const name = `save-load-${index + 1}`;
    if (!selected(settings, name)) continue;
    const session = await open(settings, DESKTOP);
    const { page } = session;
    try {
      await page.goto(regionUrl(settings), { waitUntil: "load", timeout: 120_000 });
      await settle(session, true);
      const tab = page.getByRole("tab", { name: en.filters.heading, exact: true });
      if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
      await page.getByRole("button", { name: en.progress.settings, exact: true }).first().click();
      const dialog = page.getByRole("dialog", { name: en.progress.title });
      await dialog.getByRole("button", { name: en.save.import }).waitFor();
      await afterPaint(page);
      const result = await profiled(settings, session, name, async () => {
        const start = await pageNow(page);
        const measured = await interact(
          session,
          () => dialog.locator('input[type="file"][accept=".sav"]').setInputFiles(file),
          () => dialog.getByText(named(en.save.synced)).first().waitFor({ timeout: 120_000 }),
        );
        const record = await readRecord(page);
        const measure = (mark: string) => {
          const entry = record.marks.find((entry) => entry.name === mark && entry.t >= start);
          if (entry === undefined) throw new Error("missing import measurement: " + mark);
          return round(entry.d);
        };
        return {
          ...measured,
          values: {
            ...measured.values,
            decodeMs: measure("atlas:save-decode"),
            joinIndexMs: measure("atlas:save-join-index"),
            joinWaitMs: measure("atlas:save-join-wait"),
            joinMs: measure("atlas:save-join"),
          },
        };
      });
      results.push(success(name, "save", result));
    } catch (error) {
      results.push(failure(name, "save", error, 200));
    } finally {
      await session.context.close();
    }
  }
  return results;
}

// --- Memory --------------------------------------------------------------------------------

async function heap(session: Session): Promise<Record<string, number>> {
  await collectGarbage(session.cdp);
  const counters = await metrics(session.cdp);
  const dom = await session.cdp.send("Memory.getDOMCounters");
  const live = await session.page.evaluate(() => {
    let count = 0;
    const walk = (root: Node) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ALL);
      for (let node: Node | null = walker.currentNode; node !== null; node = walker.nextNode()) {
        count += 1;
        if (node instanceof Element && node.shadowRoot !== null) walk(node.shadowRoot);
      }
    };
    walk(document);
    return count;
  });
  const { detachedNodes } = await session.cdp.send("DOM.getDetachedDomNodes");
  return {
    heapMB: round((counters["JSHeapUsedSize"] ?? 0) / 2 ** 20),
    domNodes: dom.nodes,
    liveNodes: live,
    unattachedNodes: Math.max(0, dom.nodes - live),
    detachedRoots: detachedNodes.length,
    listeners: dom.jsEventListeners,
  };
}

async function memoryScenario(settings: Settings): Promise<ReadonlyArray<Result>> {
  if (!selected(settings, "memory")) return [];
  const session = await open(settings, DESKTOP, false);
  const { page } = session;
  try {
    await page.goto(regionUrl(settings), { waitUntil: "load", timeout: 120_000 });
    await settle(session, true);
    const result = await profiled(settings, session, "memory", async () => {
      const loaded = await heap(session);
      const end = Date.now() + settings.useSeconds * 1000;
      const labels = [
        en.quests.heading,
        en.items.browse.heading,
        en.monster.browse.tab,
        en.gwent.checklist.heading,
        en.filters.heading,
      ];
      let rounds = 0;
      while (Date.now() < end) {
        await pan(page, session.cdp);
        await wheel(page, session.cdp);
        const label = labels[rounds % labels.length];
        if (label !== undefined) await openTab(page, label);
        const flight = await prepareFlight(page, settings.targets);
        await flight(page, session.cdp);
        await page.keyboard.press("Escape");
        rounds += 1;
      }
      await openTab(page, en.filters.heading);
      await settle(session, false);
      const used = await heap(session);
      const values: Record<string, number> = { rounds };
      for (const [key, value] of Object.entries(loaded)) {
        values[`${key}AfterLoad`] = value;
        values[`${key}AfterUse`] = used[key] ?? Number.NaN;
        values[`${key}Growth`] = round((used[key] ?? Number.NaN) - value);
      }
      return { values };
    });
    return [success("memory", "memory", result)];
  } catch (error) {
    return [failure("memory", "memory", error, 200)];
  } finally {
    await session.context.close();
  }
}

// --- All -----------------------------------------------------------------------------------

export async function runAll(settings: Settings): Promise<ReadonlyArray<Result>> {
  const results: Array<Result> = [];
  const pages: ReadonlyArray<readonly [string, string | undefined]> = [
    ["home", "/"],
    ["region", `/${settings.targets.largest.id}`],
    ["bestiary", settings.targets.bestiaryPath],
    ["item", settings.targets.itemPath],
  ];
  for (const [page, path] of pages) {
    for (const viewport of [DESKTOP, PHONE]) {
      const size = viewport.width < 600 ? "390" : "1440";
      if (
        !selected(settings, `start-${page}-${size}-cold`) &&
        !selected(settings, `start-${page}-${size}-warm`)
      )
        continue;
      if (path === undefined) {
        for (const state of ["cold", "warm"]) {
          const name = `start-${page}-${size}-${state}`;
          if (selected(settings, name))
            results.push({
              name,
              group: "start",
              status: "skipped",
              note: "no such page in this build",
              values: {},
            });
        }
        continue;
      }
      settings.log(`start ${page} ${size}`);
      results.push(...(await startScenario(settings, page, path, viewport)));
    }
  }
  settings.log("map");
  results.push(...(await mapScenarios(settings)));
  settings.log("interactions");
  results.push(...(await interactionScenarios(settings)));
  settings.log("lists");
  results.push(...(await listScenarios(settings)));
  settings.log("saves");
  results.push(...(await saveScenarios(settings)));
  settings.log("memory");
  results.push(...(await memoryScenario(settings)));
  return results;
}
