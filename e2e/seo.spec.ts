import { test, expect, type Page } from "@playwright/test";
import en from "../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../src/i18n/locales/ru/ui.json" with { type: "json" };
import { fill } from "./catalog.ts";
import { param } from "./pages.ts";

// Run behind the Worker (`wrangler dev` over a fixture `pnpm run build`): ATLAS_SEO=1 makes the
// Playwright config start it. An entry's address is a deep link that opens the map with the entry.
test.skip(process.env["ATLAS_SEO"] !== "1", "Requires the fixture build behind the Worker");
test.use({ deviceScaleFactor: 2, viewport: { width: 1920, height: 1080 } });
const origin = "https://atlas.example";

// Hydration mismatches and failed requests show as console errors.
const watchErrors = (page: Page): Array<string> => {
  const errors: Array<string> = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
};

const entries = [
  { path: "/bestiary/fixture-wolf", ui: en, item: false },
  { path: "/items/fixture-sword", ui: en, item: true },
  { path: "/ru/bestiary/fixture-wolf", ui: ru, item: false },
  { path: "/ru/items/fixture-sword", ui: ru, item: true },
] as const;

for (const { path, ui, item } of entries) {
  test(`${path} opens the map with its entry, in its address's language`, async ({ page }) => {
    const errors = watchErrors(page);
    // The address names the language, whatever the reader chose before.
    await page.addInitScript(
      (locale) => localStorage.setItem("atlas.locale", JSON.stringify(locale)),
      ui === ru ? "en" : "ru",
    );
    await page.goto(path + "?ref=share");
    const name = item ? "Fixture Sword" : "Fixture Wolf";
    const label = item ? ui.items.dialog : ui.monster.full.dialog;
    const dialog = page.getByRole("dialog", { name: fill(label, { name }) });
    await expect(dialog).toBeVisible();
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.locator("h1")).toContainText(name);
    await expect(page.locator("html")).toHaveAttribute("lang", ui === ru ? "ru" : "en");
    await expect(page.locator(".atlas-map")).toBeVisible();
    const canonical = page.locator('link[rel="canonical"]');
    await expect(canonical).toHaveAttribute("href", origin + path);
    // The server's copy has gone: one dialog, the app's.
    await expect(page.locator("#atlas-entry")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/(?:ru\/)?fixture-land(?:\?|$)/u);
    await expect(canonical).toHaveAttribute(
      "href",
      origin + (ui === ru ? "/ru/fixture-land" : "/fixture-land"),
    );
    expect(errors).toEqual([]);
  });
}

test("a thin item leaves no robots directive on the map after closing", async ({ page }) => {
  await page.goto("/items/fixture-letter");
  await expect(page.locator("#atlas-entry")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toBeVisible();
  const robots = page.locator('meta[name="robots"]');
  await expect(robots).toHaveAttribute("content", "noindex");
  await expect(page.locator("link[hreflang]")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    origin + "/fixture-land",
  );
  await expect(robots).toHaveCount(0);
});

test("a region's guide is a tab of the left panel, and its entries open over the map", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.goto("/fixture-land?x=120&y=-40&res=1");
  await expect(page).toHaveTitle(fill(en.seo.region.title, { region: "Fixture Land" }));
  await page.getByRole("tab", { name: en.seo.guide.tab }).click();
  const guide = page.getByRole("heading", { name: "Fixture Land map", level: 2 });
  await expect(guide).toBeVisible();
  await expect(page.locator("h1")).toHaveCount(1);
  const wolf = page.getByRole("link", {
    name: fill(en.seo.followSection, {
      text: "Fixture Wolf",
      scope: "Fixture Land map",
      section: fill(en.seo.region.monsters, { region: "Fixture Land" }),
    }),
  });
  await expect(wolf).toHaveAttribute("href", "/bestiary/fixture-wolf");
  expect(errors).toEqual([]);
});

test("an entry opened from the map takes its own address and steps back on close", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.goto("/fixture-land?x=120&y=-40&res=1");
  await page.getByRole("tab", { name: en.monster.browse.tab }).click();
  await page
    .getByRole("button", { name: fill(en.monster.full.preview, { name: "Fixture Wolf" }) })
    .first()
    .click();
  await page
    .getByRole("button", { name: fill(en.monster.full.openPreview, { name: "Fixture Wolf" }) })
    .click();
  const dialog = page.getByRole("dialog", {
    name: fill(en.monster.full.dialog, { name: "Fixture Wolf" }),
  });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/bestiary\/fixture-wolf$/u);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    origin + "/bestiary/fixture-wolf",
  );
  await expect(page.locator('link[hreflang="ru"]')).toHaveAttribute(
    "href",
    origin + "/ru/bestiary/fixture-wolf",
  );
  const length = await page.evaluate(() => history.length);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/fixture-land\?/u);
  expect(await page.evaluate(() => history.length)).toBe(length);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    origin + "/fixture-land",
  );
  expect(errors).toEqual([]);
});

test("a new tab and a reload open the public entry without the map selection", async ({ page }) => {
  await page.goto("/fixture-land?sel=fixture-land/Entrance/fixture_cave_mouth");
  await page.getByRole("tab", { name: en.seo.guide.tab }).click();
  const wolf = page.getByRole("tabpanel").getByRole("link", { name: /Fixture Wolf/ });
  const opened = page.context().waitForEvent("page");
  await wolf.click({ modifiers: ["ControlOrMeta"] });
  const tab = await opened;
  const closePublicEntry = async (target: Page) => {
    await expect(target).toHaveURL(/\/bestiary\/fixture-wolf$/u);
    await expect(target.locator(".atlas-map")).toBeVisible();
    await expect(target.locator("#atlas-entry")).toHaveCount(0);
    await expect(target.getByRole("dialog")).toBeVisible();
    await target.keyboard.press("Escape");
    await expect(target).toHaveURL(/\/fixture-land(?:\?|$)/u);
    expect(param(target, "sel")).toBeNull();
  };
  await closePublicEntry(tab);
  await tab.close();
  await expect(page.getByRole("region", { name: en.feature.card })).toBeVisible();
  await wolf.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.reload();
  await closePublicEntry(page);
});

test("hubs hydrate without a mismatch, in each language", async ({ page }) => {
  const errors = watchErrors(page);
  for (const [path, lang] of [
    ["/", "en"],
    ["/about", "en"],
    ["/bestiary", "en"],
    ["/items", "en"],
    ["/ru", "ru"],
    ["/ru/fixture-land", "ru"],
    ["/ru/bestiary", "ru"],
  ] as const) {
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", origin + path);
  }
  await page.goto("/bestiary");
  await page
    .getByRole("link", { name: /Fixture Wolf/u })
    .first()
    .click();
  await expect(page).toHaveURL(/\/bestiary\/fixture-wolf$/u);
  await expect(
    page.getByRole("dialog", { name: fill(en.monster.full.dialog, { name: "Fixture Wolf" }) }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("a region's guide and an entry are pages a reader can follow", async ({ page }) => {
    await page.goto("/fixture-land?sel=anything");
    await expect(page.locator("h1")).toHaveText("Fixture Land map");
    await expect(page.locator("h1")).toBeInViewport();
    await page.locator('article a[href="/bestiary/fixture-wolf"]').click();
    await expect(page.locator("h1")).toHaveText("Fixture Wolf");
    await page.goto("/items/fixture-sword");
    await expect(page.locator("h1")).toHaveText(fill(en.items.heading, { name: "Fixture Sword" }));
  });
});

test("only content-addressed files are immutable", async ({ request }) => {
  for (const path of [
    "/",
    "/fixture-land",
    "/items/fixture-sword",
    "/atlas.json",
    "/pages/site.json",
    "/pages/slugs.json",
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()["cache-control"], path).toContain("max-age=0");
  }
  const html = await (await request.get("/fixture-land")).text();
  for (const pattern of [/src="(\/assets\/[^"]+\.js)"/u, /href="(\/data\/[^"]+\.json)"/u]) {
    const path = html.match(pattern)?.[1];
    if (path === undefined) throw new Error(`Missing resource matching ${pattern}`);
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()["cache-control"], path).toContain("immutable");
  }
});

test("entries answer slashes, HEAD, renamed and missing addresses", async ({ request }) => {
  // The script answers its own types' slash with 301; a prebuilt file gets the host's 307
  // (html_handling "auto-trailing-slash", docs/stack.md Hosting).
  for (const [path, status] of [
    ["/items/fixture-sword", 301],
    ["/ru/bestiary/fixture-wolf", 307],
  ] as const) {
    const redirect = await request.get(path + "/?via=test", { maxRedirects: 0 });
    expect(redirect.status()).toBe(status);
    if (status === 301) expect(redirect.headers()["cache-control"]).toContain("must-revalidate");
    expect(new URL(redirect.headers()["location"] ?? "", redirect.url()).href).toBe(
      new URL(path + "?via=test", redirect.url()).href,
    );
    const head = await request.head(path);
    expect(head.status()).toBe(200);
    expect(await head.text()).toBe("");
  }
  for (const path of [
    "/missing",
    "/ru/items/bad",
    "/items/a/b",
    "/en/items/fixture-sword",
    "/de/items/fixture-sword",
    "/bestiary/missing",
    "/items/Fixture-Sword",
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(404);
    const html = await response.text();
    expect(html).toContain('content="noindex"');
    expect(html).not.toContain('type="module"');
  }
});

test("the sitemaps list each page once, with reciprocal alternates and its own canonical", async ({
  request,
}) => {
  const index = await (await request.get("/sitemap.xml")).text();
  const maps = [...index.matchAll(/<loc>([^<]+)<\/loc>/gu)].map((match) => match[1] ?? "");
  expect(maps.length).toBeGreaterThan(1);
  const urls = new Set<string>();
  const targets = new Set<string>();
  for (const map of maps) {
    const xml = await (await request.get(new URL(map).pathname)).text();
    for (const row of xml.matchAll(/<url>([\s\S]*?)<\/url>/gu)) {
      const body = row[1] ?? "";
      const url = /<loc>([^<]+)<\/loc>/u.exec(body)?.[1] ?? "";
      expect(urls.has(url), url).toBe(false);
      urls.add(url);
      const response = await request.get(new URL(url).pathname, { maxRedirects: 0 });
      expect(response.status(), url).toBe(200);
      const html = await response.text();
      expect(html).toContain(`<link rel="canonical" href="${url}" />`);
      const alternates = [...body.matchAll(/hreflang="([^"]+)" href="([^"]+)"/gu)].map((match) =>
        match.slice(1),
      );
      expect(
        alternates.some(([, href]) => href === url),
        url,
      ).toBe(true);
      expect(html).not.toContain('content="noindex"');
      for (const [lang, href] of alternates) {
        expect(html).toContain(`hreflang="${lang}" href="${href}"`);
        targets.add(href ?? "");
      }
    }
  }
  for (const target of targets) expect(urls.has(target), target).toBe(true);
});
