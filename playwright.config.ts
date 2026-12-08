import { defineConfig, devices } from "@playwright/test";

const external = process.env["ATLAS_BASE_URL"];

export default defineConfig({
  testDir: "e2e",
  forbidOnly: process.env["CI"] !== undefined,
  use: { baseURL: external ?? "http://localhost:4173" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  ...(external === undefined
    ? {
        webServer: {
          command: "npm run preview",
          url: "http://localhost:4173",
          reuseExistingServer: false,
        },
      }
    : {}),
});
