import { build } from "vite";
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const id = process.argv[2];
if (!id || !/^[-a-z0-9]+$/.test(id)) throw Error("Expected a region ID");
const folder = resolve(process.env.ATLAS3D_OUTPUT ?? "reference/atlas3d", id);
const scene = resolve(folder, "scene");
const manifest = JSON.parse(readFileSync(resolve(scene, "manifest.json"), "utf8"));
const cameras = process.argv.slice(3).map((s) => s.split(",").map(Number));
if (!cameras.length) cameras.push([0, 0, manifest.world.size * 1.28, 0, 9]);
const [result] = await build({
  configFile: false,
  publicDir: false,
  logLevel: "error",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    write: false,
    lib: {
      name: "Review",
      entry: fileURLToPath(new URL("./view.mjs", import.meta.url)),
      formats: ["iife"],
    },
  },
});
const browser = await chromium.launch({
  channel: "chromium",
  args: ["--enable-gpu", "--use-angle=d3d11"],
});
try {
  const page = await browser.newPage({ viewport: { width: 1080, height: 720 } });
  page.on("pageerror", (e) => console.error(e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") console.error(msg.text().slice(0, 280));
  });
  await page.route("**/*", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/")
      return route.fulfill({
        body: '<canvas width="1080" height="720"></canvas>',
        contentType: "text/html",
      });
    if (!/^\/[a-z0-9.-]+\.(json|webp|bin)$/.test(path)) return route.abort();
    return route.fulfill({ path: resolve(scene, path.slice(1)) });
  });
  await page.goto("http://atlas.invalid/");
  await page.addScriptTag({ content: result.output[0].code });
  await page.evaluate(() => Review.prepare("http://atlas.invalid/manifest.json"));
  for (const [i, camera] of cameras.entries()) {
    if (camera.length !== 5 || !camera.every(Number.isFinite))
      throw Error("Use x,y,distance,turn,tilt");
    const png = await page.evaluate((p) => window.draw(p), camera);
    writeFileSync(resolve(folder, "view-" + i + ".png"), Buffer.from(png, "base64"));
    console.log(id, i, camera);
  }
} finally {
  await browser.close();
}
