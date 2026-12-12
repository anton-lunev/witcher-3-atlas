import type { Page } from "playwright";

// What the in-page collector keeps, in page milliseconds (performance.now()).
export interface PageRecord {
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
    readonly scripts: ReadonlyArray<{
      readonly url: string;
      readonly fn: string;
      readonly d: number;
    }>;
  }>;
  readonly marks: ReadonlyArray<{ readonly name: string; readonly t: number; readonly d: number }>;
  readonly fcp: number | undefined;
  readonly nav: { readonly ttfb: number; readonly dcl: number; readonly load: number } | undefined;
}

interface Collector {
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
    lcp: [],
    shifts: [],
    longtasks: [],
    events: [],
    loafs: [],
    frames: undefined,
  };
  Object.defineProperty(window, "__atlasPerf", { value: state });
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
    const scripts =
      "scripts" in entry && Array.isArray(entry.scripts)
        ? entry.scripts.map((script: Record<string, unknown>) => ({
            url: typeof script["sourceURL"] === "string" ? script["sourceURL"] : "",
            fn:
              typeof script["sourceFunctionName"] === "string" ? script["sourceFunctionName"] : "",
            d: typeof script["duration"] === "number" ? script["duration"] : 0,
          }))
        : [];
    state.loafs.push({
      t: entry.startTime,
      d: entry.duration,
      blocking: "blockingDuration" in entry ? Number(entry.blockingDuration) : 0,
      scripts,
    });
  });
}

export async function readRecord(page: Page): Promise<PageRecord> {
  return page.evaluate(() => {
    const state: unknown = Reflect.get(window, "__atlasPerf");
    if (typeof state !== "object" || state === null)
      throw new Error("the collector is not installed");
    const { lcp, shifts, longtasks, events, loafs } = state as Collector;
    const marks = [
      ...performance.getEntriesByType("mark"),
      ...performance.getEntriesByType("measure"),
    ]
      .filter((entry) => entry.name.startsWith("atlas:"))
      .map((entry) => ({ name: entry.name, t: entry.startTime, d: entry.duration }));
    const fcp = performance.getEntriesByName("first-contentful-paint")[0]?.startTime;
    const navigation = performance.getEntriesByType("navigation")[0];
    const nav =
      navigation instanceof PerformanceNavigationTiming
        ? {
            ttfb: navigation.responseStart,
            dcl: navigation.domContentLoadedEventEnd,
            load: navigation.loadEventEnd,
          }
        : undefined;
    return { lcp, shifts, longtasks, events, loafs, marks, fcp, nav };
  });
}

export const pageNow = (page: Page): Promise<number> => page.evaluate(() => performance.now());

export async function startFrames(page: Page): Promise<void> {
  await page.evaluate((key) => {
    const state: unknown = Reflect.get(window, key);
    if (typeof state !== "object" || state === null) return;
    const frames: Array<number> = [];
    Reflect.set(state, "frames", frames);
    const tick = (time: number) => {
      if (Reflect.get(state, "frames") !== frames) return;
      frames.push(time);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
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

// Resolves with the page time of the first frame after the page changes outside the map, or
// undefined after `timeout` ms. Call before the action; `fire` returns the action's start time and
// opens the watch, so changes made before the action do not count.
export async function armPaintAfterChange(page: Page, timeout: number) {
  const handle = await page.evaluateHandle((timeout) => {
    let open = false;
    const done = new Promise<number | undefined>((resolve) => {
      const timer = setTimeout(() => {
        observer.disconnect();
        resolve(undefined);
      }, timeout);
      const observer = new MutationObserver((records) => {
        const outside = records.some((record) => {
          const node =
            record.target instanceof Element ? record.target : record.target.parentElement;
          return node !== null && node.closest('[role="application"]') === null;
        });
        if (!open || !outside) return;
        observer.disconnect();
        clearTimeout(timer);
        requestAnimationFrame(() => setTimeout(() => resolve(performance.now()), 0));
      });
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    return {
      done,
      fire: () => {
        open = true;
        return performance.now();
      },
    };
  }, timeout);
  const t0 = await handle.evaluate((watch) => watch.fire());
  return async (): Promise<{ readonly t0: number; readonly at: number | undefined }> => {
    const at = await handle.evaluate((watch) => watch.done);
    await handle.dispose();
    return { t0, at };
  };
}
