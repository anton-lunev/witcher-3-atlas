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
