import { expect, test } from "@playwright/test";
import { Schema } from "effect";
import { AtlasEntry, RegionManifest } from "../src/data/schema.ts";
import { en } from "./catalog.ts";

for (const visit of ["direct", "from home"]) {
  test(`a slow map chunk leaves the region frame visible and starts the data (${visit})`, async ({
    page,
  }) => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(/\/assets\/Region-[^/]+\.js$/u, async (route) => {
      await gate;
      await route.continue();
    });
    const frame = page.locator(".w3-map-pending");
    try {
      if (visit === "direct") {
        // Quests have no HTML preload. Their request proves the atoms started before the map.
        const quests = page.waitForResponse(/\/fixture-land\/quests\.[^/]+\.json$/u);
        await page.goto("/fixture-land", { waitUntil: "commit" });
        expect((await quests).ok()).toBe(true);
      } else {
        await page.goto("/");
        const manifest = page.waitForResponse(/\/fixture-land\/manifest\.[^/]+\.json$/u);
        await page.getByRole("link", { name: "Fixture Land" }).click();
        expect((await manifest).ok()).toBe(true);
      }
      await expect(
        visit === "direct"
          ? frame.getByRole("button", { name: "Fixture Land" })
          : frame.getByText("Fixture Land"),
      ).toBeVisible();
      await expect(frame.getByText(en.region.loading)).toBeVisible();
      await expect(frame.locator("img")).toHaveCount(0);
    } finally {
      release();
    }
    await expect(page.locator(".atlas-map canvas").first()).toBeVisible();
    await expect(frame).toBeHidden();
  });
}

test("the built app loads the agent only when the SDK can register tools", async ({ page }) => {
  const bridge: string[] = [];
  page.on("request", (request) => {
    if (/\/assets\/agent-[^/]+\.js$/u.test(request.url())) bridge.push(request.url());
  });
  await page.addInitScript(() => {
    const context = {
      async registerTool(tool: { name: string }) {
        document.documentElement.setAttribute(`data-tool-${tool.name}`, "");
      },
    };
    Object.defineProperty(navigator, "modelContext", { value: context });
    Object.defineProperty(document, "modelContext", {
      value: location.search === "?webmcp" ? context : undefined,
    });
  });
  await page.goto("/fixture-land");
  await expect(page.locator(".atlas-map canvas").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(bridge).toHaveLength(0);
  await page.goto("/fixture-land?webmcp");
  for (const tool of ["act", "query", "snapshot"])
    await expect(page.locator("html")).toHaveAttribute(`data-tool-${tool}`, "");
  expect(bridge).toHaveLength(1);
});

test.describe("prerendered home page", () => {
  test.use({ javaScriptEnabled: false });
  test("the notice and attribution links are visible once at desktop and phone widths", async ({
    page,
  }) => {
    await page.goto("/");
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: 800 });
      const footer = page.locator("footer:visible");
      await expect(footer).toHaveCount(1);
      await expect(footer.getByText(en.about.notice)).toBeVisible();
      await expect(footer.getByRole("link", { name: en.nav.github })).toBeVisible();
      await expect(footer.getByRole("link", { name: "Anton Lunev" })).toBeVisible();
    }
  });
});

test("the built app opens on the home page", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: en.seo.home.heading })).toBeVisible();
  // The home page's own title, as the prerender wrote it (src/seo/build-pages.ts).
  await expect(page).toHaveTitle(en.seo.home.title);
});

test("a deep link to /about survives a reload and Back returns home", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: en.nav.about }).click();
  await expect(page).toHaveURL(/\/about$/);
  await page.reload();
  const aboutHeading = page.getByRole("heading", { level: 2, name: en.about.heading });
  await expect(aboutHeading).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(aboutHeading).toBeHidden();
  // The fixture build has a world view, so home is the world view's hubs.
  await expect(page.getByRole("navigation", { name: en.home.regions })).toBeVisible();
});

test("no console errors on load", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});

test("the built app serves an atlas whose first region manifest loads", async ({ request }) => {
  const response = await request.get("/atlas.json");
  expect(response.ok()).toBe(true);
  const atlas = Schema.decodeUnknownSync(AtlasEntry)(await response.json());
  expect(atlas.regions.length).toBeGreaterThan(0);
  const manifest = await request.get(`/${atlas.regions[0]!.manifest}`);
  expect(manifest.ok()).toBe(true);
  expect(Schema.decodeUnknownSync(RegionManifest)(await manifest.json()).id).toBe(
    atlas.regions[0]!.id,
  );
});

test("the fixture region loads real tiles and a deep link keeps its view", async ({ page }) => {
  const tiles: Array<{ url: string; status: number }> = [];
  // 304: after the reload, the browser revalidates the tiles it already has.
  const arrived = (tile: { status: number }): boolean => tile.status === 200 || tile.status === 304;
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    // Pin and interface pictures are WebP files too, under data/pins/ and data/ui/.
    if (pathname.endsWith(".webp") && pathname.includes("/tiles/"))
      tiles.push({ url: pathname, status: response.status() });
  });
  await page.goto("/");
  await page.getByRole("link", { name: "Fixture Land" }).click();
  await expect(page.getByRole("application", { name: en.map.label })).toBeVisible();
  await expect.poll(() => tiles.length).toBeGreaterThan(0);
  expect(tiles.every(arrived)).toBe(true);
  expect(
    tiles.every((tile) =>
      /^\/data\/regions\/fixture-land\/tiles\/regional-[0-9a-f]{16}\/\d\/\d\/\d\.webp$/.test(
        tile.url,
      ),
    ),
  ).toBe(true);

  // A link from before the one base map still opens; its layer leaves the URL. The fixture's
  // minimap is no finer than its regional art, so only the regional art is drawn.
  await page.goto("/fixture-land?x=100&y=50&res=2&layer=outdoor");
  await expect(page.getByRole("application", { name: en.map.label })).toBeVisible();
  await expect.poll(() => new URL(page.url()).search).toBe("?x=100&y=50&res=2");
  await page.reload();
  expect(new URL(page.url()).search).toBe("?x=100&y=50&res=2");
  expect(tiles.some((tile) => tile.url.includes("/tiles/outdoor-"))).toBe(false);
  expect(tiles.every(arrived)).toBe(true);
});

// At 7 m per CSS pixel the fixture's 8 m tiles win at 1× and its 4 m tiles at 1.25× and up.
for (const [ratio, level] of [
  [1, 0],
  [1.25, 1],
  [2, 1],
  [3, 1],
] as const) {
  test.describe(`a screen at ratio ${ratio}`, () => {
    test.use({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: ratio });
    test(`draws level ${level} of the painted map`, async ({ page }) => {
      await page.goto("/fixture-land?x=0&y=0&res=7");
      await page.waitForFunction(
        () => performance.getEntriesByName("atlas:map-complete").length > 0,
      );
      // The inset can load level 0 too. The mirror fetches level 1 after the first frame.
      const finest = await page.evaluate(() => {
        const first = performance.getEntriesByName("atlas:first-tile")[0]!.startTime;
        const levels = performance.getEntriesByType("resource").flatMap((entry) => {
          const z = /\/tiles\/regional-[0-9a-f]{16}\/(\d+)\//u.exec(entry.name)?.[1];
          return z !== undefined && entry.startTime < first ? [Number(z)] : [];
        });
        return Math.max(...levels);
      });
      expect(finest).toBe(level);
      expect(new URL(page.url()).searchParams.get("res")).toBe("7");
    });
  });
}

// Needs Cloudflare's _headers and its 404 for unmatched paths: under vite preview the 404 and
// cache tests fail by design; they are written for the deployed origin.
test.describe("deployed origin", () => {
  test.skip(process.env["ATLAS_BASE_URL"] === undefined, "runs only against a deployed origin");

  test("a region deep link with search params returns the app and keeps its params", async ({
    page,
    request,
  }) => {
    const body: unknown = await (await request.get("/atlas.json")).json();
    const entry = Schema.decodeUnknownSync(AtlasEntry)(body);
    const region =
      entry.regions.find((candidate) => candidate.id === "velen-novigrad")?.id ??
      entry.regions[0]!.id;
    const response = await page.goto(`/${region}?quest=5C8108FD-45D9966D-21960981-F9AFBBD2`);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("application")).toBeVisible();
    const url = new URL(page.url());
    expect(url.pathname).toBe(`/${region}`);
    expect(url.searchParams.get("quest")).toBe("5C8108FD-45D9966D-21960981-F9AFBBD2");
  });

  test("a missing tile is the 404 page, not the app", async ({ page, request }) => {
    // Cloudflare can route browser navigations differently from asset requests.
    const path = "/data/regions/none/tiles/outdoor-0000000000000000/0/0/0.webp";
    const tile = await request.get(path);
    expect(tile.status()).toBe(404);
    const html = await tile.text();
    expect(html).toContain('content="noindex"');
    expect(html).not.toContain('type="module"');
    const response = await page.goto(path);
    expect(response?.status()).toBe(404);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
    await expect(page.getByText(en.notFound.message, { exact: true })).toBeVisible();
    await expect(page.getByRole("application")).toHaveCount(0);
  });

  test("data files are served as immutable and the entry file is not", async ({ request }) => {
    const atlas = await request.get("/atlas.json");
    expect(atlas.status()).toBe(200);
    expect(atlas.headers()["cache-control"] ?? "").not.toContain("immutable");
    const body: unknown = await atlas.json();
    const entry = Schema.decodeUnknownSync(AtlasEntry)(body);
    const response = await request.get(`/${entry.coverage}`);
    expect(response.status()).toBe(200);
    // Whether Cloudflare joins its own Cache-Control value with the file's is not verified.
    const cache = response.headers()["cache-control"] ?? "";
    expect(cache).toContain("max-age=31536000");
    expect(cache).toContain("immutable");
  });
});
