import { availableParallelism } from "node:os";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";
import { BaseSequencer, type TestSpecification } from "vitest/node";
import { changedGraph } from "./tools/changed-graph.ts";
import { assignShards, DURATIONS_FILE, readDurations, shardKey } from "./tools/test-shards.ts";

// All runners must cost the timing group alike, even if Vitest detects different CPU counts.
const CI_WORKERS = 3;
const TIMING_GROUP = 1;

// Headless Chromium hides scrollbars. Only the "scrollbars" project shows them as a user's browser
// does, since a track takes room from every box that scrolls and the other tests measure without it.
const SCROLLBARS = "tests/**/scrollbars.browser.test.{ts,tsx}";
// The first label-placement test needs a fresh browser tab, so this file is queued first; a project
// of its own would also work, but Vitest then halves the main project's pages while it runs.
const REGION_PINS = "tests/routes/region-pins.browser.test.tsx";
class AtlasSequencer extends BaseSequencer {
  override async sort(files: Array<TestSpecification>): Promise<Array<TestSpecification>> {
    const sorted = await super.sort(files);
    const first = (spec: TestSpecification) =>
      spec.moduleId.replaceAll("\\", "/").endsWith(REGION_PINS);
    return [...sorted.filter(first), ...sorted.filter((spec) => !first(spec))];
  }

  // Vitest splits by file count; this splits by the CI durations in tests/shard-durations.json.
  override async shard(files: Array<TestSpecification>): Promise<Array<TestSpecification>> {
    const { root, shard } = this.ctx.config;
    if (!shard) return files;
    const durations = readDurations(path.join(root, DURATIONS_FILE));
    const shards = assignShards(
      files.map((spec) => ({
        key: shardKey(spec.project.name, root, spec.moduleId),
        project: spec.project.name,
        serial: spec.project.config.sequence.groupOrder === TIMING_GROUP,
      })),
      durations,
      shard.count,
      CI_WORKERS,
    );
    return files.filter((_, index) => shards[index] === shard.index - 1);
  }
}
// Main-thread and frame budgets that miss on a loaded machine; these run alone, one after
// another, after the rest (about 25 s). Storage needs no such care: see tests/setup/fresh-storage.ts.
const TIMING = [
  "tests/data/full-size-manifests.browser.test.ts",
  "tests/map/gl-names.browser.test.ts",
  "tests/map/gl-pins.browser.test.ts",
  "tests/map/gl-quests.browser.test.ts",
  "tests/map/glide-draw.browser.test.ts",
  "tests/map/pin-motion.browser.test.ts",
  "tests/quests/objective-layer.browser.test.ts",
];
const browserProject = (
  name: string,
  include: Array<string>,
  exclude: Array<string>,
  launchOptions: { readonly ignoreDefaultArgs?: Array<string> },
  alone = false,
) => ({
  plugins: [react({ compiler: true }), tailwindcss(), changedGraph(import.meta.dirname)],
  define: { "import.meta.env.VITE_CI": JSON.stringify(process.env["CI"] ?? "") },
  optimizeDeps: {
    include: [
      "@ui-sdk/react/accordion",
      "@ui-sdk/react/agent",
      "@ui-sdk/react/autocomplete",
      "@ui-sdk/react/button",
      "@ui-sdk/react/checkbox",
      "@ui-sdk/react/collapsible",
      "@ui-sdk/react/dialog",
      "@ui-sdk/react/drawer",
      "@ui-sdk/react/field",
      "@ui-sdk/react/file-input",
      "@ui-sdk/react/hover-card",
      "@ui-sdk/react/input",
      "@ui-sdk/react/menu",
      "@ui-sdk/react/number-input",
      "@ui-sdk/react/popover",
      "@ui-sdk/react/scroll-area",
      "@ui-sdk/react/select",
      "@ui-sdk/react/tabs",
      "@ui-sdk/react/toggle",
      "@ui-sdk/react/toolbar",
      "@ui-sdk/react/tooltip",
      "effect/Function",
      "effect/persistence/KeyValueStore",
      "idb-keyval",
      "minisearch",
      "ol/color",
      "ol/events/condition",
      "ol/geom/Circle",
      "ol/interaction/KeyboardPan",
      "ol/interaction/KeyboardZoom",
      "ol/interaction/PinchZoom",
      "ol/layer/Group",
      "ol/layer/Layer",
      "ol/render/canvas",
      "ol/render/canvas/ExecutorGroup",
      "ol/render/Feature",
      "ol/render/canvas/Instruction",
      "ol/renderer/canvas/VectorLayer",
      "ol/structs/RBush",
      "ol/style/Circle",
      "ol/style/Fill",
      "ol/style/Icon",
      "ol/style/Stroke",
      "ol/style/Text",
      "ol/transform",
      "ol/util",
      "react-dom/client",
    ],
  },
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
  test: {
    name,
    setupFiles: ["./tests/setup/ui-sdk-strict.ts", "./tests/setup/fresh-storage.ts"],
    include,
    exclude,
    ...(alone ? { fileParallelism: false, sequence: { groupOrder: TIMING_GROUP } } : {}),
    browser: {
      enabled: true,
      provider: playwright({ launchOptions }),
      headless: true,
      instances: [{ browser: "chromium" as const }],
      screenshotFailures: false,
    },
  },
});

export default defineConfig({
  test: {
    // Measured fastest without failures on the 16-thread machine (docs/performance.md, Worker count).
    ...(availableParallelism() > 10 ? { maxWorkers: 10 } : {}),
    // `--changed` runs everything when one of these changes: Vitest's two defaults, then what sets how
    // every file transforms and which package versions load (docs/performance.md, Changed tests).
    forceRerunTriggers: [
      "**/package.json",
      "**/{vitest,vite}.config.*",
      "**/tsconfig.json",
      "**/pnpm-lock.yaml",
      "**/pnpm-workspace.yaml",
    ],
    sequence: { sequencer: AtlasSequencer },
    projects: [
      {
        plugins: [changedGraph(import.meta.dirname)],
        resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
        test: {
          name: "unit",
          environment: "node",
          // No unit file leaves module or global state behind (shuffled order on one worker passed),
          // so a worker reuses its module graph; imports were 59% of this project's cold time.
          isolate: false,
          // Oracles runs a second campaign alongside fixedSeeds. Keep it repeatable and replayable.
          env: { ORACLE_SEED: process.env["ORACLE_SEED"] ?? "5307" },
          // The extractor and validator tests take 0.1 to 0.8 s alone, but run beside Chromium
          // projects on the same cores; a loaded run stretches them past the default 5 s.
          testTimeout: 30_000,
          include: ["tests/**/*.test.ts"],
          exclude: ["tests/**/*.browser.test.ts"],
        },
      },
      browserProject(
        "browser",
        ["tests/**/*.browser.test.{ts,tsx}", "tests/oracles/**/*.oracle.test.tsx"],
        [SCROLLBARS, ...TIMING],
        {},
      ),
      browserProject("timing", TIMING, [], {}, true),
      browserProject("scrollbars", [SCROLLBARS], [], { ignoreDefaultArgs: ["--hide-scrollbars"] }),
    ],
  },
});
