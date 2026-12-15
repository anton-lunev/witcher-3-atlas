import type { CDPSession } from "playwright";

// Chrome DevTools' "Fast 4G" preset: 9 Mbit/s down, 1.5 Mbit/s up at 90 % efficiency, 165 ms RTT.
export const FAST_4G = {
  offline: false,
  latency: 165,
  downloadThroughput: (9_000_000 / 8) * 0.9,
  uploadThroughput: (1_500_000 / 8) * 0.9,
} as const;

export const CPU_SLOWDOWN = 4;

export async function throttle(session: CDPSession, cpu: boolean, network = cpu): Promise<void> {
  await session.send("Network.enable");
  if (cpu) await session.send("Emulation.setCPUThrottlingRate", { rate: CPU_SLOWDOWN });
  if (network) await session.send("Network.emulateNetworkConditions", FAST_4G);
  await session.send("Performance.enable", { timeDomain: "timeTicks" });
}

export interface RequestRecord {
  readonly id: string;
  readonly url: string;
  readonly type: string;
  // CDP monotonic seconds.
  readonly start: number;
  end: number | undefined;
  bytes: number;
  cached: boolean;
  failed: boolean;
  readonly initiator: string | undefined;
}

// Every request of a page, from CDP's Network domain: start, end, bytes on the wire, initiator.
// Chromium emits requestWillBeSent for dedicated worker scripts on the page session,
// while responseReceived and loadingFinished fire only on the worker target.
const WORKER_SCRIPT = /\.worker(?:-[^/?]+)?\.(?:js|ts)(?:$|\?)/;

export class NetworkLog {
  readonly requests = new Map<string, RequestRecord>();

  constructor(session: CDPSession) {
    session.on("Network.requestWillBeSent", (event) => {
      if (this.requests.has(event.requestId)) return;
      const { initiator } = event;
      const frame = initiator.stack?.callFrames[0]?.url;
      this.requests.set(event.requestId, {
        id: event.requestId,
        url: event.request.url,
        type: event.type ?? "Other",
        start: event.timestamp,
        end: undefined,
        bytes: 0,
        cached: false,
        failed: false,
        initiator: initiator.url ?? frame,
      });
    });
    session.on("Network.responseReceived", (event) => {
      const record = this.requests.get(event.requestId);
      if (record === undefined) return;
      record.cached ||=
        event.response.fromDiskCache === true || event.response.fromServiceWorker === true;
    });
    session.on("Network.requestServedFromCache", (event) => {
      const record = this.requests.get(event.requestId);
      if (record !== undefined) record.cached = true;
    });
    session.on("Network.loadingFinished", (event) => {
      const record = this.requests.get(event.requestId);
      if (record === undefined) return;
      record.end = event.timestamp;
      record.bytes = record.cached ? 0 : event.encodedDataLength;
    });
    session.on("Network.loadingFailed", (event) => {
      const record = this.requests.get(event.requestId);
      if (record === undefined) return;
      record.end = event.timestamp;
      record.failed = true;
    });
  }

  clear(): void {
    this.requests.clear();
  }

  inflight(): number {
    let count = 0;
    for (const record of this.requests.values()) {
      if (
        record.end === undefined &&
        !record.url.startsWith("data:") &&
        !WORKER_SCRIPT.test(record.url)
      )
        count += 1;
    }
    return count;
  }

  lastActivity(): number {
    let last = 0;
    for (const record of this.requests.values()) last = Math.max(last, record.end ?? record.start);
    return last;
  }

  list(): ReadonlyArray<RequestRecord> {
    return [...this.requests.values()].filter((record) => !record.url.startsWith("data:"));
  }
}

export async function metrics(session: CDPSession): Promise<Record<string, number>> {
  const { metrics: list } = await session.send("Performance.getMetrics");
  return Object.fromEntries(list.map((metric) => [metric.name, metric.value]));
}

export async function collectGarbage(session: CDPSession): Promise<void> {
  await session.send("HeapProfiler.enable");
  await session.send("HeapProfiler.collectGarbage");
  await session.send("HeapProfiler.collectGarbage");
}

export interface CpuProfile {
  readonly nodes: ReadonlyArray<{
    readonly id: number;
    readonly callFrame: {
      readonly functionName: string;
      readonly url: string;
      readonly lineNumber: number;
      readonly columnNumber: number;
    };
  }>;
  readonly samples?: ReadonlyArray<number>;
  readonly timeDeltas?: ReadonlyArray<number>;
}

export async function startProfile(session: CDPSession): Promise<void> {
  await session.send("Profiler.enable");
  await session.send("Profiler.setSamplingInterval", { interval: 250 });
  await session.send("Profiler.start");
}

export async function stopProfile(session: CDPSession): Promise<CpuProfile> {
  const { profile } = await session.send("Profiler.stop");
  return profile;
}

const TRACE_CATEGORIES = [
  "devtools.timeline",
  "disabled-by-default-devtools.timeline",
  "disabled-by-default-devtools.timeline.frame",
  "v8",
  "v8.execute",
  "disabled-by-default-v8.gc",
  "blink.user_timing",
  "loading",
  "latencyInfo",
];

export async function startTrace(session: CDPSession): Promise<void> {
  await session.send("Tracing.start", {
    transferMode: "ReturnAsStream",
    traceConfig: { includedCategories: TRACE_CATEGORIES, recordMode: "recordAsMuchAsPossible" },
  });
}

export interface TraceEvent {
  readonly name: string;
  readonly ph: string;
  readonly ts: number;
  readonly dur?: number;
  readonly pid: number;
  readonly tid: number;
  readonly args?: { readonly name?: string };
}

export async function stopTrace(session: CDPSession): Promise<ReadonlyArray<TraceEvent>> {
  const done = new Promise<string>((resolve) =>
    session.once("Tracing.tracingComplete", (event) => resolve(event.stream ?? "")),
  );
  await session.send("Tracing.end");
  const stream = await done;
  let text = "";
  for (;;) {
    const chunk = await session.send("IO.read", { handle: stream, size: 1 << 22 });
    text +=
      chunk.base64Encoded === true ? Buffer.from(chunk.data, "base64").toString() : chunk.data;
    if (chunk.eof) break;
  }
  await session.send("IO.close", { handle: stream });
  const parsed: unknown = JSON.parse(text);
  const events = Array.isArray(parsed)
    ? parsed
    : typeof parsed === "object" && parsed !== null && "traceEvents" in parsed
      ? parsed.traceEvents
      : [];
  return Array.isArray(events) ? events.filter(isTraceEvent) : [];
}

const isTraceEvent = (value: unknown): value is TraceEvent =>
  typeof value === "object" &&
  value !== null &&
  "name" in value &&
  typeof value.name === "string" &&
  "ph" in value &&
  "ts" in value &&
  "pid" in value &&
  "tid" in value;
