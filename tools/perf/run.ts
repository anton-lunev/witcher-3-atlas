import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { CPU_SLOWDOWN, FAST_4G } from "./cdp.ts";
import { type Meta, markdown } from "./report.ts";
import { machineLoad } from "./load.ts";
import { DESKTOP, type Result, runAll } from "./scenarios.ts";
import { startPreview, startStatic } from "./server.ts";
import { readTargets } from "./targets.ts";

const USAGE = `usage: pnpm run perf -- --out <folder> [--dist dist] [--runs 3] [--only <regexp>]
  [--profile <scenario,…>] [--save <file.sav>]… [--query silver] [--use-seconds 120] [--port 4391]
  [--label <dataset name>] [--server static|preview] [--gpu on|off] [--network on|off]`;

const { values } = parseArgs({
  options: {
    out: { type: "string" },
    dist: { type: "string", default: "dist" },
    runs: { type: "string", default: "3" },
    only: { type: "string" },
    profile: { type: "string", default: "" },
    save: { type: "string", multiple: true, default: [] },
    query: { type: "string", default: "silver" },
    "use-seconds": { type: "string", default: "120" },
    port: { type: "string", default: "4391" },
    label: { type: "string" },
    server: { type: "string", default: "static" },
    gpu: { type: "string", default: "on" },
    network: { type: "string", default: "on" },
  },
});

if (values.out === undefined) {
  console.error(USAGE);
  process.exit(1);
}

const runs = Number(values.runs);
const useSeconds = Number(values["use-seconds"]);
if (
  !Number.isSafeInteger(runs) ||
  runs < 1 ||
  !Number.isFinite(useSeconds) ||
  useSeconds <= 0 ||
  !["on", "off"].includes(values.gpu) ||
  !["on", "off"].includes(values.network) ||
  !["static", "preview"].includes(values.server) ||
  !values.query.trim()
) {
  throw new Error(USAGE);
}
const out = resolve(values.out);
const dist = resolve(values.dist);
mkdirSync(out, { recursive: true });
const saves = values.save.length > 0 ? values.save : [".fixture-game/saves/fixture-68.sav"];
const targets = readTargets(dist, DESKTOP, values.server === "preview");
const server = await (values.server === "preview" ? startPreview : startStatic)(
  dist,
  Number(values.port),
  [targets.bestiaryPath, targets.itemPath],
);
// A hardware GPU, as a visitor has: headless Chromium otherwise draws canvases with SwiftShader.
const GPU_ARGS = [
  "--enable-gpu",
  "--ignore-gpu-blocklist",
  ...(process.platform === "win32"
    ? ["--use-angle=d3d11"]
    : process.platform === "darwin"
      ? ["--use-angle=metal"]
      : []),
];
const browser = await chromium.launch({
  headless: true,
  args: values.gpu === "off" ? [] : GPU_ARGS,
});
const renderer = await (async () => {
  const page = await browser.newPage();
  const name = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    return gl === null || gl === undefined || info === null || info === undefined
      ? "unknown"
      : String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
  });
  await page.close();
  return name;
})();
let results: ReadonlyArray<Result> = [];
const runLoad = machineLoad();
try {
  results = await runAll({
    browser,
    origin: server.origin,
    dist,
    targets,
    out,
    runs,
    network: values.network === "on",
    profile: new Set(values.profile.split(",").filter((name) => name !== "")),
    saves: saves.map((file) => resolve(file)),
    query: values.query,
    useSeconds,
    only: values.only === undefined ? undefined : new RegExp(values.only),
    log: (line) => console.log(`[perf] ${line}`),
  });
} finally {
  await browser.close();
  await server.stop();
}

const commit = (() => {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
})();
const meta: Meta = {
  dataset: values.label ?? dist,
  date: new Date().toISOString(),
  commit,
  chromium: browser.version(),
  runs,
  cpu: CPU_SLOWDOWN,
  server: values.server,
  renderer,
  machineCpuPct: runLoad(),
  network:
    values.network === "on"
      ? `Fast 4G (${FAST_4G.latency} ms RTT, ${Math.round((FAST_4G.downloadThroughput * 8) / 1000)} kbit/s down)`
      : "unthrottled",
};
writeFileSync(join(out, "report.json"), `${JSON.stringify({ meta, results }, undefined, 2)}\n`);
writeFileSync(join(out, "report.md"), markdown(meta, results));
console.log(`[perf] wrote ${join(out, "report.md")} and report.json (${results.length} scenarios)`);
if (results.length === 0 || results.some((result) => result.status === "failed"))
  process.exitCode = 1;
