import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";

/** World points of the Map calibration section, each a feature both layers draw. */
const POINTS = [
  { name: "downwarren", x: 1446.26, y: -328.7 },
  { name: "novigrad_garrison", x: 2414.37, y: -976.57 },
  { name: "reef_fort", x: -283.57, y: 926.2 },
] as const;

const KINDS = ["regional", "outdoor"] as const;

/** Metres per pixel of every image: one pixel is about the measured offset between the layers. */
const RESOLUTION = 0.5;

/**
 * A crosshair at the centre of the map element: two 1-pixel lines, 41 pixels
 * long, that invert what is under them so they show on light and dark artwork.
 */
const CROSSHAIR = `
.atlas-map { position: relative; }
.atlas-map::before, .atlas-map::after {
  content: "";
  position: absolute;
  z-index: 1;
  background: #fff;
  mix-blend-mode: difference;
  pointer-events: none;
}
.atlas-map::before { left: calc(50% - 20px); top: 50%; width: 41px; height: 1px; }
.atlas-map::after { left: 50%; top: calc(50% - 20px); width: 1px; height: 41px; }
`;

/**
 * Writes `<out>/<point>-<kind>.png` for every calibration point and both base
 * layers of `velen-novigrad`, served at `baseUrl`: the map element at 0.5 m
 * per pixel, centred on the point, with a crosshair on the centre.
 */
export async function layerShots(baseUrl: string, out: string): Promise<void> {
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    for (const point of POINTS) {
      for (const kind of KINDS) {
        const search = `x=${point.x}&y=${point.y}&res=${RESOLUTION}&layer=${kind}`;
        await page.goto(new URL(`/velen-novigrad?${search}`, baseUrl).href);
        await page.waitForLoadState("networkidle");
        await page.addStyleTag({ content: CROSSHAIR });
        await page
          .getByRole("application")
          .screenshot({ path: join(out, `${point.name}-${kind}.png`) });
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
    await layerShots(baseUrl, out);
  }
}
