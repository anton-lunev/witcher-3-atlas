import { type Page, type Request, expect, test } from "@playwright/test";
import { en } from "./catalog.ts";
import { type JourneyStage, param, questJourney } from "./quest-journey.ts";

const INDOOR = "Go inside the hog hut.";
/** The floor of the objective's pin `sq107_pin_vault_gate`, and its number in its interior. */
const INDOOR_FLOOR = "384E5191-4698148C-31CECDBE-D30D263A.61A9E9EF-452F6EE7-5855D2A4-7F117EF2";
const INDOOR_FLOOR_NUMBER = 1;
const SHOTS = "reference/review/quest-journey";
const VIEWPORTS = [
  { name: "desktop", width: 1920, height: 1080 },
  { name: "phone", width: 390, height: 844 },
] as const;

const shot = (page: Page, viewport: string, stage: JourneyStage): Promise<Buffer> =>
  page.screenshot({ path: `${SHOTS}/${viewport}-${stage}.png`, fullPage: true });

/** A map tile or a floor's picture. Only image requests have their URL parsed. */
const isPicture = (request: Request): boolean =>
  request.resourceType() === "image" && /\/tiles\/|\/floors-/.test(new URL(request.url()).pathname);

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
 * Whether a stage's action makes the map ask for new pictures. Back (stage 7) loads the tiles of
 * its view in the document the reload made. Moving the camera to the entrance (stage 3) keeps the
 * zoom, and the whole region is already drawn, so it may load none.
 */
const NEW_PICTURES: Partial<Record<JourneyStage, "required" | "optional">> = {
  "3-entrance": "optional",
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
  if (newPictures === "optional") {
    const deadline = Date.now() + 1000;
    while (pictures.started() <= mark && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 50));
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
          if (stage === "5-floor" || stage === "6-reload")
            await expect
              .poll(() =>
                page
                  .getByRole("dialog")
                  .getByRole("img", {
                    name: en.interior.imageAlt.replace("{{number}}", String(INDOOR_FLOOR_NUMBER)),
                  })
                  // PlanView draws a floor as a labelled div over its pictures: every one must have loaded.
                  .evaluate((plan: HTMLElement) => {
                    const pictures = [...plan.querySelectorAll("img")];
                    return pictures.every((picture) => picture.complete && picture.naturalWidth > 0)
                      ? pictures.length
                      : 0;
                  }),
              )
              .toBeGreaterThan(0);
          // On a phone the map stays drawn around the floor plan dialog, so the reloaded document has
          // already loaded the tiles Back shows.
          const expected =
            viewport.name === "phone" && stage === "7-back" ? "optional" : NEW_PICTURES[stage];
          await settle(page, pictures, mark, expected);
          await shot(page, viewport.name, stage);
          mark = pictures.started();
        },
      );
    });
  }
});
