import { defineConfig, devices } from "@playwright/test";

/**
 * When set, the tests run against this origin (no path) and no local server is started.
 * An empty value counts as unset, because CI exports a missing variable as an empty string.
 */
const external = process.env["ATLAS_BASE_URL"] || undefined;
/** The origin of `npm run preview`. */
const local = "http://localhost:4173";

export default defineConfig({
  testDir: "e2e",
  forbidOnly: process.env["CI"] !== undefined,
  use: { baseURL: external ?? local, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // The server command builds first, so a local run never tests a stale `dist/`.
  webServer:
    external === undefined
      ? { command: "npm run build && npm run preview", url: local, reuseExistingServer: false }
      : [],
});
