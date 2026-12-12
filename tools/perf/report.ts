import { CONTENDED_PCT } from "./load.ts";
import type { Result } from "./scenarios.ts";

export interface Meta {
  readonly dataset: string;
  readonly date: string;
  readonly commit: string;
  readonly chromium: string;
  readonly runs: number;
  readonly cpu: number;
  readonly network: string;
  readonly server: string;
  readonly renderer: string;
  readonly machineCpuPct: number;
}

const cell = (value: number | undefined): string =>
  value === undefined || Number.isNaN(value) ? "–" : String(value);

function table(
  results: ReadonlyArray<Result>,
  keys: ReadonlyArray<string>,
  frames = false,
): string {
  const head = [
    "scenario",
    "status",
    ...keys,
    ...(frames ? ["frames", "p50", "p95", "p99", "longest", "dropped"] : []),
  ];
  const rows = results.map((result) => [
    result.name,
    result.status === "ok"
      ? (result.values["contendedRuns"] ?? 0) > 0 ||
        (result.values["machineCpuPct"] ?? 0) > CONTENDED_PCT
        ? "ok, contended"
        : "ok"
      : `${result.status}${result.note === undefined ? "" : `: ${result.note.replaceAll("|", "/").replaceAll("\n", " ").slice(0, 80)}`}`,
    ...keys.map((key) => cell(result.values[key])),
    ...(frames
      ? [
          result.frames?.frames,
          result.frames?.p50,
          result.frames?.p95,
          result.frames?.p99,
          result.frames?.longest,
          result.frames?.dropped,
        ].map(cell)
      : []),
  ]);
  return [
    `| ${head.join(" | ")} |`,
    `| ${head.map((_, index) => (index < 2 ? "---" : "---:")).join(" | ")} |`,
    ...rows.map((row) => `| ${row.join(" | ")} |`),
  ].join("\n");
}

const keysOf = (results: ReadonlyArray<Result>): ReadonlyArray<string> => [
  ...new Set(results.flatMap((result) => Object.keys(result.values))),
];

export function markdown(meta: Meta, results: ReadonlyArray<Result>): string {
  const group = (name: string) => results.filter((result) => result.group === name);
  const out: Array<string> = [
    `# Performance run: ${meta.dataset}`,
    "",
    `${meta.date}, commit ${meta.commit}, Chromium ${meta.chromium}; CPU ${meta.cpu}× slower, network ${meta.network}, ${meta.server} server; GPU ${meta.renderer}; start, map and list scenarios are the median of ${meta.runs} runs. The machine was ${meta.machineCpuPct} % busy over the run; a scenario during which it was over ${CONTENDED_PCT} % busy is marked contended, and its times are not comparable, its work counts (work*, layouts, styleRecalcs) less affected. Times in ms from navigation start (start) or from the action (others).`,
    "",
    "## Work and load",
    "",
    table(results, [
      "runs",
      "failedRuns",
      "contendedRuns",
      "machineCpuPct",
      "workTaskMs",
      "workScriptMs",
      "workLayoutMs",
      "workStyleMs",
      "layouts",
      "styleRecalcs",
    ]),
    "",
    "## Start",
    "",
    table(group("start"), [
      "ttfb",
      "fcp",
      "lcp",
      "cls",
      "tbt",
      "longTasks",
      "longestTask",
      "jsRequests",
      "jsKB",
      "jsExecMs",
      "taskMs",
      "layoutMs",
      "requests",
      "cachedRequests",
      "totalKB",
      "firstTile",
      "pinsDrawn",
      "mapComplete",
      "panelReady",
      "heapMB",
      "domNodes",
    ]),
    "",
    "### Bytes and requests by type",
    "",
    ...group("start").flatMap((result) => [
      `- ${result.name}: ${Object.entries(result.bytes ?? {})
        .toSorted(([, a], [, b]) => b.kB - a.kB)
        .map(([type, { count, kB }]) => `${type} ${count} req / ${kB} kB`)
        .join(", ")}`,
    ]),
    "",
    "## Map runtime",
    "",
    table(group("map"), ["longTasks", "longestTask", "loafBlockingMs"], true),
    "",
    "## Interactions",
    "",
    table(
      group("interaction").filter((result) => result.name !== "search-typing"),
      ["inp", "inputDelay", "readyMs", "longTasks", "longestTask"],
      true,
    ),
    "",
    "Search typing, per keystroke (paintN: key press to paint with results or an empty state; inpN: event-timing duration):",
    "",
    table(
      group("interaction").filter((result) => result.name === "search-typing"),
      keysOf(group("interaction").filter((result) => result.name === "search-typing")),
    ),
    "",
    "## Lists",
    "",
    table(group("list"), ["wheelSteps", "longTasks", "longestTask", "loafBlockingMs"], true),
    "",
    "## Saves",
    "",
    table(
      group("save"),
      [
        "decodeMs",
        "joinIndexMs",
        "joinWaitMs",
        "joinMs",
        "readyMs",
        "inp",
        "longTasks",
        "longestTask",
      ],
      true,
    ),
    "",
    "## Memory",
    "",
    table(group("memory"), keysOf(group("memory"))),
    "",
  ];
  const paths = results.filter((result) => result.criticalPath !== undefined);
  if (paths.length > 0) {
    out.push("## Critical request chains (cold start, first run)", "");
    for (const result of paths) {
      out.push(
        `### ${result.name}`,
        "",
        "| request | type | start | end | kB |",
        "| --- | --- | ---: | ---: | ---: |",
      );
      for (const step of result.criticalPath ?? []) {
        out.push(`| ${step.path} | ${step.type} | ${step.startMs} | ${step.endMs} | ${step.kB} |`);
      }
      out.push("");
    }
  }
  const profiled = results.filter((result) => result.profile !== undefined);
  if (profiled.length > 0) {
    out.push("## Profiles", "");
    for (const result of profiled) {
      const profile = result.profile;
      if (profile === undefined) continue;
      out.push(
        `### ${result.name}`,
        "",
        `Main thread (self ms): ${Object.entries(profile.mainThread)
          .map(([key, ms]) => `${key} ${ms}`)
          .join(", ")}`,
        "",
        "| self ms | function | file |",
        "| ---: | --- | --- |",
        ...profile.hotspots.map(
          (spot) => `| ${spot.selfMs} | ${spot.fn.replaceAll("|", "/")} | ${spot.file} |`,
        ),
        "",
        `By file: ${profile.files.map((file) => `${file.file} ${file.selfMs}`).join(", ")}`,
        "",
      );
    }
  }
  return out.join("\n");
}
