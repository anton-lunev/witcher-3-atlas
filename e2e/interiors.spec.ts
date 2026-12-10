import { expect, test } from "@playwright/test";
import { en } from "./catalog.ts";

const MOUTH = "fixture-land/Entrance/fixture_cave_mouth";
const CAVE_FLOOR = "C0000000-00000000-00000000-00000001.F0000000-00000000-00000000-000000FF";
const param = (url: string, name: string): string | null => new URL(url).searchParams.get(name);

test("Go inside on an entrance's card draws the cave on the map with a real picture, and a reload and Escape behave", async ({
  page,
}) => {
  const pictures: Array<number> = [];
  page.on("response", (response) => {
    if (
      /^\/data\/regions\/fixture-land\/(floors|plans)-[0-9a-f]{16}\/[\w-]+\.webp$/.test(
        new URL(response.url()).pathname,
      )
    )
      pictures.push(response.status());
  });
  await page.goto(`/fixture-land?x=-108&y=-100&res=2&sel=${MOUTH}`);
  const card = page.getByRole("region", { name: en.feature.card });
  await expect(card.getByRole("heading", { level: 3, name: "Entrance" })).toBeVisible();
  await card.getByRole("button", { name: en.feature.goInside }).click();
  const levels = page.getByRole("group", { name: en.interior.levels });
  const entranceLevel = levels.getByRole("button", {
    name: en.interior.levelEntrance.replace("{{number}}", "1"),
  });
  await expect(entranceLevel).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => param(page.url(), "floor")).toBe(CAVE_FLOOR);
  await expect.poll(() => Number(param(page.url(), "res"))).toBeLessThanOrEqual(1.5);
  await expect.poll(() => pictures.length).toBeGreaterThan(0);
  expect(pictures.every((status) => status === 200 || status === 304)).toBe(true);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.reload();
  await expect(entranceLevel).toHaveAttribute("aria-pressed", "true");
  expect(param(page.url(), "floor")).toBe(CAVE_FLOOR);
  expect(pictures.every((status) => status === 200 || status === 304)).toBe(true);

  // Escape closes the card; the cave stays drawn while it is in view.
  await page.getByRole("application", { name: en.map.label }).focus();
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  expect(param(page.url(), "sel")).toBeNull();
  expect(param(page.url(), "floor")).toBe(CAVE_FLOOR);
  await expect(entranceLevel).toHaveAttribute("aria-pressed", "true");
});
