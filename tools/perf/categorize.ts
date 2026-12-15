// Research tool: attributes a CPU profile's samples to map-pipeline buckets, and a trace's
// main-thread native time to its event names. Usage: node tools/perf/categorize.ts <profile> [dist]
import { existsSync, readFileSync } from "node:fs";
import { SourceMaps } from "./analysis.ts";

type Node = {
  id: number;
  callFrame: { functionName: string; url: string; lineNumber: number; columnNumber: number };
  children?: Array<number>;
};

const RULES: ReadonlyArray<
  readonly [
    string,
    (f: string, fn: string, stack: ReadonlyArray<{ file: string; fn: string }>) => boolean,
  ]
> = [
  ["gc", (f) => f === "(garbage collector)"],
  ["gl pin layer", (f) => /src\/map\/(gl\/|gradual\.ts)/.test(f)],
  [
    "hit detection",
    (f, fn) =>
      /src\/map\/(selection|spread)\.ts/.test(f) ||
      /forEachFeatureAtCoordinate|forEachFeatureAtPixel|hitDetect/.test(fn),
  ],
  ["label placement", (f) => /src\/map\/(place-labels|covers)\.ts/.test(f)],
  ["pin glides", (f) => /src\/map\/pin-motion\.ts/.test(f)],
  [
    "recluster",
    (f, fn) =>
      (/src\/map\/features\.ts/.test(f) &&
        /cluster|Cluster|refresh|visiblePins|makeSingleton|loadFeatures|ensureNormal|selectedParts|stamped|silentCluster/.test(
          fn,
        )) ||
      /ol\/source\/Cluster/.test(f),
  ],
  ["mirrors", (f) => /src\/map\/mirror\.ts/.test(f)],
  ["indoor plans", (f) => /src\/interiors\//.test(f)],
  ["quest objectives", (f) => /src\/quests\//.test(f)],
  ["region overview", (f) => /src\/map\/RegionOverview/.test(f)],
  [
    "tiles",
    (f) =>
      /ol\/(renderer\/canvas\/TileLayer|source\/(Tile|ImageTile|DataTile)|TileQueue|ImageTile|Tile\.js|tilegrid|structs\/LRUCache|TileRange|reproj)/.test(
        f,
      ) || /src\/map\/(layers|first-frame|tile-path)\.ts/.test(f),
  ],
  [
    "style functions (app)",
    (f) =>
      /src\/map\/(features|symbols|pin-symbols|pin-art|tokens|filters)\.ts/.test(f) ||
      /src\/state\//.test(f),
  ],
  [
    "replay build (OL builders)",
    (f) =>
      /ol\/render\/canvas\/(Builder|BuilderGroup|ImageBuilder|TextBuilder|LineStringBuilder|PolygonBuilder)|ol\/renderer\/vector\.js|ol\/style\//.test(
        f,
      ),
  ],
  [
    "declutter (OL)",
    (f, _fn, stack) =>
      /ol\/structs\/RBush|rbush/.test(f) && stack.some((s) => /Executor/.test(s.file)),
  ],
  [
    "canvas draw (replay execute / blit)",
    (f, fn) =>
      /ol\/render\/canvas\/(Executor|ExecutorGroup|ZIndexContext|Immediate)|src\/map\/fast-pin-renderer\.ts|ol\/render\/canvas\.js/.test(
        f,
      ) || /^(drawImage|fillText|strokeText|setTransform|save|restore)$/.test(fn),
  ],
  [
    "vector layer frame (OL other)",
    (f) =>
      /ol\/renderer\/canvas\/VectorLayer|src\/map\/zoom-frozen-layer\.ts|ol\/layer\/|ol\/renderer\/Layer|ol\/renderer\/canvas\/Layer/.test(
        f,
      ),
  ],
  [
    "React / router / atoms",
    (f) =>
      /react-dom|scheduler|@effect\/atom|@tanstack|src\/(routes|ui|components|saves|search)\//.test(
        f,
      ),
  ],
  ["OL map frame / view / interactions", (f) => /^ol\//.test(f)],
  ["app other", (f) => /^src\//.test(f)],
  ["effect / other libs", (f) => /node_modules|^effect|^@/.test(f) || /^[a-z@]/.test(f)],
];

export function categorize(path: string, dist = "dist") {
  const cpu = JSON.parse(readFileSync(path, "utf8")) as {
    nodes: Array<Node>;
    samples: Array<number>;
    timeDeltas: Array<number>;
  };
  const maps = new SourceMaps(dist);
  const byId = new Map(cpu.nodes.map((n) => [n.id, n]));
  const parent = new Map<number, number>();
  for (const n of cpu.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const loc = new Map<number, { file: string; fn: string }>();
  const locate = (id: number) => {
    let l = loc.get(id);
    if (l === undefined) {
      const n = byId.get(id)!;
      l = maps.locate(n.callFrame);
      l = { file: l.file.replace(/:\d+$/, ""), fn: l.fn };
      loc.set(id, l);
    }
    return l;
  };
  const catOf = new Map<number, string>();
  const totals = new Map<string, number>();
  let idle = 0;
  let total = 0;
  cpu.samples.forEach((id, i) => {
    const ms = (cpu.timeDeltas[i + 1] ?? 0) / 1000;
    total += ms;
    let cat = catOf.get(id);
    if (cat === undefined) {
      const stack: Array<{ file: string; fn: string }> = [];
      for (let at: number | undefined = id; at !== undefined; at = parent.get(at))
        stack.push(locate(at));
      const leaf = stack[0]!;
      if (leaf.file === "(idle)") cat = "(idle)";
      else if (leaf.file === "(program)") cat = "native / unattributed (program)";
      else {
        cat = "other";
        outer: for (const [name, test] of RULES)
          for (const s of stack)
            if (test(s.file, s.fn, stack)) {
              cat = name;
              break outer;
            }
      }
      catOf.set(id, cat);
    }
    if (cat === "(idle)") idle += ms;
    else totals.set(cat, (totals.get(cat) ?? 0) + ms);
  });
  const busy = total - idle;
  return { busy, total, rows: [...totals].sort((a, b) => b[1] - a[1]) };
}

// Main-thread self time of trace events, by name, plus frame counts.
export function traceBreakdown(path: string) {
  const events = JSON.parse(readFileSync(path, "utf8")) as Array<{
    name: string;
    ph: string;
    ts: number;
    dur?: number;
    pid: number;
    tid: number;
    args?: { name?: string };
  }>;
  const main = new Set<string>();
  const names = new Map<string, string>();
  for (const e of events)
    if (e.ph === "M" && e.name === "thread_name")
      names.set(`${e.pid}:${e.tid}`, e.args?.name ?? "");
  for (const [k, v] of names) if (v === "CrRendererMain") main.add(k);
  const counts = new Map<string, number>();
  for (const e of events)
    if (main.has(`${e.pid}:${e.tid}`) && e.ph === "X")
      counts.set(`${e.pid}:${e.tid}`, (counts.get(`${e.pid}:${e.tid}`) ?? 0) + 1);
  const busiest = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  const spans = events
    .filter((e) => `${e.pid}:${e.tid}` === busiest && e.ph === "X" && (e.dur ?? 0) > 0)
    .sort((a, b) => a.ts - b.ts || (b.dur ?? 0) - (a.dur ?? 0));
  const self = new Map<string, number>();
  const stack: Array<{ end: number; name: string; child: number; dur: number }> = [];
  const close = (until: number) => {
    while (stack.length > 0 && stack.at(-1)!.end <= until) {
      const d = stack.pop()!;
      self.set(d.name, (self.get(d.name) ?? 0) + Math.max(0, d.dur - d.child) / 1000);
    }
  };
  for (const s of spans) {
    close(s.ts);
    const p = stack.at(-1);
    if (p) p.child += s.dur ?? 0;
    stack.push({ end: s.ts + (s.dur ?? 0), name: s.name, child: 0, dur: s.dur ?? 0 });
  }
  close(Infinity);
  // Other threads: GPU / compositor / raster totals.
  const other = new Map<string, number>();
  for (const e of events) {
    if (e.ph !== "X" || !e.dur) continue;
    const t = names.get(`${e.pid}:${e.tid}`) ?? "?";
    if (
      /CrGpuMain|VizCompositor|Compositor|CompositorTileWorker|ThreadPool/.test(t) &&
      /^(GPUTask|DrawFrame|RasterTask|ImageDecodeTask|Decode Image|CommandBuffer|SkiaGraphite|DoRequestAnimationFrame)/i.test(
        e.name,
      )
    )
      other.set(`${t} ${e.name}`, (other.get(`${t} ${e.name}`) ?? 0) + e.dur / 1000);
  }
  const frames = events.filter((e) => e.name === "DrawFrame" || e.name === "BeginFrame").length;
  return {
    self: [...self].sort((a, b) => b[1] - a[1]),
    other: [...other].sort((a, b) => b[1] - a[1]),
    frames,
  };
}

if (import.meta.main) {
  const [file, dist = "dist"] = process.argv.slice(2);
  if (file === undefined) throw new Error("usage: categorize.ts <profile.cpuprofile> [dist]");
  const { busy, rows } = categorize(file, dist);
  console.log(`busy ${busy.toFixed(0)} ms`);
  for (const [name, ms] of rows)
    console.log(
      `${ms.toFixed(1).padStart(8)} ${((100 * ms) / busy).toFixed(1).padStart(5)}%  ${name}`,
    );
  const trace = file.replace(/\.cpuprofile$/, ".trace.json");
  if (existsSync(trace)) {
    const t = traceBreakdown(trace);
    console.log("-- main thread self time by trace event (top 18)");
    for (const [n, ms] of t.self.slice(0, 18)) console.log(`${ms.toFixed(1).padStart(8)}  ${n}`);
    console.log("-- other threads (top 8)");
    for (const [n, ms] of t.other.slice(0, 8)) console.log(`${ms.toFixed(1).padStart(8)}  ${n}`);
  }
}

// Drill-down: self time by leaf frame, and by its nearest frame in a given file pattern.
export function drill(path: string, dist: string, want: string, near: RegExp) {
  const cpu = JSON.parse(readFileSync(path, "utf8")) as {
    nodes: Array<Node>;
    samples: Array<number>;
    timeDeltas: Array<number>;
  };
  const maps = new SourceMaps(dist);
  const byId = new Map(cpu.nodes.map((n) => [n.id, n]));
  const parent = new Map<number, number>();
  for (const n of cpu.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const locate = (id: number) => {
    const l = maps.locate(byId.get(id)!.callFrame);
    return { file: l.file.replace(/:\d+$/, ""), fn: l.fn };
  };
  const leafT = new Map<string, number>();
  const nearT = new Map<string, number>();
  const cache = new Map<number, [string, string] | null>();
  cpu.samples.forEach((id, i) => {
    const ms = (cpu.timeDeltas[i + 1] ?? 0) / 1000;
    let hit = cache.get(id);
    if (hit === undefined) {
      const stack: Array<{ file: string; fn: string }> = [];
      for (let at: number | undefined = id; at !== undefined; at = parent.get(at))
        stack.push(locate(at));
      let cat = "other";
      outer: for (const [name, test] of RULES)
        for (const s of stack)
          if (test(s.file, s.fn, stack)) {
            cat = name;
            break outer;
          }
      if (stack[0]!.file === "(program)" || stack[0]!.file === "(idle)") cat = stack[0]!.file;
      const n = stack.find((s) => near.test(s.file));
      hit =
        cat === want ? [`${stack[0]!.file} ${stack[0]!.fn}`, n ? `${n.file} ${n.fn}` : "-"] : null;
      cache.set(id, hit);
    }
    if (hit === null) return;
    leafT.set(hit[0], (leafT.get(hit[0]) ?? 0) + ms);
    nearT.set(hit[1], (nearT.get(hit[1]) ?? 0) + ms);
  });
  const top = (m: Map<string, number>) =>
    [...m]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([k, v]) => `${v.toFixed(1).padStart(8)}  ${k}`)
      .join("\n");
  return `leaf:\n${top(leafT)}\nnearest ${near}:\n${top(nearT)}`;
}
if (import.meta.main && process.argv[4] !== undefined) {
  console.log(
    drill(
      process.argv[2]!,
      process.argv[3]!,
      process.argv[4]!,
      new RegExp(process.argv[5] ?? "^src/"),
    ),
  );
}
