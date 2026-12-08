import { defineConfig, devices } from "@playwright/test";

/** When set, the tests run against this origin (no path) and no local server is started. */
const external = process.env["ATLAS_BASE_URL"];
/** The origin of `pnpm run preview`. */
const local = "http://localhost:4173";
/** Set by a caller that has just built `dist/`, as the CI workflow does, so it is not built twice. */
const prebuilt = process.env["ATLAS_PREBUILT"] !== undefined;

export default defineConfig({
  testDir: "e2e",
  forbidOnly: process.env["CI"] !== undefined,
  use: { baseURL: external ?? local, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // Unless the caller says `dist/` is fresh, the server command builds first, so a run never tests a stale build.
  webServer:
    external === undefined
      ? {
          command: prebuilt ? "pnpm run preview" : "pnpm run build && pnpm run preview",
          url: local,
          reuseExistingServer: false,
        }
      : [],
});
