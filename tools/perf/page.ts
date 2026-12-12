import type { Page } from "playwright";

// What the in-page collector keeps, in page milliseconds (performance.now()).
export interface PageRecord {
  readonly inputAt: number | undefined;
  readonly lcp: ReadonlyArray<{ readonly t: number; readonly size: number }>;
  readonly shifts: ReadonlyArray<{
    readonly t: number;
    readonly value: number;
    readonly input: boolean;
  }>;
  readonly longtasks: ReadonlyArray<{ readonly t: number; readonly d: number }>;
  readonly events: ReadonlyArray<{
    readonly name: string;
    readonly t: number;
    readonly d: number;
    readonly id: number;
    readonly input: number;
  }>;
  readonly loafs: ReadonlyArray<{
    readonly t: number;
    readonly d: number;
    readonly blocking: number;
  }>;
  readonly marks: ReadonlyArray<{ readonly name: string; readonly t: number; readonly d: number }>;
  readonly fcp: number | undefined;
  readonly ttfb: number | undefined;
}

interface Collector {
  inputAt: number | undefined;
  readonly lcp: Array<PageRecord["lcp"][number]>;
  readonly shifts: Array<PageRecord["shifts"][number]>;
  readonly longtasks: Array<PageRecord["longtasks"][number]>;
  readonly events: Array<PageRecord["events"][number]>;
  readonly loafs: Array<PageRecord["loafs"][number]>;
  frames: Array<number> | undefined;
}

const KEY = "__atlasPerf";

// Runs in the page before any of its scripts: buffered observers for every entry type the report
// reads, and a requestAnimationFrame loop that runs only between `startFrames` and `stopFrames`.
export function installCollector(): void {
  const state: Collector = {
    inputAt: undefined,
    lcp: [],
    shifts: [],
    longtasks: [],
    events: [],
    loafs: [],
    frames: undefined,
  };
  Object.defineProperty(window, "__atlasPerf", { value: state });
  for (const type of ["pointerdown", "keydown", "change"]) {
    window.addEventListener(
      type,
      (event) => {
        state.inputAt = event.timeStamp;
      },
      true,
    );
  }
  const observe = (type: string, take: (entry: PerformanceEntry) => void, options = {}) => {
    try {
      new PerformanceObserver((list) => list.getEntries().forEach(take)).observe({
        type,
        buffered: true,
        ...options,
      });
    } catch {}
  };
  observe("largest-contentful-paint", (entry) =>
    state.lcp.push({ t: entry.startTime, size: "size" in entry ? Number(entry.size) : 0 }),
  );
  observe("layout-shift", (entry) =>
    state.shifts.push({
      t: entry.startTime,
      value: "value" in entry ? Number(entry.value) : 0,
      input: "hadRecentInput" in entry && entry.hadRecentInput === true,
    }),
  );
  observe("longtask", (entry) => state.longtasks.push({ t: entry.startTime, d: entry.duration }));
  const event = (entry: PerformanceEntry) =>
    state.events.push({
      name: entry.name,
      t: entry.startTime,
      d: entry.duration,
      id: "interactionId" in entry ? Number(entry.interactionId) : 0,
      input: "processingStart" in entry ? Number(entry.processingStart) - entry.startTime : 0,
    });
  observe("event", event, { durationThreshold: 16 });
  observe("first-input", event);
  observe("long-animation-frame", (entry) => {
    state.loafs.push({
      t: entry.startTime,
      d: entry.duration,
      blocking: "blockingDuration" in entry ? Number(entry.blockingDuration) : 0,
    });
  });
}

export async function readRecord(page: Page): Promise<PageRecord> {
  return page.evaluate(() => {
    const state: unknown = Reflect.get(window, "__atlasPerf");
    if (typeof state !== "object" || state === null)
      throw new Error("the collector is not installed");
    const { lcp, shifts, longtasks, events, loafs, inputAt } = state as Collector;
    const marks = [
      ...performance.getEntriesByType("mark"),
      ...performance.getEntriesByType("measure"),
    ]
      .filter((entry) => entry.name.startsWith("atlas:"))
      .map((entry) => ({ name: entry.name, t: entry.startTime, d: entry.duration }));
    const fcp = performance.getEntriesByName("first-contentful-paint")[0]?.startTime;
    const navigation = performance.getEntriesByType("navigation")[0];
    const ttfb =
      navigation instanceof PerformanceNavigationTiming ? navigation.responseStart : undefined;
    return { lcp, shifts, longtasks, events, loafs, marks, fcp, ttfb, inputAt };
  });
}

export const pageNow = (page: Page): Promise<number> => page.evaluate(() => performance.now());

export async function startFrames(page: Page): Promise<void> {
  await page.evaluate(async (key) => {
    const state: unknown = Reflect.get(window, key);
    if (typeof state !== "object" || state === null) return;
    const frames: Array<number> = [];
    Reflect.set(state, "frames", frames);
    const tick = (time: number) => {
      if (Reflect.get(state, "frames") !== frames) return;
      frames.push(time);
      requestAnimationFrame(tick);
    };
    await new Promise<void>((resolve) =>
      requestAnimationFrame((time) => {
        tick(time);
        resolve();
      }),
    );
  }, KEY);
}

// The gaps between consecutive frames since `startFrames`.
export async function stopFrames(page: Page): Promise<ReadonlyArray<number>> {
  return page.evaluate((key) => {
    const state: unknown = Reflect.get(window, key);
    if (typeof state !== "object" || state === null) return [];
    const frames: unknown = Reflect.get(state, "frames");
    Reflect.set(state, "frames", undefined);
    if (!Array.isArray(frames)) return [];
    const times = frames.filter((time): time is number => typeof time === "number");
    return times.slice(1).map((time, index) => time - (times[index] ?? time));
  }, KEY);
}

// Cross the paint boundary even when consecutive queries render the same suggestions.
export const afterPaint = (page: Page): Promise<number> =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now()))),
      ),
  );
