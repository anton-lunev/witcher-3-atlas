import { expect, test } from "@playwright/test";
import { en } from "./catalog.ts";

const MOUTH = "fixture-land/Entrance/fixture_cave_mouth";
const CAVE_FLOOR = "C0000000-00000000-00000000-00000001.F0000000-00000000-00000000-000000FF";
const param = (url: string, name: string): string | null => new URL(url).searchParams.get(name);

test("an entrance's floor plan opens from its card with a real picture, and Back, a reload and Escape behave", async ({
  page,
}) => {
  const pictures: Array<number> = [];
  page.on("response", (response) => {
    if (
      /^\/data\/regions\/fixture-land\/floors-[0-9a-f]{16}\/fixture_cave\.webp$/.test(
        new URL(response.url()).pathname,
      )
    )
      pictures.push(response.status());
  });
  await page.goto(`/fixture-land?x=-108&y=-100&res=2&sel=${MOUTH}`);
  const card = page.getByRole("region", { name: en.feature.card });
  await expect(card.getByRole("heading", { level: 3, name: "Entrance" })).toBeVisible();
  await card.getByRole("button", { name: en.feature.open }).click();
  const dialog = page.getByRole("dialog", { name: "Entrance" });
  await expect(dialog).toBeVisible();
  const picture = dialog.getByRole("img", {
    name: en.interior.imageAlt.replace("{{number}}", "1"),
  });
  await expect(picture).toBeVisible();
  await expect.poll(() => pictures.length).toBeGreaterThan(0);
  expect(pictures.every((status) => status === 200 || status === 304)).toBe(true);
  expect(param(page.url(), "floor")).toBe(CAVE_FLOOR);

  await page.goBack();
  await expect(dialog).toBeHidden();
  expect(param(page.url(), "floor")).toBeNull();
  await page.goForward();
  await expect(dialog).toBeVisible();

  await page.reload();
  await expect(dialog).toBeVisible();
  // The plan's level is a stage of pictures; the one of the level shown must have decoded.
  await expect
    .poll(() =>
      picture
        .locator("img[data-current]")
        .first()
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  expect(pictures.every((status) => status === 200 || status === 304)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(param(page.url(), "floor")).toBeNull();
  expect(param(page.url(), "sel")).toBe(MOUTH);
});
