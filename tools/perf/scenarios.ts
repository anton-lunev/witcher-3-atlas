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
  armPaintAfterChange,
  installCollector,
  pageNow,
  readRecord,
  startFrames,
  stopFrames,
  type PageRecord,
} from "./page.ts";
import { machineLoad } from "./load.ts";
import { type FrameStats, frameStats, round, sum } from "./stats.ts";
import type { Targets } from "./targets.ts";

export interface Settings {
  readonly browser: Browser;
  readonly origin: string;
  readonly dist: string;
  readonly targets: Targets;
  readonly out: string;
  readonly runs: number;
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
  network = true,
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
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  const cdp = await context.newCDPSession(page);
  const log = new NetworkLog(cdp);
  await throttle(cdp, network);
  return { context, page, cdp, network: log };
}

const regionUrl = (
  settings: Settings,
  camera?: { x: number; y: number; res: number },
  extra = "",
) =>
  `${settings.origin}/${settings.targets.largest.id}${
    camera === undefined
      ? extra === ""
        ? ""
        : `?${extra}`
      : `?x=${round(camera.x, 0)}&y=${round(camera.y, 0)}&res=${round(camera.res, 3)}${extra === "" ? "" : `&${extra}`}`
  }`;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const markAfter = (record: PageRecord, name: string, after = 0) =>
  record.marks.find((mark) => mark.name === name && mark.t >= after)?.t;

// Waits for the load event, the region's milestones when it is a region, and 1.5 s without a
// request in flight; at most `limit` ms.
async function settle(session: Session, region: boolean, limit = 60_000, after = 0): Promise<void> {
  const deadline = Date.now() + limit;
  let quietSince = Date.now();
  while (Date.now() < deadline) {
    await sleep(250);
    if (session.network.inflight() > 0) {
      quietSince = Date.now();
      continue;
    }
    if (region) {
      const record = await readRecord(session.page).catch(() => undefined);
      if (record === undefined || markAfter(record, "atlas:pins-drawn", after) === undefined)
        continue;
    }
    if (Date.now() - quietSince >= 1500) return;
  }
}

// Work counts hold up better than wall-clock times on a busy machine: the page's main-thread task,
// script, layout and style time, how many layouts and style recalculations it ran, and how busy the
// whole machine was meanwhile (docs/performance.md, Contention).
async function counted<T>(session: Session, body: () => Promise<T>): Promise<T> {
  const load = machineLoad();
  const before = await metrics(session.cdp).catch(() => undefined);
  const value = await body();
  const after = await metrics(session.cdp).catch(() => undefined);
  const values =
    typeof value === "object" && value !== null && "values" in value ? value.values : undefined;
  if (typeof values === "object" && values !== null) {
    const delta = (key: string, scale = 1) =>
      before === undefined || after === undefined
        ? Number.NaN
        : // A reload starts the page's counters again from zero.
          round(
            ((after[key] ?? 0) -
              ((after[key] ?? 0) < (before[key] ?? 0) ? 0 : (before[key] ?? 0))) *
              scale,
          );
    Object.assign(values, {
      workTaskMs: delta("TaskDuration", 1000),
      workScriptMs: delta("ScriptDuration", 1000),
      workLayoutMs: delta("LayoutDuration", 1000),
      workStyleMs: delta("RecalcStyleDuration", 1000),
      layouts: delta("LayoutCount"),
      styleRecalcs: delta("RecalcStyleCount"),
      machineCpuPct: load(),
    });
  }
  return value;
}

async function profiled<T>(
  settings: Settings,
  session: Session,
  name: string,
  body: () => Promise<T>,
): Promise<{ readonly value: T; readonly profile?: Profiled }> {
  if (!settings.profile.has(name)) return { value: await counted(session, body) };
  await startTrace(session.cdp);
  await startProfile(session.cdp);
  const value = await counted(session, body);
  const cpu = await stopProfile(session.cdp);
  const trace = await stopTrace(session.cdp);
  const folder = join(settings.out, "profiles");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${name}.cpuprofile`), JSON.stringify(cpu));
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
    group.kB = round(group.kB + request.bytes / 1024);
  }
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
    ttfb: round(record.nav?.ttfb ?? Number.NaN),
    fcp: round(fcp),
    lcp: round(lcp),
    cls: round(sum(record.shifts.filter((shift) => !shift.input).map((shift) => shift.value)), 3),
    tbt: round(sum(after.map((task) => Math.max(0, task.d - 50)))),
    longTasks: record.longtasks.length,
    longestTask: round(Math.max(0, ...record.longtasks.map((task) => task.d))),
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
    const at = markAfter(record, mark);
    if (at !== undefined) values[key] = round(at);
  }
  return { values, bytes: bytesByType(session) };
}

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
  for (let run = 0; run < settings.runs; run += 1) {
    const session = await open(settings, viewport);
    try {
      const { value, profile } = await profiled(
        settings,
        session,
        run === 0 ? coldName : "",
        async () => {
          await session.page.goto(`${settings.origin}${path}`, {
            waitUntil: "load",
            timeout: 120_000,
          });
          await settle(session, region);
          return startMetrics(session);
        },
      );
      const document = session.network.list().find((request) => request.type === "Document");
      const record = await readRecord(session.page);
      const target = markAfter(record, region ? "atlas:pins-drawn" : "atlas:panel-interactive");
      const until =
        document === undefined
          ? Number.POSITIVE_INFINITY
          : document.start + (target ?? record.lcp.at(-1)?.t ?? 1e9) / 1000;
      cold.push({
        name: coldName,
        group: "start",
        status: "ok",
        ...value,
        ...(run === 0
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
      });
      session.network.clear();
      const again = await profiled(settings, session, run === 0 ? warmName : "", async () => {
        await session.page.goto(`${settings.origin}${path}`, {
          waitUntil: "load",
          timeout: 120_000,
        });
        await settle(session, region);
        return startMetrics(session);
      });
      warm.push({
        name: warmName,
        group: "start",
        status: "ok",
        ...again.value,
        ...(again.profile === undefined ? {} : { profile: again.profile }),
      });
    } catch (error) {
      cold.push({
        name: coldName,
        group: "start",
        status: "failed",
        note: String(error).slice(0, 200),
        values: {},
      });
    } finally {
      await session.context.close();
    }
  }
  return [summarise(cold), summarise(warm)].filter((result) => result !== undefined);
}

function medianFrames(runs: ReadonlyArray<FrameStats>): FrameStats {
  const mid = (key: keyof FrameStats) =>
    runs.map((run) => run[key]).toSorted((a, b) => a - b)[Math.floor((runs.length - 1) / 2)] ?? 0;
  return {
    frames: mid("frames"),
    p50: mid("p50"),
    p95: mid("p95"),
    p99: mid("p99"),
    longest: mid("longest"),
    dropped: mid("dropped"),
  };
}

// One result per scenario: the median of each value over the runs that succeeded.
function summarise(runs: ReadonlyArray<Result>): Result | undefined {
  const ok = runs.filter((run) => run.status === "ok");
  const [first] = ok.length > 0 ? ok : runs;
  if (first === undefined) return undefined;
  const values: Record<string, number> = {};
  for (const key of Object.keys(first.values)) {
    const all = ok
      .map((run) => run.values[key])
      .filter((value): value is number => value !== undefined && Number.isFinite(value));
    values[key] =
      all.length === 0
        ? Number.NaN
        : round(all.toSorted((a, b) => a - b)[Math.floor((all.length - 1) / 2)] ?? Number.NaN);
  }
  const bytes: Record<string, { count: number; kB: number }> = {};
  for (const key of Object.keys(first.bytes ?? {})) {
    const all = ok.map((run) => run.bytes?.[key]).filter((value) => value !== undefined);
    const mid = all.toSorted((a, b) => a.kB - b.kB)[Math.floor((all.length - 1) / 2)];
    if (mid !== undefined) bytes[key] = mid;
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
    width: box.width,
    height: box.height,
  };
}

type Action = (page: Page, cdp: CDPSession) => Promise<void>;

const pan: Action = async (page) => {
  const box = await mapBox(page);
  for (const [dx, dy] of [
    [-300, 0],
    [0, -200],
    [300, 200],
  ] as const) {
    await page.mouse.move(box.x, box.y);
    await page.mouse.down();
    for (let step = 1; step <= 30; step += 1) {
      await page.mouse.move(box.x + (dx * step) / 30, box.y + (dy * step) / 30);
    }
    await page.mouse.up();
    await sleep(300);
  }
};

const pinch: Action = async (page, cdp) => {
  const box = await mapBox(page);
  for (const scaleFactor of [2, 0.5, 2, 0.5]) {
    await cdp.send("Input.synthesizePinchGesture", {
      x: box.x,
      y: box.y,
      scaleFactor,
      relativeSpeed: 600,
      gestureSourceType: "mouse",
    });
    // Past the map's zoom limits the gesture zooms the page itself, which moves the next one off it.
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
    await sleep(300);
  }
};

const wheel: Action = async (page) => {
  const box = await mapBox(page);
  await page.mouse.move(box.x, box.y);
  for (const direction of [-1, 1, -1, 1]) {
    for (let tick = 0; tick < 8; tick += 1) {
      await page.mouse.wheel(0, direction * 100);
      await sleep(16);
    }
    await sleep(500);
  }
};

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

const flyTo =
  (query: string): Action =>
  async (page) => {
    const box = await focusSearch(page);
    await box.fill(query);
    const places = page.getByRole("group", { name: en.search.groups.places }).getByRole("option");
    const option = (await places.count()) > 0 ? places.first() : page.getByRole("option").first();
    await option.waitFor({ timeout: 15_000 });
    await option.click();
    await sleep(1500);
    await page.keyboard.press("Escape");
  };

async function framesOf(page: Page, cdp: CDPSession, action: Action) {
  const t0 = await pageNow(page);
  await startFrames(page);
  await action(page, cdp);
  await sleep(500);
  const frames = await stopFrames(page);
  const record = await readRecord(page);
  const tasks = record.longtasks.filter((task) => task.t >= t0);
  const loafs = record.loafs.filter((frame) => frame.t >= t0);
  return {
    frames: frameStats(frames),
    values: {
      longTasks: tasks.length,
      longestTask: round(Math.max(0, ...tasks.map((task) => task.d))),
      loafBlockingMs: round(sum(loafs.map((frame) => frame.blocking))),
    },
  };
}

async function showAllFilters(page: Page): Promise<void> {
  const tab = page.getByRole("tab", { name: en.filters.heading });
  if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
  await page.getByRole("button", { name: en.filters.actions, exact: true }).first().click();
  await page.getByRole("menuitem", { name: en.filters.showAll, exact: true }).click();
}

async function mapScenarios(settings: Settings): Promise<ReadonlyArray<Result>> {
  const { bounds, finest } = settings.targets.largest;
  const x = (bounds.minX + bounds.maxX) / 2;
  const y = (bounds.minY + bounds.maxY) / 2;
  const low = (bounds.maxX - bounds.minX) / DESKTOP.width;
  const high = Math.max(finest, 0.05);
  const zooms = { low, mid: Math.sqrt(low * high), high } as const;
  const results: Array<Result> = [];
  for (const mode of ["default", "all"] as const) {
    for (const [zoom, res] of Object.entries(zooms)) {
      const names = ["pan", "pinch", "wheel", "flyto"].map(
        (action) => `map-${action}-${zoom}-${mode}`,
      );
      if (settings.only !== undefined && !names.some((name) => settings.only?.test(name) === true))
        continue;
      const session = await open(settings, DESKTOP);
      try {
        await prepare();
      } catch (error) {
        results.push(
          ...names.map((name) => ({
            name,
            group: "map",
            status: "failed" as const,
            note: `setup: ${String(error).slice(0, 180)}`,
            values: {},
          })),
        );
        await session.context.close();
        continue;
      }
      async function prepare() {
        await session.page.goto(regionUrl(settings, { x, y, res }), {
          waitUntil: "load",
          timeout: 120_000,
        });
        await settle(session, true);
        if (mode === "all") {
          await showAllFilters(session.page);
          await settle(session, false, 20_000);
        }
      }
      try {
        for (const [action, run] of [
          ["pan", pan],
          ["pinch", pinch],
          ["wheel", wheel],
          ["flyto", flyTo(settings.query)],
        ] as const) {
          const name = `map-${action}-${zoom}-${mode}`;
          if (settings.only !== undefined && !settings.only.test(name)) continue;
          const attempts: Array<Result> = [];
          for (let attempt = 0; attempt < settings.runs; attempt += 1) {
            try {
              const { value, profile } = await profiled(settings, session, name, () =>
                framesOf(session.page, session.cdp, run),
              );
              attempts.push({
                name,
                group: "map",
                status: "ok",
                ...value,
                ...(profile === undefined ? {} : { profile }),
              });
            } catch (error) {
              attempts.push({
                name,
                group: "map",
                status: "failed",
                note: String(error).slice(0, 200),
                values: {},
              });
            }
            // The next action starts from the same camera.
            await session.page.goto(regionUrl(settings, { x, y, res }), { waitUntil: "load" });
            await settle(session, true, 30_000);
            if (mode === "all") await settle(session, false, 10_000);
          }
          const summary = summarise(attempts);
          if (summary !== undefined) results.push(summary);
        }
      } finally {
        await session.context.close();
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
  const t0 = await pageNow(page);
  await startFrames(page);
  await action();
  await ready();
  const readyAt = await pageNow(page);
  await sleep(400);
  const frames = await stopFrames(page);
  const record = await readRecord(page);
  const events = record.events.filter((event) => event.t >= t0 - 5 && event.id > 0);
  const tasks = record.longtasks.filter((task) => task.t >= t0 - 5);
  return {
    values: {
      inp: round(Math.max(0, ...events.map((event) => event.d))),
      inputDelay: round(Math.max(0, ...events.map((event) => event.input))),
      readyMs: round(readyAt - t0),
      longTasks: tasks.length,
      longestTask: round(Math.max(0, ...tasks.map((task) => task.d))),
    },
    frames: frameStats(frames),
  };
}

const visibleTabPanel = (page: Page) => page.locator('[role="tabpanel"]:not([hidden])').last();

async function interactionScenarios(settings: Settings): Promise<ReadonlyArray<Result>> {
  const results: Array<Result> = [];
  const { only } = settings;
  if (
    only !== undefined &&
    ![
      "tab-quests",
      "tab-gwent",
      "tab-items",
      "tab-bestiary",
      "tab-guide",
      "tab-filters",
      "pin-card",
      "search-typing",
      "select-quest",
      "monster-view",
      "monster-dialog",
      "item-view",
      "floor-1",
      "floor-2",
      "switch-region",
      "switch-language",
    ].some((name) => only.test(name))
  )
    return results;
  const record = async (
    name: string,
    session: Session,
    body: () => Promise<{ values: Record<string, number>; frames: FrameStats }>,
  ) => {
    if (settings.only !== undefined && !settings.only.test(name)) return;
    try {
      const { value, profile } = await profiled(settings, session, name, body);
      results.push({
        name,
        group: "interaction",
        status: "ok",
        ...value,
        ...(profile === undefined ? {} : { profile }),
      });
    } catch (error) {
      results.push({
        name,
        group: "interaction",
        status: "failed",
        note: String(error).slice(0, 200),
        values: {},
      });
    }
  };
  const { largest } = settings.targets;
  const session = await open(settings, DESKTOP);
  const { page } = session;
  const guard = async (name: string, body: () => Promise<void>) => {
    try {
      await body();
    } catch (error) {
      results.push({
        name,
        group: "interaction",
        status: "failed",
        note: String(error).slice(0, 200),
        values: {},
      });
      await page.keyboard.press("Escape").catch(() => undefined);
    }
  };
  try {
    await page.goto(regionUrl(settings), { waitUntil: "load", timeout: 120_000 });
    await settle(session, true);

    const tabs: ReadonlyArray<readonly [string, string]> = [
      ["quests", en.quests.heading],
      ["gwent", en.gwent.checklist.heading],
      ["items", en.items.browse.heading],
      ["bestiary", en.monster.browse.tab],
      ["guide", en.seo.guide.tab],
      ["filters", en.filters.heading],
    ];
    for (const [id, label] of tabs) {
      const tab = page.getByRole("tab", { name: label, exact: true });
      if ((await tab.count()) === 0) {
        results.push({
          name: `tab-${id}`,
          group: "interaction",
          status: "skipped",
          note: "no such tab",
          values: {},
        });
        continue;
      }
      await record(`tab-${id}`, session, () =>
        interact(
          session,
          () => tab.click(),
          async () => {
            await page.waitForFunction(
              () => document.querySelector('[role="tabpanel"]:not([hidden])') !== null,
            );
            await settle(session, false, 20_000);
          },
        ),
      );
    }

    // A pin card: the pin nearest the centre, put in the middle of the map at a fine zoom.
    await guard("pin-card", async () => {
      const centre = {
        x: (largest.bounds.minX + largest.bounds.maxX) / 2,
        y: (largest.bounds.minY + largest.bounds.maxY) / 2,
      };
      const pin = largest.pins
        .filter((candidate) => Number.isFinite(candidate.x))
        .toSorted(
          (a, b) =>
            Math.hypot(a.x - centre.x, a.y - centre.y) - Math.hypot(b.x - centre.x, b.y - centre.y),
        )[0];
      if (pin !== undefined) {
        await page.goto(
          regionUrl(settings, { x: pin.x, y: pin.y, res: Math.max(largest.finest, 0.25) }),
          { waitUntil: "load" },
        );
        await settle(session, true, 30_000);
        const map = await mapLocator(page).boundingBox();
        if (map !== null) {
          await record("pin-card", session, () =>
            interact(
              session,
              () => page.mouse.click(map.x + map.width / 2, map.y + map.height / 2),
              () =>
                page.getByRole("region", { name: en.feature.card }).waitFor({ timeout: 15_000 }),
            ),
          );
        }
        await page.keyboard.press("Escape");
      }
    });

    // Search: one keystroke at a time, input to the results' next paint.
    await guard("search-typing", async () => {
      await page.goto(regionUrl(settings), { waitUntil: "load" });
      await settle(session, true, 30_000);
      const box = await focusSearch(page);
      await box.fill("");
      const keystrokes: Array<number> = [];
      const latencies: Array<number> = [];
      for (const [index, letter] of settings.query.split("").entries()) {
        if (settings.only !== undefined && !settings.only.test("search-typing")) break;
        const painted = await armPaintAfterChange(page, 5000);
        await page.keyboard.press(letter);
        const { t0, at } = await painted();
        if (at !== undefined) keystrokes.push(round(at - t0));
        await sleep(index === settings.query.length - 1 ? 1500 : 350);
        const events = (await readRecord(page)).events.filter(
          (event) => event.t >= t0 - 5 && event.id > 0,
        );
        latencies.push(round(Math.max(0, ...events.map((event) => event.d))));
      }
      if (keystrokes.length > 0) {
        const values: Record<string, number> = {};
        keystrokes.forEach((ms, index) => (values[`paint${index + 1}`] = ms));
        latencies.forEach((ms, index) => (values[`inp${index + 1}`] = ms));
        values["maxPaint"] = Math.max(...keystrokes);
        values["maxInp"] = Math.max(...latencies);
        results.push({ name: "search-typing", group: "interaction", status: "ok", values });
      }
      await page.keyboard.press("Escape");
    });

    // A quest from the journal.
    await guard("select-quest", async () => {
      await page.getByRole("tab", { name: en.quests.heading, exact: true }).click();
      const quest = visibleTabPanel(page).locator("li button").first();
      if ((await quest.count()) > 0) {
        await record("select-quest", session, () =>
          interact(
            session,
            () => quest.click(),
            () =>
              page.waitForFunction(
                () => new URL(location.href).searchParams.has("quest"),
                undefined,
                { timeout: 15_000 },
              ),
          ),
        );
      } else {
        results.push({
          name: "select-quest",
          group: "interaction",
          status: "skipped",
          note: "no quest row",
          values: {},
        });
      }
    });

    // A monster's full entry from the Bestiary tab.
    await guard("monster-view", async () => {
      await page.getByRole("tab", { name: en.monster.browse.tab, exact: true }).click();
      const monster = page.getByRole("button", { name: named(en.monster.browse.choose) }).first();
      if (
        (await monster.count().catch(() => 0)) > 0 ||
        (await monster.waitFor({ timeout: 15_000 }).then(
          () => 1,
          () => 0,
        )) > 0
      ) {
        await record("monster-view", session, () =>
          interact(
            session,
            () => monster.click(),
            () =>
              page
                .getByRole("button", { name: en.monster.full.open })
                .first()
                .waitFor({ timeout: 15_000 }),
          ),
        );
        const full = page.getByRole("button", { name: en.monster.full.open }).first();
        if ((await full.count()) > 0) {
          await record("monster-dialog", session, () =>
            interact(
              session,
              () => full.click(),
              () => page.getByRole("dialog").first().waitFor({ timeout: 15_000 }),
            ),
          );
          await page.keyboard.press("Escape");
        }
      }
    });

    // An item's view from the Items tab.
    await guard("item-view", async () => {
      // The full bestiary entry before it is a modal dialog, which hides the tabs.
      await page.keyboard.press("Escape");
      await page
        .getByRole("dialog")
        .waitFor({ state: "hidden", timeout: 5_000 })
        .catch(() => undefined);
      await page.getByRole("tab", { name: en.items.browse.heading, exact: true }).click();
      const item = page
        .getByRole("button", { name: named(en.items.browse.choose) })
        .or(page.getByRole("button", { name: named(en.items.browse.chooseCatalog) }))
        .first();
      if (
        (await item.waitFor({ timeout: 20_000 }).then(
          () => 1,
          () => 0,
        )) > 0
      ) {
        await record("item-view", session, () =>
          interact(
            session,
            () => item.click(),
            () =>
              page
                .getByRole("heading", { name: named(en.items.heading) })
                .first()
                .waitFor({ timeout: 15_000 }),
          ),
        );
      }
    });

    // Floors of the interior with the most levels: the map shows its level picker when near.
    await guard("floor-1", async () => {
      if (largest.floors !== undefined) {
        const { x, y } = largest.floors;
        await page.goto(regionUrl(settings, { x, y, res: Math.max(largest.finest, 0.25) }), {
          waitUntil: "load",
        });
        await settle(session, true, 30_000);
        const levels = page.getByRole("group", { name: en.interior.levels }).getByRole("button");
        const count = await levels
          .first()
          .waitFor({ timeout: 15_000 })
          .then(
            () => levels.count(),
            () => 0,
          );
        if (count === 0) {
          results.push({
            name: "floor-1",
            group: "interaction",
            status: "skipped",
            note: "no level picker",
            values: {},
          });
        }
        for (let index = count - 1; index >= Math.max(0, count - 4); index -= 1) {
          await record(`floor-${count - index}`, session, () =>
            interact(
              session,
              () => levels.nth(index).click(),
              () =>
                page
                  .waitForFunction(
                    () => new URL(location.href).searchParams.has("floor"),
                    undefined,
                    { timeout: 5000 },
                  )
                  .catch(() => undefined),
            ),
          );
        }
      } else {
        results.push({
          name: "floor-1",
          group: "interaction",
          status: "skipped",
          note: "no interior with several levels",
          values: {},
        });
      }
    });

    // Another region from the region switcher.
    await guard("switch-region", async () => {
      const second = settings.targets.regions[1];
      if (second !== undefined) {
        await page.goto(regionUrl(settings), { waitUntil: "load" });
        await settle(session, true, 30_000);
        const t0 = await pageNow(page);
        await record("switch-region", session, () =>
          interact(
            session,
            async () => {
              await page
                .getByRole("button", { name: named(en.region.switch) })
                .first()
                .click();
              const item = page
                .locator(
                  `[role="menuitem"][href$="/${second}"], [role="menuitem"] a[href$="/${second}"]`,
                )
                .first();
              if ((await item.count()) > 0) await item.click();
              else await page.getByRole("menuitem").nth(1).click();
            },
            async () => {
              await page.waitForFunction(
                (after) =>
                  performance
                    .getEntriesByName("atlas:pins-drawn")
                    .some((mark) => mark.startTime > after),
                t0,
                { timeout: 60_000 },
              );
            },
          ),
        );
      }
    });

    // English to the second language and back.
    await guard("switch-language", async () => {
      await page.goto(regionUrl(settings), { waitUntil: "load" });
      await settle(session, true, 30_000);
      const language = page.getByRole("button", { name: named(en.language.choose) }).first();
      if ((await language.count()) > 0) {
        await record("switch-language", session, () =>
          interact(
            session,
            async () => {
              await language.click();
              await page.locator('[role="menuitemradio"]:not([lang="en"])').first().click();
            },
            () =>
              page.waitForFunction(() => document.documentElement.lang !== "en", undefined, {
                timeout: 30_000,
              }),
          ),
        );
      } else {
        results.push({
          name: "switch-language",
          group: "interaction",
          status: "skipped",
          note: "no language menu",
          values: {},
        });
      }
    });
  } finally {
    await session.context.close();
  }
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
  for (; steps < 600; steps += 1) {
    await page.mouse.wheel(0, 240);
    await sleep(16);
    const done = await element.evaluate(
      (node) =>
        node instanceof HTMLElement && node.scrollTop + node.clientHeight >= node.scrollHeight - 2,
    );
    if (done) break;
  }
  return steps;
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
    if (settings.only !== undefined && !settings.only.test(name)) continue;
    const attempts: Array<Result> = [];
    for (let attempt = 0; attempt < settings.runs; attempt += 1) {
      attempts.push(await scrollOnce(settings, name, label));
    }
    const summary = summarise(attempts);
    if (summary !== undefined) results.push(summary);
  }
  return results;
}

async function scrollOnce(settings: Settings, name: string, label: string): Promise<Result> {
  const session = await open(settings, DESKTOP);
  try {
    await session.page.goto(regionUrl(settings), { waitUntil: "load", timeout: 120_000 });
    await settle(session, true);
    await session.page.getByRole("tab", { name: label, exact: true }).click();
    await settle(session, false, 20_000);
    await sleep(1000);
    let steps = 0;
    const { value, profile } = await profiled(settings, session, name, () =>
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
    return {
      name,
      group: "list",
      status: "failed",
      note: String(error).slice(0, 200),
      values: {},
    };
  } finally {
    await session.context.close();
  }
}

// --- Saves ---------------------------------------------------------------------------------

async function saveScenarios(settings: Settings): Promise<ReadonlyArray<Result>> {
  const results: Array<Result> = [];
  for (const [index, file] of settings.saves.entries()) {
    const name = `save-load-${index + 1}`;
    if (settings.only !== undefined && !settings.only.test(name)) continue;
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
      await settle(session, false, 60_000);
      const { value, profile } = await profiled(settings, session, name, async () => {
        const measured = await interact(
          session,
          () => dialog.locator('input[type="file"][accept=".sav"]').setInputFiles(file),
          () => dialog.getByText(/^Synced now/u).waitFor({ timeout: 120_000 }),
        );
        const record = await readRecord(page);
        const measure = (mark: string) =>
          record.marks.filter((entry) => entry.name === mark).at(-1)?.d;
        return {
          ...measured,
          values: {
            ...measured.values,
            decodeMs: round(measure("atlas:save-decode") ?? Number.NaN),
            joinIndexMs: round(measure("atlas:save-join-index") ?? Number.NaN),
            joinWaitMs: round(measure("atlas:save-join-wait") ?? Number.NaN),
            joinMs: round(measure("atlas:save-join") ?? Number.NaN),
          },
        };
      });
      results.push({
        name,
        group: "save",
        status: "ok",
        ...value,
        ...(profile === undefined ? {} : { profile }),
      });
    } catch (error) {
      results.push({
        name,
        group: "save",
        status: "failed",
        note: String(error).slice(0, 200),
        values: {},
      });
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
  let detached = Number.NaN;
  try {
    const result: unknown = await session.cdp.send("DOM.getDetachedDomNodes" as "DOM.enable");
    const nodes =
      typeof result === "object" && result !== null
        ? Reflect.get(result, "detachedNodes")
        : undefined;
    if (Array.isArray(nodes)) detached = nodes.length;
  } catch {}
  return {
    heapMB: round((counters["JSHeapUsedSize"] ?? 0) / 2 ** 20),
    domNodes: dom.nodes,
    liveNodes: live,
    unattachedNodes: Math.max(0, dom.nodes - live),
    detachedRoots: detached,
    listeners: dom.jsEventListeners,
  };
}

async function memoryScenario(settings: Settings): Promise<ReadonlyArray<Result>> {
  if (settings.only !== undefined && !settings.only.test("memory")) return [];
  const session = await open(settings, DESKTOP, false);
  const { page } = session;
  try {
    await page.goto(regionUrl(settings), { waitUntil: "load", timeout: 120_000 });
    await settle(session, true);
    const loaded = await heap(session);
    const end = Date.now() + settings.useSeconds * 1000;
    const labels = [
      en.quests.heading,
      en.items.browse.heading,
      en.monster.browse.tab,
      en.gwent.checklist.heading,
      en.filters.heading,
    ];
    let round_ = 0;
    while (Date.now() < end) {
      round_ += 1;
      await pan(page, session.cdp).catch(() => undefined);
      await wheel(page, session.cdp).catch(() => undefined);
      const label = labels[round_ % labels.length];
      if (label !== undefined)
        await page
          .getByRole("tab", { name: label, exact: true })
          .click()
          .catch(() => undefined);
      await sleep(500);
      await flyTo(settings.query)(page, session.cdp).catch(() => undefined);
    }
    const used = await heap(session);
    const values: Record<string, number> = { rounds: round_ };
    for (const [key, value] of Object.entries(loaded)) values[`${key}AfterLoad`] = value;
    for (const [key, value] of Object.entries(used)) values[`${key}AfterUse`] = value;
    return [{ name: "memory", group: "memory", status: "ok", values }];
  } catch (error) {
    return [
      {
        name: "memory",
        group: "memory",
        status: "failed",
        note: String(error).slice(0, 200),
        values: {},
      },
    ];
  } finally {
    await session.context.close();
  }
}

// --- All -----------------------------------------------------------------------------------

export async function runAll(settings: Settings): Promise<ReadonlyArray<Result>> {
  const results: Array<Result> = [];
  const take = (name: string) => settings.only === undefined || settings.only.test(name);
  const pages: ReadonlyArray<readonly [string, string | undefined]> = [
    ["home", "/"],
    ["region", `/${settings.targets.largest.id}`],
    ["bestiary", settings.targets.bestiaryPath],
    ["item", settings.targets.itemPath],
  ];
  for (const [page, path] of pages) {
    for (const viewport of [DESKTOP, PHONE]) {
      const size = viewport.width < 600 ? "390" : "1440";
      if (!take(`start-${page}-${size}-cold`) && !take(`start-${page}-${size}-warm`)) continue;
      if (path === undefined) {
        results.push({
          name: `start-${page}-${size}-cold`,
          group: "start",
          status: "skipped",
          note: "no such page in this build",
          values: {},
        });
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
