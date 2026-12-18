import { type Page, type Request, errors, expect, test } from "@playwright/test";
import { en } from "./catalog.ts";
import { type JourneyStage, levelButton, param, questJourney } from "./quest-journey.ts";

const INDOOR = "Go inside the hog hut.";
/** The floor of the objective's pin `sq107_pin_vault_gate`, and its number in its interior. */
const INDOOR_FLOOR = "384E5191-4698148C-31CECDBE-D30D263A.61A9E9EF-452F6EE7-5855D2A4-7F117EF2";
const INDOOR_FLOOR_NUMBER = 1;
// The floor's picture. Its interior has only this floor, so its plan has one level and no picker.
const INDOOR_PICTURE = "/de25_treasure_vault.webp";
const SHOTS = "reference/review/quest-journey";
const VIEWPORTS = [
  { name: "desktop", width: 1920, height: 1080 },
  { name: "phone", width: 390, height: 844 },
] as const;

const shot = (page: Page, viewport: string, stage: JourneyStage): Promise<Buffer> =>
  page.screenshot({ path: `${SHOTS}/${viewport}-${stage}.png`, fullPage: true });

// The map decodes fetched bytes with createImageBitmap and falls back to <img>.
const isPicture = (request: Request): boolean =>
  ["fetch", "image"].includes(request.resourceType()) &&
  /^\/data\/regions\/[^/]+\/(?:tiles|(?:floors|plans)-[a-f0-9]{16})\/.+\.webp$/u.test(
    new URL(request.url()).pathname,
  );

/**
 * Follows the pictures the page asks for: how many have started, and which are still in flight.
 * `waitForLoadState("networkidle")` cannot do this, because it resolves at once once the page has
 * been idle.
 */
function watchPictures(page: Page): {
  readonly started: () => number;
  readonly inFlight: () => number;
} {
  const inFlight = new Set<Request>();
  let started = 0;
  page.on("request", (request) => {
    if (!isPicture(request)) return;
    started += 1;
    inFlight.add(request);
  });
  page.on("requestfinished", (request) => inFlight.delete(request));
  page.on("requestfailed", (request) => inFlight.delete(request));
  return { started: () => started, inFlight: () => inFlight.size };
}

/** Two animation frames, so that the map's canvas has drawn what arrived. */
const twoFrames = (page: Page): Promise<void> =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );

/**
 * Whether a stage's action makes the map ask for new pictures. Going inside (stage 5) zooms in and
 * draws the floor's picture; the reload (stage 6) loads its view again; Back (stage 7) loads the
 * tiles of its view in the document the reload made. Moving the camera to the entrance (stage 3)
 * keeps the zoom, and the whole region is already drawn, so it may load none. On a phone the plan
 * fits at about the zoom the objective chose, among tiles and a plan picture already loaded.
 */
const NEW_PICTURES: Partial<Record<JourneyStage, "required" | "optional">> = {
  "3-entrance": "optional",
  "5-floor": "required",
  "6-reload": "required",
  "7-back": "required",
};

/**
 * Waits until the pictures a stage's action asked for are drawn: one has started since `mark`
 * (within 15 s when it is required, or within 1 s when it is optional, then it goes on without),
 * none is in flight, and two animation frames have passed.
 */
async function settle(
  page: Page,
  pictures: ReturnType<typeof watchPictures>,
  mark: number,
  newPictures: "required" | "optional" | undefined,
): Promise<void> {
  if (newPictures === "required")
    await expect.poll(() => pictures.started(), { timeout: 15_000 }).toBeGreaterThan(mark);
  if (newPictures === "optional" && pictures.started() <= mark) {
    await page.waitForRequest(isPicture, { timeout: 1000 }).catch((error: unknown) => {
      if (!(error instanceof errors.TimeoutError)) throw error;
    });
  }
  await expect.poll(() => pictures.inFlight(), { timeout: 15_000 }).toBe(0);
  await twoFrames(page);
}

test.describe("the quest journey on Velen", () => {
  test.skip(
    process.env["ATLAS_REAL_DATA"] === undefined,
    "needs a build made from the installed game",
  );

  for (const viewport of VIEWPORTS) {
    test(`Fools' Gold from search to the hog hut, ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const pictures = watchPictures(page);
      const loaded: Array<string> = [];
      page.on("response", (response) => {
        if (isPicture(response.request()) && [200, 304].includes(response.status()))
          loaded.push(new URL(response.url()).pathname);
      });
      const floorLoaded = (): boolean => loaded.some((path) => /\/floors-|\/plans-/.test(path));
      // The pictures started before the next stage's action: counted after each shot.
      let mark = 0;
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
          // Mirrors start their shared tile requests on the first complete frame. Otherwise a
          // late request from the reload can count as the first picture after Back.
          if (stage === "1-quest" || stage === "6-reload")
            await page.waitForFunction(
              () => performance.getEntriesByName("atlas:map-complete").length > 0,
            );
          if (stage === "5-floor" || stage === "6-reload")
            await expect.poll(floorLoaded, { timeout: 15_000 }).toBe(true);
          if (stage === "5-floor") {
            const levels = page.getByRole("group", { name: en.interior.levels });
            if ((await levels.count()) > 0) {
              // The entrance can be linked to another floor of the interior: choose the objective's.
              if (param(page, "floor") !== INDOOR_FLOOR) {
                await levelButton(page, INDOOR_FLOOR_NUMBER).click();
                await expect.poll(() => param(page, "floor")).toBe(INDOOR_FLOOR);
              }
              await expect(levelButton(page, INDOOR_FLOOR_NUMBER)).toHaveAttribute(
                "aria-pressed",
                "true",
              );
            } else {
              expect(param(page, "floor")).toBe(INDOOR_FLOOR);
              await expect
                .poll(() => loaded.some((path) => path.endsWith(INDOOR_PICTURE)))
                .toBe(true);
            }
          }
          const expected =
            viewport.name === "phone" && stage === "5-floor" ? "optional" : NEW_PICTURES[stage];
          await settle(page, pictures, mark, expected);
          await shot(page, viewport.name, stage);
          mark = pictures.started();
          if (stage === "5-floor") loaded.length = 0;
        },
      );
    });
  }
});
