import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium, type Locator } from "@playwright/test";
import { LayerKind } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };

/** A world point to centre a review image on, named for its file. */
export interface Place {
  readonly name: string;
  readonly x: number;
  readonly y: number;
}

/** World points of the Map calibration section, each a feature both layers draw. */
export const CALIBRATION_PLACES: ReadonlyArray<Place> = [
  { name: "downwarren", x: 1446.26, y: -328.7 },
  { name: "novigrad_garrison", x: 2414.37, y: -976.57 },
  { name: "reef_fort", x: -283.57, y: 926.2 },
];

export interface LayerShotsOptions {
  /** The origin the built app is served at. */
  readonly baseUrl: string;
  /** The folder the images are written to; created when missing. */
  readonly out: string;
  /** Default `velen-novigrad`. */
  readonly region?: string;
  /** Default {@link CALIBRATION_PLACES}. */
  readonly places?: ReadonlyArray<Place>;
  /** Default every base layer kind. */
  readonly kinds?: ReadonlyArray<LayerKind>;
  /** Metres per pixel. Default 0.5: one pixel is about the measured offset between the layers. */
  readonly resolution?: number;
  /** The accessible name of the map element. Default the English catalog's. */
  readonly mapName?: string;
}

/**
 * Lays a crosshair over the centre of `map`: two 1-pixel lines, 41 pixels long,
 * that invert what is under them so they show on light and dark artwork. They
 * are placed from the element's box in the document, so the map's markup and
 * styles are left as they are.
 */
async function addCrosshair(map: Locator): Promise<void> {
  await map.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const centreX = box.left + window.scrollX + box.width / 2;
    const centreY = box.top + window.scrollY + box.height / 2;
    const lines = [
      { left: centreX - 20, top: centreY, width: 41, height: 1 },
      { left: centreX, top: centreY - 20, width: 1, height: 41 },
    ];
    for (const line of lines) {
      const div = document.createElement("div");
      Object.assign(div.style, {
        position: "absolute",
        left: `${line.left}px`,
        top: `${line.top}px`,
        width: `${line.width}px`,
        height: `${line.height}px`,
        background: "#fff",
        mixBlendMode: "difference",
        pointerEvents: "none",
        zIndex: "2147483647",
      });
      document.body.append(div);
    }
  });
}

/**
 * Writes `<out>/<place>-<kind>.png` for every place and kind: the map of
 * `region`, served at `baseUrl`, centred on the place at `resolution`, with a
 * crosshair on the centre.
 *
 * Rejects at the first shot that fails, with an `Error` whose message starts
 * with `<place>-<kind>`: the page did not load, the map did not appear, no
 * tile of that kind loaded (the app shows another layer when the region lacks
 * the one asked for), or a tile failed. No image is written for a failed shot.
 */
export async function layerShots(options: LayerShotsOptions): Promise<void> {
  const {
    baseUrl,
    out,
    region = "velen-novigrad",
    places = CALIBRATION_PLACES,
    kinds = LayerKind.literals,
    resolution = 0.5,
    mapName = en.map.label,
  } = options;
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    let tiles: Array<{ readonly path: string; readonly status: number | string }> = [];
    page.on("response", (response) => {
      if (response.url().endsWith(".webp"))
        tiles.push({ path: new URL(response.url()).pathname, status: response.status() });
    });
    page.on("requestfailed", (request) => {
      if (request.url().endsWith(".webp"))
        tiles.push({
          path: new URL(request.url()).pathname,
          status: request.failure()?.errorText ?? "failed",
        });
    });
    const map = page.getByRole("application", { name: mapName, exact: true });
    for (const place of places) {
      for (const kind of kinds) {
        const shot = `${place.name}-${kind}`;
        const url = new URL(
          `/${region}?x=${place.x}&y=${place.y}&res=${resolution}&layer=${kind}`,
          baseUrl,
        ).href;
        tiles = [];
        const response = await page.goto(url).catch((cause: unknown) => {
          // Playwright's message starts with the network error and goes on with a call log.
          const reason = cause instanceof Error ? cause.message.split("\n")[0] : String(cause);
          throw new Error(`${shot}: ${url} did not load: ${reason}`, { cause });
        });
        if (response !== null && !response.ok()) {
          throw new Error(`${shot}: ${url} answered ${response.status()}`);
        }
        await page.waitForLoadState("networkidle");
        if (!(await map.isVisible())) {
          throw new Error(`${shot}: no map (role application, name "${mapName}") at ${url}`);
        }
        const failed = tiles.filter((tile) => tile.status !== 200);
        if (failed.length > 0) {
          const list = failed.map((tile) => `${tile.path} (${tile.status})`).join(", ");
          throw new Error(`${shot}: tiles failed: ${list}`);
        }
        if (!tiles.some((tile) => tile.path.includes(`/tiles/${kind}-`))) {
          throw new Error(`${shot}: no ${kind} tile loaded; the region may not have that layer`);
        }
        await addCrosshair(map);
        await map.screenshot({ path: join(out, `${shot}.png`) });
      }
    }
  } finally {
    await browser.close();
  }
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: { "base-url": { type: "string" }, out: { type: "string" } },
  });
  const baseUrl = values["base-url"];
  const out = values.out;
  if (baseUrl === undefined || out === undefined) {
    console.error("usage: node tools/review/layer-shots.ts --base-url <origin> --out <dir>");
    process.exitCode = 1;
  } else {
    try {
      await layerShots({ baseUrl, out });
    } catch (error) {
      console.error(
        `layer-shots failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      process.exitCode = 1;
    }
  }
}
