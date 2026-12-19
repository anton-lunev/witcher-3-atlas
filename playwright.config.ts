import { defineConfig, devices } from "@playwright/test";

/** When set, the tests run against this origin (no path) and no local server is started. */
const external = process.env["ATLAS_BASE_URL"];
/** The origin of `pnpm run preview`, or with ATLAS_SEO=1 of the Worker over the same build. */
const seo = process.env["ATLAS_SEO"] === "1";
const local = seo ? "http://127.0.0.1:4950" : "http://localhost:4173";
const serve = seo ? "pnpm exec wrangler dev --ip 127.0.0.1 --port 4950" : "pnpm run preview";
/**
 * Set by a caller that has just built `dist/`, as the CI workflow does. Otherwise the server
 * command builds first, so a run never tests a stale build.
 */
const prebuilt = process.env["ATLAS_PREBUILT"] !== undefined;

export default defineConfig({
  testDir: "e2e",
  forbidOnly: process.env["CI"] !== undefined,
  // Service workers intercept requests before Playwright's route handlers. The offline spec opts in.
  use: { baseURL: external ?? local, trace: "retain-on-failure", serviceWorkers: "block" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer:
    external === undefined
      ? {
          command: prebuilt ? serve : `pnpm run build && ${serve}`,
          url: local,
          reuseExistingServer: false,
        }
      : [],
});
