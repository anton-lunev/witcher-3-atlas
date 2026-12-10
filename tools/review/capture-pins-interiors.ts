// Captures the review images of the pins, the filters, the search, the selection and the
// interiors on the real Velen slice, from the built app on a local preview server.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium, type BrowserContextOptions, type Locator, type Page } from "@playwright/test";
import { LayerKind } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { layerShots, type Place } from "./layer-shots.ts";

const LAIR_FLOOR = "E58C00C1-4ACF4FBD-C97987B0-85FED6F7.61A9E9EF-452F6EE7-5855D2A4-7F117EF2";
const LAIR_ENTRANCE = "velen-novigrad/Entrance/cave_entrance_01";
const AT_ENTRANCE = "x=-384.84&y=571.74&res=0.5";
const AT_LAIR = "x=-375.86&y=542&res=0.5"; // the middle of the lair's picture, away from the pin
const SIZES = [
  { name: "desktop", options: { viewport: { width: 1920, height: 1080 } } },
  { name: "phone", options: { viewport: { width: 390, height: 844 }, hasTouch: true } },
] as const satisfies ReadonlyArray<{
  readonly name: string;
  readonly options: BrowserContextOptions;
}>;

type Size = (typeof SIZES)[number]["name"];

/** The lair entrance's pixel on the lair's picture, as the data sources document works it out. */
const LAIR_MARK = "397.9 171.2";
const LAIR_PICTURE_WIDTH = 992;
const LAIR_PLACE: Place = { name: "lair-entrance", x: -384.84, y: 571.74 };

// The Witch Hunters' headquarters in Novigrad: two floors with a plan each. No building in Velen
// with two or more floors has an entrance pin, so its dialog is opened by the floor alone.
const HQ_UPPER_FLOOR = "27F29A58-42B384BE-B4DA1487-ABA25649.92644FE6-4D7CB74B-E69EAE87-886C3542";
const AT_HQ = "x=516.16&y=1652.91&res=0.5";

/** How long one step may take before the capture fails. */
const STEP_TIMEOUT = 30_000;

const exact = (name: string) => ({ name, exact: true });
// The locators of tests/open-app.ts, which runs in Vitest's browser and so cannot be imported here.
const mapOf = (page: Page) => page.getByRole("application", exact(en.map.label));
const pictureOf = (dialog: Locator, number: number) =>
  dialog.getByRole("img", exact(en.interior.imageAlt.replace("{{number}}", String(number))));

/** What a capture found besides its image: a line to print, and why it failed, if it did. */
interface Finding {
  readonly line: string;
  readonly fault: string | undefined;
}

interface Capture {
  readonly name: string;
  readonly sizes: ReadonlyArray<Size>;
  /** The URL's search after `/velen-novigrad`, with its `?`, or empty. */
  readonly search: string;
  /** Brings the page to the state the image shows. */
  readonly prepare: (page: Page, size: Size) => Promise<Finding | undefined>;
}

/** Waits until `picture` has loaded: with the natural width `width`, or any when it is undefined. */
async function loaded(page: Page, picture: Locator, width: number | undefined): Promise<void> {
  await page.waitForFunction(
    ({ image, width }) =>
      image instanceof HTMLImageElement &&
      image.complete &&
      (width === undefined ? image.naturalWidth > 0 : image.naturalWidth === width),
    { image: await picture.elementHandle(), width },
  );
}

/** Opens the lair's floor plan and reads where its one entrance mark lands on the picture. */
async function lairDialog(page: Page): Promise<Finding> {
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  const picture = pictureOf(dialog, 1);
  await loaded(page, picture, LAIR_PICTURE_WIDTH);
  const marks = dialog.getByRole("img", exact(en.interior.entrance));
  const number = await marks.count();
  if (number !== 1) {
    return { line: `entrance marks ${number}`, fault: `${number} entrance marks, not 1` };
  }
  // The mark is placed by `left` and `top` in percent of the picture's size (FloorPicture).
  const place = await marks.evaluate((mark) => ({ left: mark.style.left, top: mark.style.top }));
  const size = await picture.evaluate((image) => ({
    width: Number(image.getAttribute("width")),
    height: Number(image.getAttribute("height")),
  }));
  const pixel = (percent: string, length: number): number =>
    Math.round((Number.parseFloat(percent) / 100) * length * 10) / 10;
  const mark = `${pixel(place.left, size.width)} ${pixel(place.top, size.height)}`;
  return {
    line: `entrance mark ${mark}`,
    fault: mark === LAIR_MARK ? undefined : `entrance mark ${mark}, not ${LAIR_MARK}`,
  };
}

const CAPTURES: ReadonlyArray<Capture> = [
  { name: "overview", sizes: ["desktop", "phone"], search: "", prepare: async () => undefined },
  {
    name: "filters",
    sizes: ["desktop", "phone"],
    search: "",
    prepare: async (page, size) => {
      if (size === "phone") await page.getByRole("button", exact(en.filters.heading)).click();
      const pattern = new RegExp(
        `^${en.filters.showing.replace("{{visible}}", ".+").replace("{{total}}", ".+")}$`,
      );
      const showing = page.getByText(pattern);
      const before = await showing.textContent();
      if (before === null) throw new Error("the filters.showing text is empty");
      await page
        .getByRole("region", exact(en.filters.heading))
        .getByRole("heading", { level: 3 })
        .getByRole("button")
        .first()
        .click();
      await page.getByText(before, { exact: true }).waitFor({ state: "detached" });
      // The legend reads the summary out but does not draw it, so the image cannot show it.
      return { line: `showing ${before} -> ${await showing.textContent()}`, fault: undefined };
    },
  },
  {
    name: "search",
    sizes: ["desktop", "phone"],
    search: "",
    prepare: async (page) => {
      await page.getByRole("combobox", exact(en.search.label)).fill("downwaren");
      await page.getByRole("listbox", exact(en.search.results)).waitFor();
      return undefined;
    },
  },
  {
    name: "selected",
    sizes: ["desktop", "phone"],
    search: `?${AT_ENTRANCE}&sel=${LAIR_ENTRANCE}`,
    prepare: async (page) => {
      const card = page.getByRole("region", exact(en.feature.card));
      await card.waitFor();
      // On a phone the page scrolls the card into view (docs/ui.md section 9.4): the image is
      // taken once the card lies wholly in the viewport.
      await page.waitForFunction(
        (element) => {
          const { top, bottom } = element.getBoundingClientRect();
          return top > -1 && bottom < innerHeight + 1;
        },
        await card.elementHandle(),
      );
      return undefined;
    },
  },
  {
    name: "dialog",
    sizes: ["desktop", "phone"],
    search: `?${AT_ENTRANCE}&sel=${LAIR_ENTRANCE}&floor=${LAIR_FLOOR}`,
    prepare: lairDialog,
  },
  {
    name: "preview",
    sizes: ["desktop", "phone"],
    search: `?${AT_LAIR}`,
    prepare: async (page, size) => {
      const map = mapOf(page);
      if (size === "desktop") {
        await map.hover();
      } else {
        const box = await map.boundingBox();
        if (box === null) throw new Error("the map has no bounding box");
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      }
      await page.getByRole("figure", exact(en.interior.preview)).waitFor();
      return undefined;
    },
  },
  {
    name: "dialog-floor2",
    sizes: ["desktop"],
    search: `?${AT_HQ}&floor=${HQ_UPPER_FLOOR}`,
    prepare: async (page) => {
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      const floor2 = en.interior.floor.replace("{{number}}", "2");
      await dialog.getByRole("button", { name: floor2, exact: true, pressed: true }).waitFor();
      await loaded(page, pictureOf(dialog, 2), undefined);
      // Focus starts on the pressed floor button; on Close, the image shows the pressed frame alone.
      await dialog.getByRole("button", exact(en.interior.close)).focus();
      return undefined;
    },
  },
  {
    name: "shortcuts",
    sizes: ["desktop", "phone"],
    search: "",
    prepare: async (page, size) => {
      if (size === "desktop") await page.keyboard.press("?");
      else await page.getByRole("button", exact(en.shortcuts.open)).click();
      await page.getByRole("dialog", exact(en.shortcuts.heading)).waitFor();
      return undefined;
    },
  },
];

const messageOf = (error: unknown): string =>
  error instanceof Error ? (error.message.split("\n")[0] ?? error.message) : String(error);

/**
 * Writes `<out>/<size>-<capture>.png` for every capture of {@link CAPTURES} and the layer shots of
 * the lair entrance, printing a line for each image. Returns the faults; a failed capture writes no
 * image and does not stop the others.
 */
export async function capturePinsInteriors(
  baseUrl: string,
  out: string,
): Promise<ReadonlyArray<string>> {
  mkdirSync(out, { recursive: true });
  const faults: Array<string> = [];
  const browser = await chromium.launch();
  try {
    for (const size of SIZES) {
      for (const capture of CAPTURES) {
        if (!capture.sizes.includes(size.name)) continue;
        const shot = `${size.name}-${capture.name}`;
        // A new page, and with it empty storage and the default filters, for every capture.
        const page = await browser.newPage(size.options);
        try {
          page.setDefaultTimeout(STEP_TIMEOUT);
          await page.goto(new URL(`/velen-novigrad${capture.search}`, baseUrl).href);
          await page.waitForLoadState("networkidle");
          await mapOf(page).waitFor();
          const finding = await capture.prepare(page, size.name);
          const path = join(out, `${shot}.png`);
          await page.screenshot({ path });
          console.log(`${shot}: ${path}`);
          if (finding !== undefined) {
            console.log(finding.line);
            if (finding.fault !== undefined) faults.push(`${shot}: ${finding.fault}`);
          }
        } catch (error) {
          faults.push(`${shot}: ${messageOf(error)}`);
        } finally {
          await page.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
  try {
    await layerShots({ baseUrl, out, places: [LAIR_PLACE] });
    for (const kind of LayerKind.literals) {
      const shot = `${LAIR_PLACE.name}-${kind}`;
      console.log(`${shot}: ${join(out, `${shot}.png`)}`);
    }
  } catch (error) {
    faults.push(messageOf(error));
  }
  return faults;
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: { "base-url": { type: "string" }, out: { type: "string" } },
  });
  const baseUrl = values["base-url"];
  const out = values.out;
  if (baseUrl === undefined || out === undefined) {
    console.error(
      "usage: node tools/review/capture-pins-interiors.ts --base-url <origin> --out <dir>",
    );
    process.exitCode = 1;
  } else {
    const faults = await capturePinsInteriors(baseUrl, out);
    for (const fault of faults) console.error(`capture failed: ${fault}`);
    if (faults.length > 0) process.exitCode = 1;
  }
}
