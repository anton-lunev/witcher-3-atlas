import { type Page, type Request, expect, test } from "@playwright/test";
import { en } from "./catalog.ts";
import { type JourneyStage, questJourney } from "./quest-journey.ts";

const INDOOR = "Go inside the hog hut.";
/** The floor of the objective's pin `sq107_pin_vault_gate`, and its number in its interior. */
const INDOOR_FLOOR = "384E5191-4698148C-31CECDBE-D30D263A.61A9E9EF-452F6EE7-5855D2A4-7F117EF2";
const INDOOR_FLOOR_NUMBER = 1;
const SHOTS = "reference/review/quest-journey";
const VIEWPORTS = [
  { name: "desktop", width: 1920, height: 1080 },
  { name: "phone", width: 390, height: 844 },
] as const;

const param = (page: Page, name: string): string | null =>
  new URL(page.url()).searchParams.get(name);
const shot = (page: Page, viewport: string, stage: JourneyStage): Promise<Buffer> =>
  page.screenshot({ path: `${SHOTS}/${viewport}-${stage}.png`, fullPage: true });

/** A map tile or a floor's picture. */
const isPicture = (request: Request): boolean =>
  /\/tiles\/|\/floors-/.test(new URL(request.url()).pathname);

/**
 * Follows the pictures the page asks for: those still in flight, and how many outdoor tiles have
 * arrived. `waitForLoadState("networkidle")` cannot do this, because it resolves at once once the
 * page has been idle.
 */
function watchPictures(page: Page): {
  readonly inFlight: Set<Request>;
  readonly outdoorTiles: () => number;
} {
  const inFlight = new Set<Request>();
  let outdoorTiles = 0;
  page.on("request", (request) => {
    if (isPicture(request)) inFlight.add(request);
  });
  page.on("requestfinished", (request) => {
    inFlight.delete(request);
    if (new URL(request.url()).pathname.includes("/tiles/outdoor-")) outdoorTiles += 1;
  });
  page.on("requestfailed", (request) => inFlight.delete(request));
  return { inFlight, outdoorTiles: () => outdoorTiles };
}

/** Two animation frames, so that the map's canvas has drawn what arrived. */
const twoFrames = (page: Page): Promise<void> =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );

test.describe("the quest journey on Velen", () => {
  test.skip(
    process.env["ATLAS_REAL_DATA"] === undefined,
    "needs a build made from the installed game",
  );

  for (const viewport of VIEWPORTS) {
    test(`Fools' Gold from search to the hog hut, ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const pictures = watchPictures(page);
      let outdoorBeforeSwitch = 0;
      await questJourney(
        page,
        {
          region: "velen-novigrad",
          quest: "5C8108FD-45D9966D-21960981-F9AFBBD2",
          title: "Fools' Gold",
          search: "fools gold",
          indoor: INDOOR,
        },
        async (stage) => {
          if (stage === "5-floor") {
            const dialog = page.getByRole("dialog");
            // The entrance can be linked to another floor of the interior: choose the objective's.
            if (param(page, "floor") !== INDOOR_FLOOR) {
              await dialog
                .getByRole("group", { name: en.interior.floors })
                .getByRole("button", {
                  name: en.interior.floor.replace("{{number}}", String(INDOOR_FLOOR_NUMBER)),
                })
                .click();
              await expect.poll(() => param(page, "floor")).toBe(INDOOR_FLOOR);
            }
            await expect(dialog.getByRole("img", { name: INDOOR })).toBeVisible();
          }
          // The stage before the switch: outdoor tiles counted after this are the new layer's.
          if (stage === "3-entrance") outdoorBeforeSwitch = pictures.outdoorTiles();
          if (stage === "4-layer")
            await expect
              .poll(() => pictures.outdoorTiles(), { timeout: 15_000 })
              .toBeGreaterThan(outdoorBeforeSwitch);
          if (stage === "5-floor" || stage === "6-reload")
            await expect
              .poll(() =>
                page
                  .getByRole("dialog")
                  .getByRole("img", {
                    name: en.interior.imageAlt.replace("{{number}}", String(INDOOR_FLOOR_NUMBER)),
                  })
                  .evaluate((image: HTMLImageElement) => image.naturalWidth),
              )
              .toBeGreaterThan(0);
          // Let the map's tiles and the floor's picture arrive before the picture is taken.
          await expect.poll(() => pictures.inFlight.size, { timeout: 15_000 }).toBe(0);
          await twoFrames(page);
          await shot(page, viewport.name, stage);
        },
      );
    });
  }
});
