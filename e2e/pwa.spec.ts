import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { serviceWorker } from "../tools/service-worker.ts";
import { expect, test, type Page } from "@playwright/test";
import { en } from "./catalog.ts";

test.use({ serviceWorkers: "allow" });
test.skip(process.env["ATLAS_BASE_URL"] !== undefined, "Uses fixture data");

async function goOffline(page: Page, navigation: boolean) {
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const files = await Promise.all(
          (await caches.keys()).map(async (name) => (await caches.open(name)).keys()),
        );
        const paths = files.flat().map((file) => new URL(file.url).pathname);
        return {
          navigation: paths.includes(window.location.pathname),
          index: paths.includes("/atlas.json"),
          features: paths.some((path) => path.includes("/fixture-land/features.")),
          tile: paths.some((path) => path.includes("/fixture-land/tiles/")),
        };
      }),
    )
    .toEqual({ navigation, index: true, features: true, tile: true });
  await page.context().setOffline(true);
  const tile = page.waitForResponse(
    (response) =>
      response.url().includes("/fixture-land/tiles/") &&
      response.ok() &&
      response.fromServiceWorker(),
  );
  const reload = await page.reload();
  expect(reload?.fromServiceWorker()).toBe(true);
  await tile;
}

test("a direct first visit can reopen the region offline after the worker takes control", async ({
  page,
}) => {
  await page.goto("/fixture-land");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await goOffline(page, false);
  await expect(page.getByRole("combobox", { name: en.search.label })).toBeEnabled();
});

test("the installed worker reopens the visited region offline", async ({ page, request }) => {
  await page.goto("/");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const manifest = await page
    .locator('link[rel="manifest"]')
    .evaluate((link: HTMLLinkElement) => link.href);
  const response = await request.get(manifest);
  expect(response.ok()).toBe(true);
  expect(response.headers()["content-type"]).toMatch(/^application\/manifest\+json\b/u);
  const location = "/fixture-land?sel=fixture-land/Entrance/fixture_cave_mouth";
  await page.goto(location);
  const card = page.getByRole("region", { name: en.feature.card });
  await expect(card).toBeVisible();
  await goOffline(page, true);
  await expect(card).toBeVisible();
  await expect(page.getByRole("combobox", { name: en.search.label })).toBeEnabled();
});

test("a region opened from home boots from the shell without a cached navigation", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.getByRole("link", { name: "Fixture Land", exact: true }).click();
  const guide = page.getByRole("tab", { name: en.seo.guide.tab });
  await expect(guide).toBeVisible();
  await goOffline(page, false);
  await expect(guide).toBeVisible();
});

test("the Russian start URL launches its own cached home offline", async ({ page, request }) => {
  const response = await request.get("/ru/manifest.webmanifest");
  expect(response.headers()["content-type"]).toMatch(/^application\/manifest\+json\b/u);
  const { start_url } = await response.json();
  expect(start_url).toBe("/ru");
  await page.goto("/");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.context().setOffline(true);
  const home = await page.goto(start_url);
  expect(home?.fromServiceWorker()).toBe(true);
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    "href",
    "/ru/manifest.webmanifest",
  );
});

test("an update preserves old imports, retries misses and supports recovery", async ({ page }) => {
  let worker = serviceWorker("old", ["/", "/ru", "/assets/old.js"]);
  let deployed = false;
  const server = createServer(({ url }, response) => {
    response.setHeader("Cache-Control", "no-cache");
    if (url === "/sw.js") {
      response.setHeader("Content-Type", "text/javascript");
      response.end(worker);
      return;
    }
    if (url?.endsWith("/private")) response.setHeader("Cache-Control", "private, No-Store");
    if (url === (deployed ? "/assets/old.js" : "/assets/lazy.js")) response.statusCode = 404;
    response.end(deployed ? "new" : "old");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test server");
    await page.goto("http://127.0.0.1:" + address.port);
    await page.evaluate(async () => {
      await caches.open("unrelated");
      await navigator.serviceWorker.register("/sw.js");
    });
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    const status = await page.evaluate(async () => {
      await fetch("/assets/private");
      await fetch("/pages/private");
      await fetch("/assets/range", { headers: { Range: "bytes=0-1" } });
      await fetch("/assets/post", { method: "POST" });
      await fetch("/pages/public");
      return (await fetch("/assets/lazy.js")).status;
    });
    expect(status).toBe(404);
    await page.waitForFunction(async () => !!(await caches.match("/pages/public")));
    expect(
      await page.evaluate(async () => {
        const files = await Promise.all(
          (await caches.keys()).map(async (name) => (await caches.open(name)).keys()),
        );
        return files
          .flat()
          .map((file) => new URL(file.url).pathname)
          .sort();
      }),
    ).toEqual(["/", "/assets/old.js", "/pages/public", "/ru"]);

    deployed = true;
    worker = serviceWorker("new", ["/", "/ru", "/assets/new.js"]);
    await page.evaluate(async () => {
      const changed = new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), {
          once: true,
        }),
      );
      await (await navigator.serviceWorker.ready).update();
      await changed;
    });
    const get = (path: string) => page.evaluate(async (url) => (await fetch(url)).text(), path);
    expect(await get("/assets/old.js")).toBe("old");
    expect(await get("/assets/lazy.js")).toBe("new");
    await expect
      .poll(() => page.evaluate(async () => !!(await caches.match("/pages/public"))))
      .toBe(false);

    worker = readFileSync("tools/sw-recovery.js", "utf8");
    await page.evaluate(async () => (await navigator.serviceWorker.ready).update().then(() => {}));
    await page.waitForFunction(async () => !(await navigator.serviceWorker.getRegistration()));
    await expect.poll(() => page.evaluate(() => caches.keys())).toEqual(["unrelated"]);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
