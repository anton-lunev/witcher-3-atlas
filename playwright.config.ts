import { defineConfig, devices } from "@playwright/test";

/** When set, the tests run against this origin (no path) and no local server is started. */
const external = process.env["ATLAS_BASE_URL"];
/** The origin of `pnpm run preview`. */
const local = "http://localhost:4173";
const onCi = process.env["CI"] !== undefined;

export default defineConfig({
  testDir: "e2e",
  forbidOnly: onCi,
  use: { baseURL: external ?? local, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // A local run builds first, so it never tests a stale `dist/`. CI builds in its own step.
  webServer:
    external === undefined
      ? {
          command: onCi ? "pnpm run preview" : "pnpm run build && pnpm run preview",
          url: local,
          reuseExistingServer: false,
        }
      : [],
});
