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
  expect(atlas.schemaVersion).toBe(1);
  expect(atlas.regions.length).toBeGreaterThan(0);
  const manifest = await request.get(`/${atlas.regions[0]!.manifest}`);
  expect(manifest.ok()).toBe(true);
  expect(Schema.decodeUnknownSync(RegionManifest)(await manifest.json()).id).toBe(
    atlas.regions[0]!.id,
  );
});
