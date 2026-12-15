import { availableParallelism } from "node:os";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

// Headless Chromium hides scrollbars. Only the "scrollbars" project shows them as a user's browser
// does, since a track takes room from every box that scrolls and the other tests measure without it.
const SCROLLBARS = "tests/**/scrollbars.browser.test.{ts,tsx}";
// The first label-placement test depends on a fresh browser tab, even when files run serially.
const REGION_PINS = "tests/routes/region-pins.browser.test.tsx";
// Test files share one origin, so a save one file stores shows in every other open file's
// progress; timing-sensitive long-task tests also need uncontended CPU. These files run alone, one
// after another, after the rest.
const SAVES = [
  "tests/agent/agent.browser.test.tsx",
  "tests/gwent/checklist.browser.test.tsx",
  "tests/items/auto-level.browser.test.tsx",
  "tests/items/gear-for-level.browser.test.tsx",
  "tests/items/where-else.browser.test.tsx",
  "tests/data/full-size-manifests.browser.test.ts",
  "tests/monsters/save-monsters.browser.test.tsx",
  "tests/oracles/navigation.oracle.test.tsx",
  "tests/routes/region-corner.browser.test.tsx",
  "tests/saves/character.browser.test.tsx",
  "tests/saves/folder.browser.test.ts",
  "tests/saves/player.browser.test.tsx",
  "tests/saves/save-status.browser.test.tsx",
  "tests/saves/save-store.browser.test.ts",
];
const browserProject = (
  name: string,
  include: Array<string>,
  exclude: Array<string>,
  launchOptions: { readonly ignoreDefaultArgs?: Array<string> },
  alone = false,
) => ({
  plugins: [react({ compiler: true }), tailwindcss()],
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
    setupFiles: ["./tests/setup/ui-sdk-strict.ts"],
    include,
    exclude,
    ...(alone ? { fileParallelism: false, sequence: { groupOrder: 1 } } : {}),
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
    // Concurrent cold transforms and Chromium pages can starve even a single hover for seconds.
    ...(availableParallelism() > 8 ? { maxWorkers: 8 } : {}),
    projects: [
      {
        resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
        test: {
          name: "unit",
          environment: "node",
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
        [SCROLLBARS, REGION_PINS, ...SAVES],
        {},
      ),
      browserProject("pins", [REGION_PINS], [], {}, true),
      browserProject("saves", SAVES, [], {}, true),
      browserProject("scrollbars", [SCROLLBARS], [], { ignoreDefaultArgs: ["--hide-scrollbars"] }),
    ],
  },
});
