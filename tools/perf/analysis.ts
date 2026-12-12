import { existsSync, readFileSync } from "node:fs";
import { SourceMap } from "node:module";
import { join } from "node:path";
import type { CpuProfile, RequestRecord, TraceEvent } from "./cdp.ts";
import { round } from "./stats.ts";

// A served path with no content hash and no name from the game: regions become R1..Rn and the
// files of a media folder one `*.ext` entry, so a report can leave the machine.
export function safePath(url: string, regions: ReadonlyMap<string, string>): string {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return url.slice(0, 40);
  }
  path = path
    .replace(/[.-][0-9a-f]{16}(?=[./]|$)/g, "")
    .replace(/-[A-Za-z0-9_-]{8}\.(js|css)$/, ".$1")
    .replace(
      /^\/data\/regions\/([^/]+)/,
      (_, region: string) => `/data/regions/${regions.get(region) ?? "R?"}`,
    )
    .replace(/^(\/data\/regions\/R[^/]*\/tiles\/[a-z]+)\/(\d+)\/.*$/, "$1/z$2/*")
    .replace(
      /^(\/data\/(?:items|bestiary|gwent|pins|ui|regions\/R[^/]*\/(?:floors|plans)))\/[^/]+\.([a-z0-9]+)$/i,
      "$1/*.$2",
    )
    .replace(
      /^\/data\/strings\/([a-z]+-)?([a-z]{2}(?:-[A-Za-z]+)?)\.json$/,
      "/data/strings/$1$2.json",
    )
    .replace(/^\/(bestiary|items)\/.+$/, "/$1/<entry>")
    .replace(/^\/pages\/.+$/, "/pages/<shard>");
  const region = /^\/([a-z-]+)$/.exec(path)?.[1];
  if (region !== undefined && regions.has(region)) path = `/${regions.get(region)}`;
  return path;
}

interface Located {
  readonly file: string;
  readonly fn: string;
}

// Maps minified frames of the built assets back to `src/…` files and their functions.
export class SourceMaps {
  readonly #maps = new Map<string, SourceMap | undefined>();
  readonly #sources = new Map<string, ReadonlyArray<string>>();
  readonly #dist: string;

  constructor(dist: string) {
    this.#dist = dist;
  }

  #map(url: string): SourceMap | undefined {
    const path = (() => {
      try {
        return new URL(url).pathname;
      } catch {
        return undefined;
      }
    })();
    if (path === undefined || !path.endsWith(".js")) return undefined;
    if (!this.#maps.has(path)) {
      const file = join(this.#dist, `${path}.map`);
      // The map's own JSON; SourceMap validates the fields it reads.
      this.#maps.set(
        path,
        existsSync(file) ? new SourceMap(JSON.parse(readFileSync(file, "utf8"))) : undefined,
      );
    }
    return this.#maps.get(path);
  }

  locate(frame: CpuProfile["nodes"][number]["callFrame"]): Located {
    const { url, functionName, lineNumber, columnNumber } = frame;
    if (url === "")
      return {
        file: functionName === "" ? "(native)" : `(${functionName.replace(/[()]/g, "")})`,
        fn: "",
      };
    const map = this.#map(url);
    if (map === undefined) return { file: shortFile(url), fn: functionName || "(anonymous)" };
    const entry = map.findEntry(lineNumber, columnNumber);
    // A mapping without a source (generated code) has no originalSource value.
    if (!("originalSource" in entry) || typeof entry.originalSource !== "string")
      return { file: shortFile(url), fn: functionName || "(anonymous)" };
    const file = shortFile(entry.originalSource);
    const name = this.#nameAt(map, entry.originalSource, entry.originalLine, entry.originalColumn);
    const mapped = "name" in entry && typeof entry.name === "string" ? entry.name : undefined;
    return {
      file: `${file}:${entry.originalLine + 1}`,
      fn: name ?? mapped ?? (functionName || "(anonymous)"),
    };
  }

  #nameAt(map: SourceMap, source: string, line: number, column: number): string | undefined {
    if (!this.#sources.has(source)) {
      const payload = map.payload;
      const index = payload.sources.indexOf(source);
      const content = index === -1 ? undefined : payload.sourcesContent?.[index];
      this.#sources.set(
        source,
        content === undefined || content === null ? [] : content.split("\n"),
      );
    }
    const text = this.#sources.get(source)?.[line];
    if (text === undefined) return undefined;
    const rest = text.slice(column);
    const named =
      /^(?:async\s+)?(?:function\s*\*?\s*|get\s+|set\s+|static\s+)?([A-Za-z_$#][\w$]*)\s*[(<=]/.exec(
        rest,
      );
    if (named?.[1] !== undefined && named[1] !== "function") return named[1];
    const before = text.slice(0, column);
    const assigned = /([A-Za-z_$#][\w$]*)\s*[:=]\s*(?:async\s*)?(?:function\s*)?$/.exec(before);
    if (assigned?.[1] !== undefined) return assigned[1];
    const call = /\.?([A-Za-z_$][\w$]*)\s*\(\s*(?:[^()]*,\s*)?$/.exec(before);
    return call?.[1] === undefined ? undefined : `${call[1]}(callback)`;
  }
}

export function shortFile(source: string): string {
  const path = source.replaceAll("\\", "/");
  const modules = path.lastIndexOf("node_modules/");
  if (modules !== -1) return path.slice(modules + "node_modules/".length);
  const src = path.indexOf("src/");
  if (src !== -1) return path.slice(src);
  try {
    return new URL(path).pathname.replace(/-[A-Za-z0-9_-]{8}\.js$/, ".js");
  } catch {
    return path.replace(/^(\.\.\/)+/, "");
  }
}

export interface Hotspot {
  readonly file: string;
  readonly fn: string;
  readonly selfMs: number;
}

// Self time by source file and function, from a sampled CPU profile.
export function hotspots(profile: CpuProfile, maps: SourceMaps, top = 15): ReadonlyArray<Hotspot> {
  const byId = new Map(profile.nodes.map((node) => [node.id, node]));
  const self = new Map<string, Hotspot & { selfMs: number }>();
  const samples = profile.samples ?? [];
  const deltas = profile.timeDeltas ?? [];
  samples.forEach((id, index) => {
    const node = byId.get(id);
    if (node === undefined) return;
    const { file, fn } = maps.locate(node.callFrame);
    if (file === "(idle)" || file === "(program)") return;
    const key = `${file}\t${fn}`;
    const entry = self.get(key) ?? { file, fn, selfMs: 0 };
    entry.selfMs += (deltas[index + 1] ?? 0) / 1000;
    self.set(key, entry);
  });
  return [...self.values()]
    .toSorted((a, b) => b.selfMs - a.selfMs)
    .slice(0, top)
    .map((entry) => ({ ...entry, selfMs: round(entry.selfMs) }));
}

// Self time per source file (summed over functions): which modules a scenario spends time in.
export function fileTotals(
  profile: CpuProfile,
  maps: SourceMaps,
  top = 12,
): ReadonlyArray<{ readonly file: string; readonly selfMs: number }> {
  const all = hotspots(profile, maps, Number.POSITIVE_INFINITY);
  const totals = new Map<string, number>();
  for (const { file, selfMs } of all) {
    const name = file.replace(/:\d+$/, "");
    totals.set(name, (totals.get(name) ?? 0) + selfMs);
  }
  return [...totals]
    .toSorted(([, a], [, b]) => b - a)
    .slice(0, top)
    .map(([file, selfMs]) => ({ file, selfMs: round(selfMs) }));
}

const GROUPS: ReadonlyArray<readonly [string, RegExp]> = [
  ["gc", /GC|Scavenge|MarkCompact|MinorMS|Sweep|Finalize/i],
  [
    "scripting",
    /^(EvaluateScript|FunctionCall|TimerFire|EventDispatch|FireAnimationFrame|FireIdleCallback|RunMicrotasks|v8\.(compile|parse|run|execute|callFunction|evaluateModule|produceCache|deserialize)|V8\.(Execute|Compile|Parse)|ProfileCall|XHRReadyStateChange|XHRLoad|ParseAndCompile|CompileScript|CompileModule|EvaluateModule|HandlePostMessage|v8\.wasm|PerformanceObserver|MessagePort)/,
  ],
  [
    "rendering",
    /^(Layout|UpdateLayoutTree|RecalculateStyles|ParseAuthorStyleSheet|PrePaint|Layerize|HitTest|UpdateLayer|ScrollLayer|UpdateLayerTree|IntersectionObserverController|ComputeIntersections|InvalidateLayout|ScheduleStyleRecalculation|LayoutShift|StyleInvalidator)/,
  ],
  [
    "painting",
    /^(Paint|PaintImage|Decode ?Image|ImageDecodeTask|CompositeLayers|Rasterize|RasterTask|Commit|GPUTask|PaintSetup|Draw|DisplayItem|UpdateLayer)/,
  ],
  [
    "loading",
    /^(ParseHTML|ResourceSendRequest|ResourceReceiveResponse|ResourceReceivedData|ResourceFinish|ParseLoaderTask)/,
  ],
];

// Main-thread self time by group (scripting, rendering, painting, GC, loading, other), in ms.
export function mainThreadBreakdown(events: ReadonlyArray<TraceEvent>): Record<string, number> {
  const threads = new Map<string, number>();
  const main = new Set<string>();
  for (const event of events) {
    if (event.ph === "M" && event.name === "thread_name" && event.args?.name === "CrRendererMain") {
      main.add(`${event.pid}:${event.tid}`);
    }
  }
  for (const event of events) {
    const key = `${event.pid}:${event.tid}`;
    if (main.has(key) && event.ph === "X") threads.set(key, (threads.get(key) ?? 0) + 1);
  }
  const busiest = [...threads].toSorted(([, a], [, b]) => b - a)[0]?.[0];
  const spans = events
    .filter(
      (event) =>
        `${event.pid}:${event.tid}` === busiest && event.ph === "X" && (event.dur ?? 0) > 0,
    )
    .toSorted((a, b) => a.ts - b.ts || (b.dur ?? 0) - (a.dur ?? 0));
  const totals: Record<string, number> = {
    scripting: 0,
    rendering: 0,
    painting: 0,
    gc: 0,
    loading: 0,
    other: 0,
  };
  // Self time: each span's duration less its direct children's.
  const stack: Array<{ end: number; group: string; child: number; dur: number }> = [];
  const close = (until: number) => {
    while (stack.length > 0 && (stack.at(-1)?.end ?? 0) <= until) {
      const done = stack.pop();
      if (done === undefined) break;
      totals[done.group] = (totals[done.group] ?? 0) + Math.max(0, done.dur - done.child);
    }
  };
  for (const span of spans) {
    const dur = span.dur ?? 0;
    close(span.ts);
    const parent = stack.at(-1);
    if (parent !== undefined) parent.child += dur;
    const group =
      GROUPS.find(([, pattern]) => pattern.test(span.name))?.[0] ?? parent?.group ?? "other";
    stack.push({ end: span.ts + dur, group, child: 0, dur });
  }
  close(Number.POSITIVE_INFINITY);
  return Object.fromEntries(Object.entries(totals).map(([group, us]) => [group, round(us / 1000)]));
}

export interface PathStep {
  readonly path: string;
  readonly type: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly kB: number;
}

// The chain of initiators behind `target` (the request that ended last before a milestone), back to
// the document, with times from the document request's start.
export function criticalPath(
  requests: ReadonlyArray<RequestRecord>,
  until: number,
  regions: ReadonlyMap<string, string>,
): ReadonlyArray<PathStep> {
  const document = requests.find((request) => request.type === "Document");
  if (document === undefined) return [];
  const zero = document.start;
  const ended = requests.filter(
    (request) => request.end !== undefined && request.end <= until && !request.failed,
  );
  let target = ended.toSorted((a, b) => (b.end ?? 0) - (a.end ?? 0))[0];
  const chain: Array<RequestRecord> = [];
  const seen = new Set<string>();
  while (target !== undefined && !seen.has(target.id)) {
    seen.add(target.id);
    chain.unshift(target);
    const from = target.initiator;
    if (from === undefined) break;
    target = requests.find(
      (request) => request.url === from && request.start <= (chain[0]?.start ?? 0),
    );
  }
  if (chain[0]?.id !== document.id) chain.unshift(document);
  return chain.map((request) => ({
    path: safePath(request.url, regions),
    type: request.type,
    startMs: round((request.start - zero) * 1000),
    endMs: round(((request.end ?? request.start) - zero) * 1000),
    kB: round(request.bytes / 1024),
  }));
}
