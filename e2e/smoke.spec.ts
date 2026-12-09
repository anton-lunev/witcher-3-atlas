import { expect, test } from "@playwright/test";
import { Schema } from "effect";
import { AtlasEntry, RegionManifest } from "../src/data/schema.ts";

test("the built app opens on the home page", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "The Witcher 3 Atlas" })).toBeVisible();
  await expect(page).toHaveTitle("The Witcher 3 Atlas");
});

test("a deep link to /about survives a reload and Back returns home", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "About" }).click();
  await expect(page).toHaveURL(/\/about$/);
  await page.reload();
  const aboutHeading = page.getByRole("heading", { level: 2, name: "About this atlas" });
  await expect(aboutHeading).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(aboutHeading).toBeHidden();
  await expect(
    page.getByText("An interactive map of the world of The Witcher 3: Wild Hunt."),
  ).toBeVisible();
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
    if (response.url().endsWith(".webp"))
      tiles.push({ url: new URL(response.url()).pathname, status: response.status() });
  });
  await page.goto("/");
  await page.getByRole("link", { name: "Fixture Land" }).click();
  await expect(page.getByRole("application", { name: "Map" })).toBeVisible();
  await expect.poll(() => tiles.length).toBeGreaterThan(0);
  expect(tiles.every(arrived)).toBe(true);
  expect(
    tiles.every((tile) =>
      /^\/data\/regions\/fixture-land\/tiles\/regional-[0-9a-f]{16}\/\d\/\d\/\d\.webp$/.test(
        tile.url,
      ),
    ),
  ).toBe(true);

  // The layer switch's value: the layer on show.
  const layerValue = page.getByRole("group", { name: "Artwork" }).getByRole("status");
  await page.goto("/fixture-land?x=100&y=50&res=2&layer=outdoor");
  await expect(layerValue).toHaveText("Outdoor minimap");
  await page.reload();
  await expect(layerValue).toHaveText("Outdoor minimap");
  expect(new URL(page.url()).search).toBe("?x=100&y=50&res=2&layer=outdoor");
  await expect.poll(() => tiles.some((tile) => tile.url.includes("/tiles/outdoor-"))).toBe(true);
  expect(tiles.every(arrived)).toBe(true);
});

const Regions = Schema.Struct({ regions: Schema.Array(Schema.Struct({ id: Schema.String })) });
const Coverage = Schema.Struct({ coverage: Schema.String });

test.describe("deployed origin", () => {
  test.skip(process.env["ATLAS_BASE_URL"] === undefined, "runs only against a deployed origin");

  test("a region deep link with search params returns the app and keeps its params", async ({
    page,
    request,
  }) => {
    const body: unknown = await (await request.get("/atlas.json")).json();
    const entry = Schema.decodeUnknownSync(Regions)(body);
    const region =
      entry.regions.find((candidate) => candidate.id === "velen-novigrad")?.id ??
      entry.regions[0]!.id;
    const response = await page.goto(
      `/${region}?layer=outdoor&quest=5C8108FD-45D9966D-21960981-F9AFBBD2`,
    );
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("application")).toBeVisible();
    const url = new URL(page.url());
    expect(url.pathname).toBe(`/${region}`);
    expect(url.searchParams.get("layer")).toBe("outdoor");
    expect(url.searchParams.get("quest")).toBe("5C8108FD-45D9966D-21960981-F9AFBBD2");
  });

  test("a missing tile is a 404, not the app", async ({ request }) => {
    const response = await request.get(
      "/data/regions/none/tiles/outdoor-0000000000000000/0/0/0.webp",
    );
    expect(response.status()).toBe(404);
    expect(response.headers()["content-type"] ?? "").not.toContain("text/html");
  });

  test("data files are served as immutable and the entry file is not", async ({ request }) => {
    const atlas = await request.get("/atlas.json");
    expect(atlas.status()).toBe(200);
    expect(atlas.headers()["cache-control"] ?? "").not.toContain("immutable");
    const body: unknown = await atlas.json();
    const entry = Schema.decodeUnknownSync(Coverage)(body);
    const response = await request.get(`/${entry.coverage}`);
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toBe("public, max-age=31536000, immutable");
  });
});
